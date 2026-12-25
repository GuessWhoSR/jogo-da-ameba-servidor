'use strict';

/**
 * Jogo da Ameba — servidor relay WebSocket.
 *
 * O servidor NÃO simula o jogo. Ele só:
 *   - cria salas com código curto (anfitrião + até 3 convidados = 4 jogadores);
 *   - repassa mensagens do anfitrião para os convidados (snapshots/eventos);
 *   - repassa mensagens dos convidados para o anfitrião (inputs);
 *   - avisa quando alguém entra/sai e fecha a sala quando o anfitrião sai.
 *
 * Protocolo completo no README.md.
 */

const http = require('http');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = Number(process.env.PORT) || 10000;

// Limites
const MAX_PAYLOAD_BYTES = 64 * 1024; // mensagem máxima (snapshot cabe folgado)
const MAX_GUESTS_PER_ROOM = 3; // 4 jogadores no total
const MAX_ROOMS = 500;
const EMPTY_ROOM_TTL_MS = 60 * 1000; // sala sem anfitrião é removida (defesa extra)
const HEARTBEAT_MS = 25 * 1000; // ping do servidor; sem pong, derruba
const RATE_WINDOW_MS = 1000;
const RATE_MAX_MESSAGES = 240; // por conexão, por segundo (snapshot 20/s + input folga)

// Código de sala: 5 caracteres, sem ambíguos (sem 0/O, 1/I/L)
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 5;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

/** @type {Map<string, {code:string, host:object|null, guests:Set<object>, createdAt:number, emptySince:number|null}>} */
const rooms = new Map();
let nextPlayerId = 1;

function generateCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return null;
}

function send(ws, obj) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function sendError(ws, error, extra) {
  send(ws, Object.assign({ t: 'error', error }, extra || {}));
}

function roomPlayers(room) {
  const players = [];
  if (room.host) players.push({ id: room.host.id, name: room.host.name, host: true });
  for (const guest of room.guests) {
    players.push({ id: guest.id, name: guest.name, host: false });
  }
  return players;
}

function broadcastRoom(room, obj, except) {
  if (room.host && room.host !== except) send(room.host.ws, obj);
  for (const guest of room.guests) {
    if (guest !== except) send(guest.ws, obj);
  }
}

function closeRoom(room, reason) {
  broadcastRoom(room, { t: 'room_closed', code: room.code, reason: reason || 'host_left' });
  if (room.host) {
    room.host.room = null;
    room.host.role = null;
  }
  for (const guest of room.guests) {
    guest.room = null;
    guest.role = null;
  }
  rooms.delete(room.code);
}

function leaveRoom(player, reason) {
  const room = player.room;
  if (!room) return;
  if (player.role === 'host') {
    closeRoom(room, reason || 'host_left');
    return;
  }
  room.guests.delete(player);
  player.room = null;
  player.role = null;
  broadcastRoom(room, {
    t: 'player_left',
    code: room.code,
    player: { id: player.id, name: player.name },
    players: roomPlayers(room),
  });
}

function sanitizeName(name) {
  if (typeof name !== 'string') return 'Ameba';
  const clean = name.trim().slice(0, 24);
  return clean || 'Ameba';
}

function handleCreate(player, msg) {
  if (player.room) return sendError(player.ws, 'already_in_room');
  if (rooms.size >= MAX_ROOMS) return sendError(player.ws, 'server_full');

  let code = null;
  if (typeof msg.code === 'string' && msg.code.trim()) {
    code = msg.code.trim().toUpperCase();
    if (!CODE_RE.test(code)) return sendError(player.ws, 'invalid_code');
    if (rooms.has(code)) return sendError(player.ws, 'code_in_use');
  } else {
    code = generateCode();
    if (!code) return sendError(player.ws, 'server_full');
  }

  const room = {
    code,
    host: player,
    guests: new Set(),
    createdAt: Date.now(),
    emptySince: null,
  };
  rooms.set(code, room);
  player.room = room;
  player.role = 'host';
  player.name = sanitizeName(msg.name);

  send(player.ws, {
    t: 'room_created',
    code,
    you: { id: player.id, name: player.name, host: true },
    players: roomPlayers(room),
  });
}

function handleJoin(player, msg) {
  if (player.room) return sendError(player.ws, 'already_in_room');
  const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
  if (!CODE_RE.test(code)) return sendError(player.ws, 'invalid_code');

  const room = rooms.get(code);
  if (!room || !room.host) return sendError(player.ws, 'room_not_found');
  if (room.guests.size >= MAX_GUESTS_PER_ROOM) return sendError(player.ws, 'room_full');

  player.room = room;
  player.role = 'guest';
  player.name = sanitizeName(msg.name);
  room.guests.add(player);

  send(player.ws, {
    t: 'joined',
    code,
    you: { id: player.id, name: player.name, host: false },
    players: roomPlayers(room),
  });
  broadcastRoom(
    room,
    {
      t: 'player_joined',
      code,
      player: { id: player.id, name: player.name, host: false },
      players: roomPlayers(room),
    },
    player
  );
}

