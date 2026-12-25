// Jogo da Ameba — servidor standalone (Render).
//
// Um processo Node só, uma porta só:
//   GET  /            -> o jogo (public/index.html + app.js + app.css)
//   POST /actions     -> ações do jogo (progresso, ranking, salas,
//                        lista pública, Modo Aberto) — mesmo código do
//                        Space, sobre banco em arquivo JSON
//   WS   /ws          -> relay rápido do coop (salas por código,
//                        até 4 jogadores; anfitrião simula, servidor
//                        só repassa snapshots e inputs)
//   GET  /health      -> saúde pro Render (e pra acordar o plano free)
//
// O relay reaproveita o protocolo já testado do servidor original
// (jogo-da-ameba-servidor). Como o cliente mora no mesmo endereço, a
// conexão é na mesma origem: nada de endereço externo.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { WebSocketServer, WebSocket } from "ws";
import { Actions, JsonDb, createCtx } from "../dist/actions.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const publicDir = join(root, "public");
const dataDir = process.env.DATA_DIR ?? join(root, "data");
const PORT = Number(process.env.PORT) || 10000;

const db = new JsonDb(dataDir);
const ctx = createCtx(db);

// ---------- arquivos do jogo ----------
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};
const staticCache = new Map();

async function serveStatic(req, res, urlPath) {
  const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const filePath = normalize(join(publicDir, rel));
  if (!filePath.startsWith(publicDir)) {
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "not_found" }));
    return;
  }
  try {
    let entry = staticCache.get(filePath);
    if (!entry) {
      const body = await readFile(filePath);
      entry = { body, gz: gzipSync(body) };
      staticCache.set(filePath, entry);
    }
    const type = MIME[extname(filePath)] ?? "application/octet-stream";
    const compressible = /\.(html|js|css|json|svg)$/.test(filePath);
    const acceptsGzip = /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
    res.writeHead(200, {
      "Content-Type": type,
      // Sem hash no nome dos arquivos: nada de cache velho depois de
      // um deploy novo. O gzip segura o tamanho.
      "Cache-Control": "no-cache",
      ...(compressible && acceptsGzip
        ? { "Content-Encoding": "gzip", Vary: "Accept-Encoding" }
        : {}),
    });
    res.end(compressible && acceptsGzip ? entry.gz : entry.body);
  } catch {
    // Rota desconhecida: devolve o jogo (ele é uma página só).
    if (!extname(rel)) {
      await serveStatic(req, res, "/");
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "not_found" }));
  }
}

// ---------- ações do jogo ----------
const MAX_ACTION_BODY = 512 * 1024; // snapshot do coop cabe folgado

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_ACTION_BODY) {
        reject(new Error("body_too_large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function handleActions(req, res) {
  const send = (status, obj) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(obj));
  };
  let payload;
  try {
    payload = JSON.parse(await readBody(req));
  } catch {
    return send(400, { error: "Pedido inválido." });
  }
  const def = Actions[payload?.action];
  if (!def) return send(404, { error: "Ação desconhecida." });
  const parsed = def.request.safeParse(payload.args ?? {});
  if (!parsed.success) {
    return send(400, { error: "Dados inválidos. Atualiza a página e tenta de novo." });
  }
  try {
    const data = await def.handler(ctx, parsed.data);
    const checked = def.response.safeParse(data);
    if (!checked.success) {
      console.error(`Resposta fora do esquema em ${payload.action}`, checked.error);
      return send(500, { error: "Algo deu errado no servidor. Tenta de novo." });
    }
    return send(200, { data: checked.data });
  } catch (err) {
    console.error(`Erro na ação ${payload.action}`, err);
    return send(500, {
      error:
        err instanceof Error && err.message
          ? err.message
          : "Algo deu errado no servidor. Tenta de novo.",
    });
  }
}

// ---------- relay rápido do coop (protocolo do servidor original) ----------
const MAX_PAYLOAD_BYTES = 64 * 1024;
const MAX_GUESTS_PER_ROOM = 3; // 4 jogadores no total
const MAX_ROOMS = 500;
const HEARTBEAT_MS = 25 * 1000;
const RATE_WINDOW_MS = 1000;
const RATE_MAX_MESSAGES = 240; // snapshot 20/s + input 30/s + folga
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 5;
const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

const rooms = new Map();
let nextPlayerId = 1;

function generateCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = "";
    for (let i = 0; i < CODE_LENGTH; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return null;
}

function send(ws, obj) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function sendError(ws, error) {
  send(ws, { t: "error", error });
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
  broadcastRoom(room, { t: "room_closed", code: room.code, reason: reason || "host_left" });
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
  if (player.role === "host") {
    closeRoom(room, reason || "host_left");
    return;
  }
  room.guests.delete(player);
  player.room = null;
  player.role = null;
  broadcastRoom(room, {
    t: "player_left",
    code: room.code,
    player: { id: player.id, name: player.name },
    players: roomPlayers(room),
  });
}

function sanitizeName(name) {
  if (typeof name !== "string") return "Ameba";
  const clean = name.trim().slice(0, 24);
  return clean || "Ameba";
}

