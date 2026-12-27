// Jogo da Ameba — servidor standalone (Render).
//
// Um processo Node só, uma porta só:
//   GET  /            -> o jogo (public/index.html + app.js + app.css)
//   POST /actions     -> ações do jogo (progresso, ranking, salas,
//                        lista pública, Modo Aberto)
//   POST /auth/*      -> contas com usuário + senha (criar, entrar,
//                        sair, vincular código fixo) com sessão em
//                        cookie httpOnly de 30 dias
//   GET  /auth/me     -> quem está logado neste aparelho
//   WS   /ws          -> servidor autoritativo do coop (salas por
//                        código, até 4 jogadores; a partida é simulada
//                        AQUI no servidor — nenhum celular hospeda — e
//                        todos recebem os mesmos snapshots, com o
//                        mesmo ping)
//   GET  /health      -> saúde pro Render (e pra acordar o plano free)
//
// Banco: DATABASE_URL (Postgres externo, Neon gratuito) guarda
// progresso, ranking, contas e sessões fora do Render — reinício ou
// redeploy não apaga nada. Sem DATABASE_URL, cai pro arquivo local
// data/db.json (desenvolvimento/teste). A connection string mora SÓ
// na variável de ambiente do Render, nunca no código/repositório.
//
// Como o cliente mora no mesmo endereço, a conexão é na mesma origem:
// nada de endereço externo. A simulação das partidas mora em
// server/src/match.ts (bundled em dist/actions.mjs).

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { WebSocketServer, WebSocket } from "ws";
import {
  Actions,
  AuthError,
  createCtx,
  createDb,
  createMatchServer,
  DbUnavailableError,
  isOffensiveName,
  linkCodeToAccount,
  loginAccount,
  logoutSession,
  OFFENSIVE_NAME_MESSAGE,
  registerAccount,
  resolveSession,
  SESSION_COOKIE,
  SESSION_TTL_MS,
} from "../dist/actions.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const publicDir = join(root, "public");
const dataDir = process.env.DATA_DIR ?? join(root, "data");
const PORT = Number(process.env.PORT) || 10000;

const db = createDb({ dataDir, databaseUrl: process.env.DATABASE_URL });
const baseCtx = createCtx(db);
const match = createMatchServer(baseCtx, Actions);

// ---------- sessão (cookie httpOnly) ----------
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    try {
      out[name] = decodeURIComponent(value);
    } catch {
      out[name] = value;
    }
  }
  return out;
}

function sessionToken(req) {
  return parseCookies(req)[SESSION_COOKIE] ?? null;
}

function isSecureRequest(req) {
  return (
    process.env.COOKIE_SECURE === "1" ||
    (req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim() === "https"
  );
}

function sessionCookie(req, token) {
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
    // Expires junto do Max-Age: WebView antigo que ignora Max-Age
    // ainda guarda a sessão pelos 30 dias em vez de apagar ao fechar.
    `Expires=${new Date(Date.now() + SESSION_TTL_MS).toUTCString()}`,
  ];
  if (isSecureRequest(req)) attrs.push("Secure");
  return attrs.join("; ");
}

