// Teste de integração do standalone: sobe o serviço de verdade numa
// porta de teste e exercita cliente estático, ações (progresso,
// código fixo, sincronização/restauração, ranking, salas, lista
// pública, Modo Aberto) e o servidor autoritativo do coop com 4
// clientes simulados (simulação no servidor, snapshots a 20/s pra
// todos, inputs a 30/s, criador saindo sem fechar a sala, filtro de
// nome, ping).
//
// Uso: npm run build && npm test

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import WebSocket from "ws";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 10123;
const BASE = `http://127.0.0.1:${PORT}`;

let passed = 0;
let failed = 0;
function check(name, cond, extra = "") {
  if (cond) {
    passed++;
    console.log(`  ok  ${name}${extra ? ` (${extra})` : ""}`);
  } else {
    failed++;
    console.log(`FALHA ${name}${extra ? ` (${extra})` : ""}`);
  }
}

async function action(name, args) {
  const res = await fetch(`${BASE}/actions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: name, args }),
  });
  const body = await res.json();
  if (!res.ok || body.error) {
    throw new Error(`${name}: ${body.error ?? res.status}`);
  }
  return body.data;
}

function startServer(dataDir) {
  const proc = spawn("node", ["server/server.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir },
    stdio: ["ignore", "pipe", "pipe"],
  });
  proc.stderr.on("data", (d) => process.stderr.write(`[servidor] ${d}`));
  return proc;
}

async function waitHealth(timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return await res.json();
    } catch {
      /* ainda subindo */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("servidor não subiu");
}

function wsClient() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    const client = {
      ws,
      messages: [],
      waiters: [],
      send(obj) {
        ws.send(JSON.stringify(obj));
      },
      waitFor(pred, timeoutMs = 5000) {
        const found = client.messages.find(pred);
        if (found) return Promise.resolve(found);
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error("timeout esperando mensagem")), timeoutMs);
          client.waiters.push({ pred, res, timer });
        });
      },
      count(pred) {
        return client.messages.filter(pred).length;
      },
    };
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString());
      client.messages.push(msg);
      client.waiters = client.waiters.filter((w) => {
        if (w.pred(msg)) {
          clearTimeout(w.timer);
          w.res(msg);
          return false;
        }
        return true;
      });
    });
    ws.on("open", () => resolve(client));
    ws.on("error", reject);
  });
}

const dataDir = mkdtempSync(join(tmpdir(), "ameba-teste-"));
let server = startServer(dataDir);
try {
  console.log("== sobe o serviço ==");
  const health = await waitHealth();
  check("/health responde ok", health.ok === true, JSON.stringify(health));

  const page = await (await fetch(`${BASE}/`)).text();
  check("página do jogo servida", page.includes("Jogo da Ameba") && page.includes("app.js"));
  const js = await fetch(`${BASE}/app.js`);
  const jsText = await js.text();
  check("bundle do cliente servido", js.ok && jsText.length > 100_000, `${Math.round(jsText.length / 1024)} KB`);
  const css = await fetch(`${BASE}/app.css`);
  check("css servido", css.ok && (await css.text()).length > 5_000);

  console.log("== progresso, código fixo e ranking ==");
  const host = "teste-host-0001";
  const guest = "teste-guest-0002";
  let prog = await action("getProgress", { clientId: host });
  check("progresso inicial zerado com código fixo", prog.coins === 0 && /^AMEBA-/.test(prog.code), prog.code);
  const hostCode = prog.code;
  await action("addCoins", { clientId: host, amount: 500 });
  await action("addEssence", { clientId: host, amount: 100 });
  await action("saveVictory", { clientId: host, difficulty: 0 });
  const bought = await action("buyAccessory", { clientId: host, accessoryId: "florzinha" });
  check("compra na loja debita e equipa", bought.ok && bought.wallet.coins === 460 && bought.wallet.equipped === "florzinha");
  const talent = await action("buyTalent", { clientId: host, talentId: "membrana-viva" });
  check("talento comprado com essência", talent.ok && talent.essence === 88);
  await action("saveRecord", {
    clientId: host, name: "JulioTeste", mode: "solo", seconds: 600,
    kills: 321, level: 18, bosses: 3, difficulty: 1, victory: true, wave: 20,
  });
  const ranking = await action("listRecords", { limit: 10, sort: "wave", mode: "all", clientId: host });
  check("ranking lista o recorde", ranking.records.length === 1 && ranking.records[0].name === "JulioTeste" && ranking.records[0].isMine === true);
  prog = await action("getProgress", { clientId: host });
  check("progresso consolidado", prog.coins === 460 && prog.cleared === 1 && prog.owned.includes("florzinha"));
  const saveCode = prog.saveCode;
  check("código de sincronização gerado", saveCode.startsWith("AMEBA2-"), `${saveCode.length} caracteres`);

  const login = await action("loginWithCode", { clientId: guest, code: hostCode });
  check("entrar com código fixo carrega a conta", login.ok && login.coins === 460 && login.accountCode === hostCode);

  console.log("== salas, lista pública e Modo Aberto (ações) ==");
  const created = await action("createRoom", {
    clientId: host, name: "JulioTeste", difficulty: 1, skin: 0,
    accessory: "florzinha", isPublic: true, serverName: "Sala de teste",
  });
  check("sala pública criada", created.ok && /^[A-Z2-9]{5}$/.test(created.code), created.code);
  const servers = await action("listServers", { clientId: guest });
  check("sala aparece na lista pública", servers.servers.some((s) => s.code === created.code));
  const joined = await action("joinRoom", {
    code: created.code, clientId: guest, name: "AmigoTeste", skin: 1, accessory: null, avoid: [],
  });
  check("convidado entra na sala (slot 1)", joined.ok && joined.slot === 1 && joined.room.players.length === 2);
  const arena = await action("joinArena", { clientId: host, name: "JulioTeste", skin: 0, accessory: null });
  check("Modo Aberto: primeiro vira anfitrião", arena.ok && arena.isHost === true && arena.myId.length > 0);
  const arenaGuest = await action("joinArena", { clientId: guest, name: "AmigoTeste", skin: 1, accessory: null });
  check("Modo Aberto: segundo entra como convidado", arenaGuest.ok && arenaGuest.isHost === false && arenaGuest.players.length === 2);
  await action("leaveArena", { clientId: host });
  await action("leaveArena", { clientId: guest });

  console.log("== servidor autoritativo do coop (4 jogadores) ==");
  const creator = await wsClient();
  await creator.waitFor((m) => m.t === "hello");
  creator.send({
    t: "create", clientId: host, name: "JulioTeste", skin: 0,
    accessory: "florzinha", difficulty: 1, isPublic: true, serverName: "Sala autoritativa",
  });
  const roomCreated = await creator.waitFor((m) => m.t === "room_created");
  check("sala criada no servidor", /^[A-Z2-9]{5}$/.test(roomCreated.code), roomCreated.code);
  const players = [creator];
  for (let i = 0; i < 3; i++) {
    const g = await wsClient();
    await g.waitFor((m) => m.t === "hello");
    g.send({
      t: "join", code: roomCreated.code, clientId: `teste-amigo-000${i}`,
      name: `Amigo${i + 1}`, skin: i + 1, accessory: null,
    });
    const joinedMsg = await g.waitFor((m) => m.t === "joined");
    check(`jogador ${i + 2} entra na sala`, joinedMsg.room.players.length === i + 2);
    players.push(g);
  }
  const fifth = await wsClient();
  await fifth.waitFor((m) => m.t === "hello");
  fifth.send({ t: "join", code: roomCreated.code, clientId: "teste-quinto-01", name: "Quinto", skin: 1, accessory: null });
  const full = await fifth.waitFor((m) => m.t === "error");
  check("quinto jogador é barrado (sala cheia)", full.error === "room_full");
  fifth.ws.close();

  // Nome que junta "Julio" com ofensa é rejeitado no servidor; o resto
  // (inclusive palavrão sozinho) é liberado.
  const offensive = await wsClient();
  await offensive.waitFor((m) => m.t === "hello");
  offensive.send({ t: "join", code: roomCreated.code, clientId: "teste-ofensa-01", name: "Julio bicha", skin: 1, accessory: null });
  const offensiveRes = await offensive.waitFor((m) => m.t === "error");
  check("nome 'Julio bicha' rejeitado no servidor", offensiveRes.error === "offensive_name");
  offensive.ws.close();

  // Líder começa; o servidor simula e manda snapshot pra todo mundo,
  // inclusive pro criador, na mesma taxa. Todos mandam input a 30/s.
  creator.send({ t: "cmd", cmd: "start" });
  const starts = await Promise.all(players.map((c) => c.waitFor((m) => m.t === "start")));
  check("start pra todos com índices 0..3", starts.every((st, i) => st.yourIdx === i));
  let seq = Date.now();
  const inputTimers = players.map((c, i) =>
    setInterval(() => c.send({ t: "input", input: { x: i % 2 ? -0.6 : 0.6, y: 0.3, dash: false, seq: ++seq } }), 33),
  );
  const pingStart = Date.now();
  players[1].send({ t: "ping", ts: pingStart });
  const pong = await players[1].waitFor((m) => m.t === "pong");
  const pingMs = Date.now() - pong.ts;
  await new Promise((r) => setTimeout(r, 2000));
  inputTimers.forEach(clearInterval);
  for (const [i, c] of players.entries()) {
    const received = c.count((m) => m.t === "snapshot");
    check(`jogador ${i + 1} recebeu snapshots do servidor ~20/s`, received >= 34, `${received} em 2s`);
  }
  check("ping medido", pingMs < 1000, `${pingMs} ms (local)`);
  const lastSnap = JSON.parse(players[1].messages.filter((m) => m.t === "snapshot").at(-1).data);
  check("snapshot autoritativo com 4 jogadores", lastSnap.players.length === 4 && lastSnap.t > 0.5, `t=${lastSnap.t}`);

  // Criador cai: a sala NÃO fecha e a partida continua pros outros.
  const snapsBefore = players[1].count((m) => m.t === "snapshot");
  creator.ws.close();
  await new Promise((r) => setTimeout(r, 1200));
  const snapsAfter = players[1].count((m) => m.t === "snapshot");
  check("criador saiu e a partida continuou no servidor", snapsAfter > snapsBefore + 15, `+${snapsAfter - snapsBefore} snapshots`);
  players.slice(1).forEach((c) => c.ws.close());

  console.log("== persistência e restauração após reset do servidor ==");
  server.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 600));
  server = startServer(dataDir);
  await waitHealth();
  prog = await action("getProgress", { clientId: host });
  check("progresso sobrevive a reinício (arquivo JSON)", prog.coins === 460 && prog.cleared === 1);
  server.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 600));

  // Simula o disco efêmero do plano free: servidor volta zerado e o
  // cliente restaura pelo código de sincronização guardado no navegador.
  const freshDir = mkdtempSync(join(tmpdir(), "ameba-teste-fresh-"));
  server = startServer(freshDir);
  await waitHealth();
  const wiped = await action("getProgress", { clientId: host });
  check("servidor zerado começa do zero", wiped.coins === 0 && wiped.cleared === 0);
  const restored = await action("claimProgress", { clientId: host, code: saveCode });
  check("restauração pelo código traz o progresso de volta", restored.ok && restored.coins === 460 && restored.cleared === 1 && restored.accountCode === hostCode);
  const after = await action("getProgress", { clientId: `acct:${hostCode}` });
  check("conta restaurada com o mesmo código fixo", after.coins === 460 && after.code === hostCode && after.owned.includes("florzinha"));
  rmSync(freshDir, { recursive: true, force: true });
} finally {
  server.kill("SIGTERM");
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(`\n${passed} passaram, ${failed} falharam`);
process.exit(failed === 0 ? 0 : 1);