function handleCreate(player, msg) {
  if (player.room) return sendError(player.ws, "already_in_room");
  if (rooms.size >= MAX_ROOMS) return sendError(player.ws, "server_full");
  let code = null;
  if (typeof msg.code === "string" && msg.code.trim()) {
    code = msg.code.trim().toUpperCase();
    if (!CODE_RE.test(code)) return sendError(player.ws, "invalid_code");
    if (rooms.has(code)) return sendError(player.ws, "code_in_use");
  } else {
    code = generateCode();
    if (!code) return sendError(player.ws, "server_full");
  }
  const room = { code, host: player, guests: new Set(), createdAt: Date.now() };
  rooms.set(code, room);
  player.room = room;
  player.role = "host";
  player.name = sanitizeName(msg.name);
  send(player.ws, {
    t: "room_created",
    code,
    you: { id: player.id, name: player.name, host: true },
    players: roomPlayers(room),
  });
}

function handleJoin(player, msg) {
  if (player.room) return sendError(player.ws, "already_in_room");
  const code = typeof msg.code === "string" ? msg.code.trim().toUpperCase() : "";
  if (!CODE_RE.test(code)) return sendError(player.ws, "invalid_code");
  const room = rooms.get(code);
  if (!room || !room.host) return sendError(player.ws, "room_not_found");
  if (room.guests.size >= MAX_GUESTS_PER_ROOM) return sendError(player.ws, "room_full");
  player.room = room;
  player.role = "guest";
  player.name = sanitizeName(msg.name);
  room.guests.add(player);
  send(player.ws, {
    t: "joined",
    code,
    you: { id: player.id, name: player.name, host: false },
    players: roomPlayers(room),
  });
  broadcastRoom(
    room,
    {
      t: "player_joined",
      code,
      player: { id: player.id, name: player.name, host: false },
      players: roomPlayers(room),
    },
    player,
  );
}

function handleRelay(player, msg) {
  const room = player.room;
  if (!room) return sendError(player.ws, "not_in_room");
  if (!("data" in msg)) return sendError(player.ws, "missing_data");
  const out = { t: "relay", from: player.id, data: msg.data };
  if (player.role === "host") {
    for (const guest of room.guests) send(guest.ws, out);
  } else if (room.host) {
    send(room.host.ws, out);
  }
}

function handleMessage(player, raw) {
  const now = Date.now();
  if (now - player.rateWindowStart >= RATE_WINDOW_MS) {
    player.rateWindowStart = now;
    player.rateCount = 0;
  }
  player.rateCount += 1;
  if (player.rateCount > RATE_MAX_MESSAGES) {
    if (!player.rateWarned) {
      player.rateWarned = true;
      sendError(player.ws, "rate_limited");
    }
    return;
  }
  let msg;
  try {
    msg = JSON.parse(raw.toString());
  } catch {
    return sendError(player.ws, "invalid_json");
  }
  if (!msg || typeof msg.t !== "string") return sendError(player.ws, "invalid_message");
  switch (msg.t) {
    case "create":
      return handleCreate(player, msg);
    case "join":
      return handleJoin(player, msg);
    case "leave":
      leaveRoom(player, "left");
      return send(player.ws, { t: "left" });
    case "relay":
      return handleRelay(player, msg);
    case "ping":
      return send(player.ws, { t: "pong", ts: msg.ts ?? null, serverTs: Date.now() });
    default:
      return sendError(player.ws, "unknown_type");
  }
}

// ---------- servidor HTTP + WebSocket ----------
const server = createServer((req, res) => {
  const url = (req.url || "/").split("?")[0];
  if (req.method === "GET" && url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        rooms: rooms.size,
        uptime: Math.round(process.uptime()),
      }),
    );
    return;
  }
  if (req.method === "POST" && url === "/actions") {
    void handleActions(req, res);
    return;
  }
  if (req.method === "GET") {
    void serveStatic(req, res, url);
    return;
  }
  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ ok: false, error: "not_found" }));
});

const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD_BYTES });

server.on("upgrade", (req, socket, head) => {
  const url = (req.url || "/").split("?")[0];
  if (url !== "/ws") {
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit("connection", ws, req);
  });
});

wss.on("connection", (ws) => {
  const player = {
    id: nextPlayerId++,
    name: "Ameba",
    ws,
    room: null,
    role: null,
    rateWindowStart: Date.now(),
    rateCount: 0,
    rateWarned: false,
  };
  ws._amebaAlive = true;
  send(ws, { t: "hello", id: player.id, serverTs: Date.now() });
  ws.on("pong", () => {
    ws._amebaAlive = true;
  });
  ws.on("message", (raw) => {
    try {
      handleMessage(player, raw);
    } catch (err) {
      console.error("erro ao tratar mensagem", err);
      sendError(ws, "server_error");
    }
  });
  ws.on("close", () => leaveRoom(player, "disconnected"));
  ws.on("error", () => leaveRoom(player, "disconnected"));
});

// Heartbeat: derruba conexão morta (celular sem rede, aba fechada).
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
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

server.listen(PORT, () => {
  console.log(`Jogo da Ameba (standalone) ouvindo na porta ${PORT}`);
});

function shutdown() {
  clearInterval(heartbeat);
  db.saveNow();
  for (const ws of wss.clients) ws.terminate();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
