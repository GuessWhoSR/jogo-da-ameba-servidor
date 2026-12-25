'use strict';

/**
 * Teste local do relay: sobe o servidor numa porta livre, conecta
 * anfitriao + 2 convidados simulados e verifica o protocolo inteiro.
 * Uso: npm test
 */

const { spawn } = require('child_process');
const http = require('http');
const WebSocket = require('ws');

const PORT = 18765;
const BASE = `ws://127.0.0.1:${PORT}`;

let failures = 0;
function check(label, cond, extra) {
  if (cond) {
    console.log(`  ok   ${label}`);
  } else {
    failures += 1;
    console.log(`  FALHA ${label}${extra ? ' — ' + extra : ''}`);
  }
}

function connect() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(BASE);
    const client = { ws, queue: [], waiters: [] };
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      const idx = client.waiters.findIndex((w) => w.pred(msg));
      if (idx >= 0) {
        const [w] = client.waiters.splice(idx, 1);
        w.resolve(msg);
      } else {
        client.queue.push(msg);
      }
    });
    ws.on('error', reject);
    client.waitFor = (pred, timeoutMs = 3000) =>
      new Promise((resolveWait, rejectWait) => {
        const idx = client.queue.findIndex(pred);
        if (idx >= 0) return resolveWait(client.queue.splice(idx, 1)[0]);
        const waiter = { pred, resolve: resolveWait };
        client.waiters.push(waiter);
        setTimeout(() => {
          const i = client.waiters.indexOf(waiter);
          if (i >= 0) {
            client.waiters.splice(i, 1);
            rejectWait(new Error('timeout esperando mensagem'));
          }
        }, timeoutMs);
      });
    client.send = (obj) => ws.send(JSON.stringify(obj));
    ws.on('open', () => resolve(client));
  });
}

