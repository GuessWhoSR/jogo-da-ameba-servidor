// Jogo da Ameba — servidor standalone (Render).
//
// Um processo Node só, uma porta só:
//   GET  /            -> o jogo (public/index.html + app.js + app.css)
//   POST /actions     -> ações do jogo (progresso, ranking, salas,
//                        lista pública, Modo Aberto) — mesmo código do
//                        Space, sobre banco em arquivo JSON
//   WS   /ws          -> servidor autoritativo do coop (salas por
//                        código, até 4 jogadores; a partida é simulada
//                        AQUI no servidor — nenhum celular hospeda — e
//                        todos recebem os mesmos snapshots, com o
//                        mesmo ping)
//   GET  /health      -> saúde pro Render (e pra acordar o plano free)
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
  JsonDb,
  createCtx,
  createMatchServer,
  isOffensiveName,
  OFFENSIVE_NAME_MESSAGE,
} from "../dist/actions.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const publicDir = join(root, "public");
const dataDir = process.env.DATA_DIR ?? join(root, "data");
const PORT = Number(process.env.PORT) || 10000;

const db = new JsonDb(dataDir);
const ctx = createCtx(db);
const match = createMatchServer(ctx, Actions);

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

// ---------- servidor autoritativo do coop ----------
// Protocolo (mesma origem, /ws):
//   cliente -> servidor: create / join / leave / input / cmd / ping
//   servidor -> cliente: hello / room_created / joined / room_state /
//                        player_joined / player_left / start /
//                        snapshot / rewards / pong / error
// Quem simula é o servidor (match.ts): clientes só mandam input e
// renderizam snapshot. Criador da sala é só o jogador 1.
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
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        ok: true,
        rooms: match.roomCount(),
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
  const conn = {
    id: nextPlayerId++,
    ws,
    room: null,
    player: null,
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
  console.log(`Jogo da Ameba (standalone) ouvindo na porta ${PORT}`);
});

function shutdown() {
  clearInterval(heartbeat);
  match.shutdown();
  db.saveNow();
  for (const ws of wss.clients) ws.terminate();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
