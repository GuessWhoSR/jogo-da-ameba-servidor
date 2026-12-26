// Teste de integração do standalone: sobe o serviço de verdade numa
// porta de teste e exercita cliente estático, ações (progresso,
// código fixo, sincronização/restauração, ranking, salas, lista
// pública, Modo Aberto), contas com usuário/senha (criar, entrar,
// sair, vincular código, progresso seguindo a conta entre aparelhos)
// e o servidor autoritativo do coop com 4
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

async function authCall(path, body, cookie) {
  const res = await fetch(`${BASE}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...(cookie ? { cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: res.status,
    setCookie: res.headers.get("set-cookie") ?? "",
    body: await res.json(),
  };
}

async function actionWithCookie(name, args, cookie) {
  const res = await fetch(`${BASE}/actions`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ action: name, args }),
  });
  const body = await res.json();
  if (!res.ok || body.error) throw new Error(`${name}: ${body.error ?? res.status}`);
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
  check("compra na loja debita e equipa", bought.ok && bought.wallet.coins === 460 && bought.wallet.equipped === "florzinha||");
  // Três encaixes ao mesmo tempo: rosto e costas não derrubam a cabeça.
  await action("addCoins", { clientId: host, amount: 240 });
  const boughtFace = await action("buyAccessory", { clientId: host, accessoryId: "oculos-corrida" });
  const boughtBack = await action("buyAccessory", { clientId: host, accessoryId: "mochila-explorador" });
  check("três acessórios equipados juntos", boughtFace.ok && boughtBack.ok && boughtBack.wallet.equipped === "florzinha|oculos-corrida|mochila-explorador");
  const removedFace = await action("equipAccessory", { clientId: host, accessoryId: null, slot: "rosto" });
  check("tirar um encaixe mantém os outros", removedFace.ok && removedFace.wallet.equipped === "florzinha||mochila-explorador");
  await action("equipAccessory", { clientId: host, accessoryId: "oculos-corrida" });
  const talent = await action("buyTalent", { clientId: host, talentId: "membrana-viva" });
  check("talento comprado com essência", talent.ok && talent.essence === 88);
  await action("saveRecord", {
    clientId: host, name: "JulioTeste", mode: "solo", seconds: 600,
    kills: 321, level: 18, bosses: 3, difficulty: 1, victory: true, wave: 20,
  });
  const ranking = await action("listRecords", { limit: 10, sort: "wave", mode: "all", clientId: host });
  check("ranking lista o recorde", ranking.records.length === 1 && ranking.records[0].name === "JulioTeste" && ranking.records[0].isMine === true);
  prog = await action("getProgress", { clientId: host });
  check("progresso consolidado (com conversão das skins de corpo)", prog.coins === 1390 && prog.skinConversion.coins === 930 && prog.skinConversion.skins === 4 && prog.cleared === 1 && prog.owned.includes("florzinha"));
  const weeklyBuy = await action("buyFragmentItem", { clientId: host, itemId: "acessorio-semana" });
  check("acessório da semana exige Fragmentos", weeklyBuy.ok === false && /Faltam/.test(weeklyBuy.error ?? ""));
  const newAccessory = await action("buyAccessory", { clientId: host, accessoryId: "monoculo" });
  check("acessório novo da reformulação comprável", newAccessory.ok && newAccessory.wallet.coins === 290 && newAccessory.wallet.equipped.includes("monoculo"));
  prog = await action("getProgress", { clientId: host });
  check("conversão não paga duas vezes", prog.coins === 290 && prog.skinConversion.coins === 930);
  const saveCode = prog.saveCode;
  check("código de sincronização gerado", saveCode.startsWith("AMEBA2-"), `${saveCode.length} caracteres`);

  console.log("== desafio semanal ==");
  const weeklyTester = "teste-semana-01";
  const week = "2026-12-21";
  await action("saveRecord", {
    clientId: weeklyTester, name: "SemanaTeste", mode: "solo", seconds: 700,
    kills: 500, level: 20, bosses: 3, difficulty: 1, victory: false, wave: 16, weekly: week,
  });
  const claim1 = await action("claimWeekly", { clientId: weeklyTester, week });
  check("metas da semana pagam horda 10+15", claim1.grantedFragments === 25 && claim1.bestWave === 16, JSON.stringify(claim1));
  const claim2 = await action("claimWeekly", { clientId: weeklyTester, week });
  check("resgatar de novo não paga duas vezes", claim2.grantedFragments === 0);
  await action("saveRecord", {
    clientId: weeklyTester, name: "SemanaTeste", mode: "solo", seconds: 900,
    kills: 800, level: 24, bosses: 4, difficulty: 1, victory: true, wave: 20, weekly: week,
  });
  const claim3 = await action("claimWeekly", { clientId: weeklyTester, week });
  check("vitória da semana paga a meta final", claim3.grantedFragments === 15 && claim3.weeklyClaimed === 7);
  const weeklyRanking = await action("listRecords", { limit: 10, sort: "wave", mode: "all", weekly: week, clientId: weeklyTester });
  check("ranking da semana só tem runs da semana", weeklyRanking.records.length === 2 && weeklyRanking.records[0].wave === 20);
  const weeklyProg = await action("getProgress", { clientId: weeklyTester });
  check("progresso guarda semana e metas", weeklyProg.weeklyKey === week && weeklyProg.weeklyClaimed === 7 && weeklyProg.fragment.fragments === 40);

  console.log("== perfil, conquistas e medalhas ==");
  const profileTester = "teste-perfil-01";
  await action("saveRecord", {
    clientId: profileTester, name: "PerfilTeste", mode: "coop", seconds: 900,
    kills: 1500, level: 21, bosses: 4, difficulty: 2, victory: true, wave: 23,
    damageByPower: { garra: 50000, laser: 120000 },
  });
  await action("saveRecord", {
    clientId: profileTester, name: "PerfilTeste", mode: "solo", seconds: 600,
    kills: 700, level: 18, bosses: 2, difficulty: 0, victory: true, wave: 20,
    damageByPower: { garra: 30000 },
  });
  const myProfile = await action("getMyProfile", { clientId: profileTester });
  check(
    "perfil acumula dano da vida e horda por dificuldade",
    myProfile.profile.bestWave === 23 &&
      myProfile.profile.damageByPower[0].powerId === "laser" &&
      myProfile.profile.damageByPower[1].damage === 80000 &&
      myProfile.profile.bestByDifficulty[2].bestWave === 23 &&
      myProfile.profile.bestByDifficulty[0].victories === 1 &&
      myProfile.profile.coopRuns === 1 &&
      myProfile.profile.totalKills === 2200,
    JSON.stringify(myProfile.profile),
  );
  const profileRanking = await action("listRecords", {
    limit: 10, sort: "wave", mode: "all", difficulty: 2, clientId: guest,
  });
  const profileEntry = profileRanking.records.find((r) => r.name === "PerfilTeste");
  check("ranking traz id público do perfil", Boolean(profileEntry?.profileId));
  const publicProfile = await action("getPublicProfile", { profileId: profileEntry.profileId });
  check(
    "perfil público pelo ranking (sem chave interna)",
    publicProfile.profile?.name === "PerfilTeste" &&
      publicProfile.profile?.bestWave === 23 &&
      !("playerKey" in publicProfile.profile),
  );
  const missingProfile = await action("getPublicProfile", { profileId: "ZZZZZZZZZZ" });
  check("perfil inexistente volta null", missingProfile.profile === null);

  const login = await action("loginWithCode", { clientId: guest, code: hostCode });
  check("entrar com código fixo carrega a conta", login.ok && login.coins === 290 && login.accountCode === hostCode);

  console.log("== contas com usuário e senha ==");
  const contaGuest = "teste-conta-guest";
  await action("addCoins", { clientId: contaGuest, amount: 321 });
  await action("saveRecord", {
    clientId: contaGuest, name: "ContaTeste", mode: "solo", seconds: 300,
    kills: 100, level: 10, bosses: 1, difficulty: 0, victory: false, wave: 12,
  });
  const registered = await authCall("/auth/register", {
    username: "ContaTeste",
    password: "senha123",
    currentClientId: contaGuest,
    linkCode: hostCode,
  });
  check(
    "criar conta junta progresso do aparelho + código vinculado",
    registered.status === 200 &&
      registered.body.user.username === "ContaTeste" &&
      registered.body.user.linkedCode === hostCode &&
      registered.body.coins === 321 &&
      registered.body.cleared === 1,
    JSON.stringify(registered.body),
  );
  check(
    "sessão em cookie httpOnly",
    registered.setCookie.includes("ameba_sessao=") &&
      registered.setCookie.includes("HttpOnly") &&
      registered.setCookie.includes("SameSite=Lax"),
  );
  const cookie1 = registered.setCookie.split(";")[0];
  const me = await authCall("/auth/me", undefined, cookie1);
  check("quem está logado", me.body.user?.username === "ContaTeste" && me.body.storage === "arquivo");
  const meGuest = await authCall("/auth/me");
  check("sem cookie, convidado", meGuest.body.user === null);
  const progOutroAparelho = await actionWithCookie(
    "getProgress",
    { clientId: "outro-aparelho-9999" },
    cookie1,
  );
  check(
    "progresso segue a conta em outro aparelho (sem código)",
    progOutroAparelho.coins === 321 &&
      progOutroAparelho.accountUsername === "ContaTeste" &&
      progOutroAparelho.signedIn === true,
  );
  await actionWithCookie("addCoins", { clientId: "outro-aparelho-9999", amount: 40 }, cookie1);
  const prog500 = await actionWithCookie("getProgress", { clientId: "qualquer-0001" }, cookie1);
  check("ganhos logado caem na conta", prog500.coins === 361);
  const rankingConta = await actionWithCookie(
    "listRecords",
    { limit: 10, sort: "wave", mode: "all", clientId: "qualquer-0001" },
    cookie1,
  );
  check(
    "recordes antigos passam a ser da conta no ranking",
    rankingConta.records.some((r) => r.name === "JulioTeste" && r.isMine) &&
      rankingConta.records.some((r) => r.name === "ContaTeste" && r.isMine),
  );
  const duplicate = await authCall("/auth/register", {
    username: "contateste",
    password: "outrasenha",
  });
  check("usuário repetido (outra caixa) é recusado", duplicate.status === 409);
  const offensiveUser = await authCall("/auth/register", {
    username: "JulioBicha",
    password: "senha123",
  });
  check("usuário 'Julio'+ofensa é recusado", offensiveUser.status === 400);
  const shortPassword = await authCall("/auth/register", {
    username: "SenhaCurta",
    password: "123",
  });
  check("senha curta é recusada", shortPassword.status === 400);
  const wrongLogin = await authCall("/auth/login", {
    username: "ContaTeste",
    password: "senha-errada",
  });
  const unknownLogin = await authCall("/auth/login", {
    username: "NaoExiste123",
    password: "senha-errada",
  });
  check(
    "login errado não revela se o usuário existe",
    wrongLogin.status === 401 &&
      unknownLogin.status === 401 &&
      wrongLogin.body.error === unknownLogin.body.error,
  );
  const loggedIn = await authCall("/auth/login", {
    username: "contateste",
    password: "senha123",
  });
  check(
    "entrar com usuário e senha carrega a conta",
    loggedIn.status === 200 && loggedIn.body.coins === 361,
  );
  const cookie2 = loggedIn.setCookie.split(";")[0];
  const second = await authCall("/auth/register", {
    username: "OutraConta",
    password: "senha456",
  });
  const cookieSecond = second.setCookie.split(";")[0];
  const relink = await authCall("/auth/link-code", { code: hostCode }, cookieSecond);
  check("código já vinculado não vincula em outra conta", relink.status === 409);
  const linkGuest = "teste-link-guest";
  await action("addCoins", { clientId: linkGuest, amount: 999 });
  const linkProg = await action("getProgress", { clientId: linkGuest });
  const linked = await authCall("/auth/link-code", { code: linkProg.code }, cookieSecond);
  check(
    "vincular código depois junta o progresso na conta",
    linked.status === 200 && linked.body.coins === 999 && linked.body.user.linkedCode === linkProg.code,
  );
  const loggedOut = await authCall("/auth/logout", {}, cookie2);
  check("sair limpa a sessão", loggedOut.status === 200 && loggedOut.setCookie.includes("Max-Age=0"));
  const meAfterLogout = await authCall("/auth/me", undefined, cookie2);
  check("sessão morta não loga mais", meAfterLogout.body.user === null);
  const progAfterLogout = await actionWithCookie(
    "getProgress",
    { clientId: "depois-do-logout" },
    cookie2,
  );
  check(
    "depois de sair, volta a ser convidado (sem vazar a conta)",
    progAfterLogout.coins === 0 && progAfterLogout.accountUsername === null,
  );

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
  // Sinal do coop: jogador 2 marca perigo; o snapshot autoritativo
  // carrega o ping pra todo mundo. O segundo sinal imediato cai no
  // anti-spam do núcleo e não substitui o primeiro.
  players[1].send({ t: "input", input: { x: 0.6, y: 0.3, dash: false, seq: ++seq, signalId: "perigo", signalSeq: 1 } });
  players[1].send({ t: "input", input: { x: 0.6, y: 0.3, dash: false, seq: ++seq, signalId: "comemorar", signalSeq: 2 } });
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
  const signalSnaps = players[2].messages
    .filter((m) => m.t === "snapshot")
    .map((m) => { try { return JSON.parse(m.data).signals ?? []; } catch { return []; } });
  check(
    "ping de perigo chega pros parceiros no snapshot",
    signalSnaps.some((sigs) => sigs.some((sig) => sig[0] === 1 && sig[1] === "perigo")),
  );
  check(
    "anti-spam: segundo sinal imediato não substitui o primeiro",
    !signalSnaps.some((sigs) => sigs.some((sig) => sig[1] === "comemorar")),
  );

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
  check("progresso sobrevive a reinício (arquivo JSON)", prog.coins === 290 && prog.cleared === 1);
  const relogin = await authCall("/auth/login", {
    username: "ContaTeste",
    password: "senha123",
  });
  check(
    "conta sobrevive a reinício e entra de novo",
    relogin.status === 200 && relogin.body.coins === 361,
  );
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
  check("restauração pelo código traz o progresso de volta", restored.ok && restored.coins === 290 && restored.cleared === 1 && restored.accountCode === hostCode);
  const after = await action("getProgress", { clientId: `acct:${hostCode}` });
  check("conta restaurada com o mesmo código fixo", after.coins === 290 && after.code === hostCode && after.owned.includes("florzinha"));
  rmSync(freshDir, { recursive: true, force: true });
} finally {
  server.kill("SIGTERM");
  rmSync(dataDir, { recursive: true, force: true });
}

console.log(`\n${passed} passaram, ${failed} falharam`);
process.exit(failed === 0 ? 0 : 1);