function clearedSessionCookie(req) {
  const attrs = [
    `${SESSION_COOKIE}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ];
  if (isSecureRequest(req)) attrs.push("Secure");
  return attrs.join("; ");
}

// Cache curto da sessão resolvida: o Modo Aberto sincroniza várias
// vezes por segundo e não precisa bater no banco em toda chamada.
// Logout e login invalidam na hora.
const sessionCache = new Map(); // token -> { user, until }
const SESSION_CACHE_MS = 60_000;

async function resolveUser(req) {
  const token = sessionToken(req);
  if (!token) return null;
  const cached = sessionCache.get(token);
  if (cached && cached.until > Date.now()) return cached.user;
  const user = await resolveSession(db, token);
  if (user) {
    sessionCache.set(token, { user, until: Date.now() + SESSION_CACHE_MS });
    if (sessionCache.size > 5000) sessionCache.clear();
  } else {
    sessionCache.delete(token);
  }
  return user;
}

function rememberSession(token, user) {
  sessionCache.set(token, { user, until: Date.now() + SESSION_CACHE_MS });
}

function forgetSession(token) {
  if (token) sessionCache.delete(token);
}

// ---------- limite de tentativas (força bruta) ----------
const rateBuckets = new Map(); // chave -> { count, resetAt }

function rateLimited(key, max, windowMs) {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) return false;
  return bucket.count >= max;
}

function rateHit(key, windowMs) {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
  } else {
    bucket.count += 1;
  }
  if (rateBuckets.size > 10000) {
    for (const [k, v] of rateBuckets) {
      if (v.resetAt <= now) rateBuckets.delete(k);
    }
  }
}

function rateClear(key) {
  rateBuckets.delete(key);
}

function clientIp(req) {
  const forwarded = (req.headers["x-forwarded-for"] ?? "").split(",")[0].trim();
  return forwarded || req.socket.remoteAddress || "desconhecido";
}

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

// ---------- JSON ----------
const MAX_BODY = 512 * 1024; // snapshot do coop cabe folgado
const MAX_AUTH_BODY = 16 * 1024;

function readBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > max) {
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

function sendJson(res, status, obj, extraHeaders = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(JSON.stringify(obj));
}

function publicUser(user) {
  return user
    ? { username: user.username, linkedCode: user.linkedCode ?? null }
    : null;
}

function storageInfo() {
  const status = db.status();
  return { storage: status.kind, dbReady: status.ready };
}

// ---------- contas (usuário + senha) ----------
async function handleAuth(req, res, url) {
  const send = (status, obj, headers) => sendJson(res, status, obj, headers);
  try {
    if (req.method === "GET" && url === "/auth/me") {
      const user = await resolveUser(req);
      return send(200, { user: publicUser(user), ...storageInfo() });
    }
    if (req.method !== "POST") {
      return send(404, { error: "Rota desconhecida." });
    }
    // Exigir JSON aqui também é proteção: formulário de outro site
    // não consegue mandar application/json sem preflight (sem CORS,
    // o navegador bloqueia), e o cookie é SameSite=Lax.
    if (!/\bapplication\/json\b/.test(req.headers["content-type"] ?? "")) {
      return send(400, { error: "Pedido inválido." });
    }
    let body;
    try {
      body = JSON.parse(await readBody(req, MAX_AUTH_BODY));
    } catch {
      return send(400, { error: "Pedido inválido." });
    }
    const ip = clientIp(req);

    if (url === "/auth/register") {
      const key = `register:${ip}`;
      if (rateLimited(key, 20, 60 * 60 * 1000)) {
        return send(429, {
          error: "Muitas contas criadas daqui em pouco tempo. Espera um pouco e tenta de novo.",
        });
      }
      rateHit(key, 60 * 60 * 1000);
      const result = await registerAccount(db, body ?? {});
      rememberSession(result.token, result.user);
      return send(
        200,
        {
          user: publicUser(result.user),
          coins: result.coins,
          cleared: result.cleared,
          ...storageInfo(),
        },
        { "Set-Cookie": sessionCookie(req, result.token) },
      );
    }

    if (url === "/auth/login") {
      const usernameKey =
        typeof body?.username === "string"
          ? body.username.trim().normalize("NFKC").toLowerCase()
          : "";
      const key = `login:${ip}:${usernameKey}`;
      if (rateLimited(key, 10, 15 * 60 * 1000)) {
        return send(429, {
          error: "Muitas tentativas de entrar. Espera uns minutos e tenta de novo.",
        });
      }
      try {
        const result = await loginAccount(db, body ?? {});
        rateClear(key);
        rememberSession(result.token, result.user);
        return send(
          200,
          {
            user: publicUser(result.user),
            coins: result.coins,
            cleared: result.cleared,
            ...storageInfo(),
          },
          { "Set-Cookie": sessionCookie(req, result.token) },
        );
      } catch (err) {
        if (err instanceof AuthError && err.status === 401) {
          rateHit(key, 15 * 60 * 1000);
        }
        throw err;
      }
    }

    if (url === "/auth/logout") {
      const token = sessionToken(req);
      forgetSession(token);
      await logoutSession(db, token).catch(() => {});
      return send(
        200,
        { ok: true, user: null, ...storageInfo() },
        { "Set-Cookie": clearedSessionCookie(req) },
      );
    }

    if (url === "/auth/link-code") {
      const user = await resolveUser(req);
      if (!user) {
        return send(401, { error: "Entra na sua conta primeiro pra vincular o código." });
      }
      const key = `link:${user.id}`;
      if (rateLimited(key, 20, 60 * 60 * 1000)) {
        return send(429, { error: "Muitas tentativas de vincular. Espera um pouco e tenta de novo." });
      }
      rateHit(key, 60 * 60 * 1000);
      const result = await linkCodeToAccount(db, user, body?.code);
      const token = sessionToken(req);
      if (token) rememberSession(token, result.user);
      return send(200, {
        user: publicUser(result.user),
        coins: result.coins,
        cleared: result.cleared,
        ...storageInfo(),
      });
    }

    return send(404, { error: "Rota desconhecida." });
  } catch (err) {
    if (err instanceof AuthError) {
      return send(err.status, { error: err.message });
    }
    if (err instanceof DbUnavailableError) {
      return send(503, { error: err.message });
    }
    console.error(`Erro em ${url}`, err);
    return send(500, { error: "Algo deu errado no servidor. Tenta de novo." });
  }
}

// ---------- ações do jogo ----------
async function handleActions(req, res) {
  const send = (status, obj) => sendJson(res, status, obj);
  let payload;
  try {
    payload = JSON.parse(await readBody(req));
  } catch {
    return send(400, { error: "Pedido inválido." });
  }
  const def = Actions[payload?.action];
  if (!def) return send(404, { error: "Ação desconhecida." });
  // Regra do dono do jogo, validada no servidor: nome que junta
  // "Julio" com algo ofensivo não entra — vale pra nome do jogador,
  // nome da sala e ranking. Todo o resto é liberado.
  const nameFields = {
    createRoom: ["name", "serverName"],
    joinRoom: ["name"],
    joinArena: ["name"],
    saveRecord: ["name"],
    savePreferences: ["name"],
  }[payload.action];
  if (
    nameFields?.some((field) => isOffensiveName(payload.args?.[field]))
  ) {
    return send(400, { error: OFFENSIVE_NAME_MESSAGE });
  }
  const parsed = def.request.safeParse(payload.args ?? {});
  if (!parsed.success) {
    return send(400, { error: "Dados inválidos. Atualiza a página e tenta de novo." });
  }
  try {
    // Logado com usuário/senha: a ação age na conta, seja qual for o
    // clientId do aparelho. Sem login: convidado/código, como antes.
    const user = await resolveUser(req);
    const data = await def.handler(createCtx(db, user), parsed.data);
    const checked = def.response.safeParse(data);
    if (!checked.success) {
      console.error(`Resposta fora do esquema em ${payload.action}`, checked.error);
      return send(500, { error: "Algo deu errado no servidor. Tenta de novo." });
    }
    return send(200, { data: checked.data });
  } catch (err) {
    if (err instanceof DbUnavailableError) {
      return send(503, { error: err.message });
    }
    console.error(`Erro na ação ${payload.action}`, err);
    return send(500, {
      error:
        err instanceof Error && err.message
          ? err.message
          : "Algo deu errado no servidor. Tenta de novo.",
    });
  }
}

// ---------- servidor autoritativo do coop ----------
// Protocolo (mesma origem, /ws):
//   cliente -> servidor: create / join / leave / input / cmd / ping
//   servidor -> cliente: hello / room_created / joined / room_state /
//                        player_joined / player_left / start /
//                        snapshot / rewards / pong / error
// Quem simula é o servidor (match.ts): clientes só mandam input e
// renderizam snapshot. Criador da sala é só o jogador 1. O cookie de
// sessão viaja no upgrade: logado, a vaga e as recompensas são da
// conta.
const MAX_PAYLOAD_BYTES = 64 * 1024;
const HEARTBEAT_MS = 25 * 1000;
const RATE_WINDOW_MS = 1000;
const RATE_MAX_MESSAGES = 240; // input 30/s + comandos + folga

let nextPlayerId = 1;

function send(ws, obj) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function handleMessage(conn, raw) {
  const now = Date.now();
  if (now - conn.rateWindowStart >= RATE_WINDOW_MS) {
    conn.rateWindowStart = now;
    conn.rateCount = 0;
  }
  conn.rateCount += 1;
  if (conn.rateCount > RATE_MAX_MESSAGES) {
    if (!conn.rateWarned) {
      conn.rateWarned = true;
      send(conn.ws, { t: "error", error: "rate_limited" });
    }
    return;
  }
  let msg;
  try {
    msg = JSON.parse(raw.toString());
  } catch {
    return send(conn.ws, { t: "error", error: "invalid_json" });
  }
  if (!msg || typeof msg.t !== "string") {
    return send(conn.ws, { t: "error", error: "invalid_message" });
  }
  switch (msg.t) {
    case "create":
      void match.createRoom(conn, msg);
      return;
    case "join":
      void match.joinRoom(conn, msg);
      return;
    case "leave":
      match.leave(conn, true);
      return send(conn.ws, { t: "left" });
    case "input":
      match.handleInput(conn, msg);
      return;
    case "cmd":
      void match.handleCommand(conn, msg);
      return;
    case "ping":
      return send(conn.ws, { t: "pong", ts: msg.ts ?? null, serverTs: Date.now() });
    default:
      return send(conn.ws, { t: "error", error: "unknown_type" });
  }
}

// ---------- servidor HTTP + WebSocket ----------
const server = createServer((req, res) => {
  const url = (req.url || "/").split("?")[0];
  if (req.method === "GET" && url === "/health") {
    // ok mesmo com o banco externo fora: o jogo e o coop seguem no
    // ar; o estado do banco vai no corpo pra diagnóstico.
    sendJson(res, 200, {
      ok: true,
      rooms: match.roomCount(),
      uptime: Math.round(process.uptime()),
      ...storageInfo(),
    });
    return;
  }
  if (url.startsWith("/auth/")) {
    void handleAuth(req, res, url);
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
  // Resolve a conta do cookie antes de aceitar: se o banco estiver
  // fora, entra como convidado e o coop continua (recompensa dessa
  // partida cai na identidade do aparelho, como antes das contas).
  resolveUser(req)
    .catch((err) => {
      console.error("WS: não consegui resolver a sessão; entrando como convidado.", err?.message ?? err);
      return null;
    })
    .then((user) => {
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws._amebaUser = user;
        wss.emit("connection", ws, req);
      });
    });
});

wss.on("connection", (ws) => {
  const user = ws._amebaUser ?? null;
  const conn = {
    id: nextPlayerId++,
    ws,
    room: null,
    player: null,
    accountKey: user?.playerKey ?? null,
    accountUsername: user?.username ?? null,
    rateWindowStart: Date.now(),
    rateCount: 0,
    rateWarned: false,
    send(obj) {
      send(ws, obj);
    },
    bufferedAmount() {
      return ws.bufferedAmount;
    },
  };
  ws._amebaAlive = true;
  send(ws, { t: "hello", id: conn.id, serverTs: Date.now() });
  ws.on("pong", () => {
    ws._amebaAlive = true;
  });
  ws.on("message", (raw) => {
    try {
      handleMessage(conn, raw);
    } catch (err) {
      console.error("erro ao tratar mensagem", err);
      send(ws, { t: "error", error: "server_error" });
    }
  });
  ws.on("close", () => match.disconnect(conn));
  ws.on("error", () => match.disconnect(conn));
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
  const status = db.status();
  console.log(
    `Jogo da Ameba (standalone) ouvindo na porta ${PORT} — banco: ${status.kind}${status.kind === "postgres" && !status.ready ? " (conectando…)" : ""}`,
  );
});

function shutdown() {
  clearInterval(heartbeat);
  match.shutdown();
  db.saveNow();
  for (const ws of wss.clients) ws.terminate();
  server.close(() => {
    void db.close().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