function getHealth() {
  return new Promise((resolve, reject) => {
    http
      .get(`http://127.0.0.1:${PORT}/health`, (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
      })
      .on('error', reject);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const server = spawn('node', ['server.js'], {
    cwd: __dirname,
    env: Object.assign({}, process.env, { PORT: String(PORT) }),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (c) => (serverLog += c));
  server.stderr.on('data', (c) => (serverLog += c));

  try {
    // Espera o servidor responder /health
    let health = null;
    for (let i = 0; i < 50 && !health; i++) {
      try {
        health = await getHealth();
      } catch {
        await sleep(100);
      }
    }
    check('GET /health responde ok', !!health && health.status === 200 && health.body.ok === true,
      health ? JSON.stringify(health.body) : serverLog);

    console.log('criar e entrar em sala:');
    const host = await connect();
    const helloHost = await host.waitFor((m) => m.t === 'hello');
    check('anfitriao recebe hello com id', typeof helloHost.id === 'number');

    host.send({ t: 'create', name: 'Julio' });
    const created = await host.waitFor((m) => m.t === 'room_created');
    check('sala criada com codigo de 5 caracteres legiveis',
      /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/.test(created.code), created.code);
    const code = created.code;

    const guest1 = await connect();
    await guest1.waitFor((m) => m.t === 'hello');
    guest1.send({ t: 'join', code, name: 'Amigo 1' });
    const joined1 = await guest1.waitFor((m) => m.t === 'joined');
    check('convidado 1 entra e ve 2 jogadores', joined1.players.length === 2);
    const hostSawJoin = await host.waitFor((m) => m.t === 'player_joined');
    check('anfitriao e avisado da entrada', hostSawJoin.player.name === 'Amigo 1');

    const guest2 = await connect();
    await guest2.waitFor((m) => m.t === 'hello');
    guest2.send({ t: 'join', code: code.toLowerCase(), name: 'Amigo 2' });
    const joined2 = await guest2.waitFor((m) => m.t === 'joined');
    check('convidado 2 entra (codigo minusculo aceito), 3 jogadores',
      joined2.players.length === 3);
    await host.waitFor((m) => m.t === 'player_joined');
    await guest1.waitFor((m) => m.t === 'player_joined');

    console.log('relay nos dois sentidos:');
    host.send({ t: 'relay', data: { kind: 'snapshot', tick: 42, players: [1, 2, 3] } });
    const snap1 = await guest1.waitFor((m) => m.t === 'relay');
    const snap2 = await guest2.waitFor((m) => m.t === 'relay');
    check('snapshot do anfitriao chega aos 2 convidados, intacto',
      snap1.data.tick === 42 && snap2.data.tick === 42 && snap1.from === created.you.id);

    guest1.send({ t: 'relay', data: { kind: 'input', dx: 0.5, dy: -0.5, dash: true } });
    const input = await host.waitFor((m) => m.t === 'relay');
    check('input do convidado chega ao anfitriao com remetente certo',
      input.data.dash === true && input.from === joined1.you.id);

    console.log('erros e limites:');
    const stranger = await connect();
    await stranger.waitFor((m) => m.t === 'hello');
    stranger.send({ t: 'join', code: 'ZZZZZ', name: 'Perdido' });
    const notFound = await stranger.waitFor((m) => m.t === 'error');
    check('codigo inexistente -> room_not_found', notFound.error === 'room_not_found');
    stranger.send({ t: 'join', code: 'oi!', name: 'Perdido' });
    const invalid = await stranger.waitFor((m) => m.t === 'error');
    check('codigo malformado -> invalid_code', invalid.error === 'invalid_code');
    stranger.ws.close();

    // Sala cheia: entra um 3o convidado (4 no total), o 4o e recusado
    const guest3 = await connect();
    await guest3.waitFor((m) => m.t === 'hello');
    guest3.send({ t: 'join', code, name: 'Amigo 3' });
    await guest3.waitFor((m) => m.t === 'joined');
    const guest4 = await connect();
    await guest4.waitFor((m) => m.t === 'hello');
    guest4.send({ t: 'join', code, name: 'Amigo 4' });
    const full = await guest4.waitFor((m) => m.t === 'error');
    check('5o jogador -> room_full', full.error === 'room_full');
    guest4.ws.close();
    guest3.send({ t: 'leave' });
    const hostSawLeave = await host.waitFor((m) => m.t === 'player_left');
    check('anfitriao e avisado quando convidado sai', hostSawLeave.player.name === 'Amigo 3');
    guest3.ws.close();

    console.log('latencia local do relay (ping/pong e relay ida-e-volta):');
    const pings = [];
    for (let i = 0; i < 20; i++) {
      const t0 = Date.now();
      guest1.send({ t: 'ping', ts: t0 });
      const pong = await guest1.waitFor((m) => m.t === 'pong');
      pings.push(Date.now() - pong.ts);
    }
    pings.sort((a, b) => a - b);
    const pingMedian = pings[Math.floor(pings.length / 2)];
    console.log(`  ping/pong: mediana ${pingMedian} ms, max ${pings[pings.length - 1]} ms`);
    check('ping/pong local abaixo de 20 ms (mediana)', pingMedian < 20);

    // Relay ida e volta: convidado -> anfitriao -> convidados
    const relays = [];
    for (let i = 0; i < 20; i++) {
      const t0 = Date.now();
      guest1.send({ t: 'relay', data: { kind: 'input', seq: i } });
      const got = await host.waitFor((m) => m.t === 'relay' && m.data.seq === i);
      host.send({ t: 'relay', data: { kind: 'snapshot', seq: got.data.seq } });
      await guest1.waitFor((m) => m.t === 'relay' && m.data.seq === i);
      relays.push(Date.now() - t0);
    }
    relays.sort((a, b) => a - b);
    const relayMedian = relays[Math.floor(relays.length / 2)];
    console.log(`  relay ida-e-volta: mediana ${relayMedian} ms, max ${relays[relays.length - 1]} ms`);
    check('relay ida-e-volta local abaixo de 20 ms (mediana)', relayMedian < 20);

    console.log('anfitriao sai -> sala fecha:');
    host.ws.close();
    const closed1 = await guest1.waitFor((m) => m.t === 'room_closed');
    const closed2 = await guest2.waitFor((m) => m.t === 'room_closed');
    check('convidados recebem room_closed', closed1.code === code && closed2.code === code);

    const late = await connect();
    await late.waitFor((m) => m.t === 'hello');
    late.send({ t: 'join', code, name: 'Atrasado' });
    const gone = await late.waitFor((m) => m.t === 'error');
    check('entrar depois do fechamento -> room_not_found', gone.error === 'room_not_found');
    late.ws.close();
    guest1.ws.close();
    guest2.ws.close();
  } finally {
    server.kill('SIGTERM');
    await sleep(300);
    if (!server.killed) server.kill('SIGKILL');
  }

  if (failures > 0) {
    console.log(`\n${failures} verificacao(oes) falharam.`);
    process.exit(1);
  }
  console.log('\nTodos os testes passaram.');
}

main().catch((err) => {
  console.error('erro no teste:', err);
  process.exit(1);
});