function handleRelay(player, msg) {
  const room = player.room;
  if (!room) return sendError(player.ws, 'not_in_room');
  if (!('data' in msg)) return sendError(player.ws, 'missing_data');

  const out = { t: 'relay', from: player.id, data: msg.data };
  if (player.role === 'host') {
    // Anfitrião -> todos os convidados (snapshot/eventos)
    for (const guest of room.guests) send(guest.ws, out);
  } else if (room.host) {
    // Convidado -> anfitrião (input)
    send(room.host.ws, out);
  }
}

function handleMessage(player, raw) {
  // Rate limit básico por conexão
  const now = Date.now();
  if (now - player.rateWindowStart >= RATE_WINDOW_MS) {
    player.rateWindowStart = now;
    player.rateCount = 0;
  }
  player.rateCount += 1;
  if (player.rateCount > RATE_MAX_MESSAGES) {
    if (!player.rateWarned) {
      player.rateWarned = true;
      sendError(player.ws, 'rate_limited');
    }
    return;
  }

  let msg;
  try {
    msg = JSON.parse(raw.toString());
  } catch {
    return sendError(player.ws, 'invalid_json');
  }
  if (!msg || typeof msg.t !== 'string') return sendError(player.ws, 'invalid_message');

  switch (msg.t) {
    case 'create':
      return handleCreate(player, msg);
    case 'join':
      return handleJoin(player, msg);
    case 'leave':
      leaveRoom(player, 'left');
      return send(player.ws, { t: 'left' });
    case 'relay':
      return handleRelay(player, msg);
    case 'ping':
      // O cliente manda {t:'ping', ts:<Date.now()>} e mede a latência no pong.
      return send(player.ws, { t: 'pong', ts: msg.ts ?? null, serverTs: Date.now() });
    default:
      return sendError(player.ws, 'unknown_type');
  }
}

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (req.method === 'GET' && url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, uptime: Math.round(process.uptime()) }));
    return;
  }
  if (req.method === 'GET' && url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Jogo da Ameba — servidor relay. Conecte via WebSocket. Saude: /health\n');
    return;
  }
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: false, error: 'not_found' }));
});

const wss = new WebSocketServer({
  server,
  maxPayload: MAX_PAYLOAD_BYTES,
  // Aceita qualquer origem: o cliente roda no link publico e no app.
  // Sem autenticacao nesta versao; o servidor so repassa mensagens da sala.
});

wss.on('connection', (ws) => {
  const player = {
    id: nextPlayerId++,
    name: 'Ameba',
    ws,
    room: null,
    role: null,
    alive: true,
    rateWindowStart: Date.now(),
    rateCount: 0,
    rateWarned: false,
  };

  send(ws, { t: 'hello', id: player.id, serverTs: Date.now() });

  ws.on('pong', () => {
    player.alive = true;
  });
  ws.on('message', (raw) => {
    try {
      handleMessage(player, raw);
    } catch (err) {
      console.error('erro ao tratar mensagem', err);
      sendError(ws, 'server_error');
    }
  });
  ws.on('close', () => leaveRoom(player, 'disconnected'));
  ws.on('error', () => leaveRoom(player, 'disconnected'));
});

// Heartbeat: derruba conexao morta (celular sem rede, aba fechada sem aviso)
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    // O player fica acessivel via closure; marcamos no proprio socket.
    if (ws._amebaAlive === false) {
      ws.terminate();
      continue;
    }
    ws._amebaAlive = false;
    try {
      ws.ping();
    } catch {
      ws.terminate();
    }
  }
}, HEARTBEAT_MS);

// Liga o pong do socket ao heartbeat acima
wss.on('connection', (ws) => {
  ws._amebaAlive = true;
  ws.on('pong', () => {
    ws._amebaAlive = true;
  });
});

// Limpeza de salas orfas (defesa extra; sala fecha quando o anfitriao sai)
const janitor = setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (!room.host) {
      if (!room.emptySince) room.emptySince = now;
      if (now - room.emptySince > EMPTY_ROOM_TTL_MS) closeRoom(room, 'empty');
    }
  }
}, 15 * 1000);

server.listen(PORT, () => {
  console.log(`Jogo da Ameba relay ouvindo na porta ${PORT}`);
});

function shutdown() {
  clearInterval(heartbeat);
  clearInterval(janitor);
  for (const ws of wss.clients) ws.terminate();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
