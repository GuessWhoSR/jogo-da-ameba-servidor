// Teste de integração do modo Postgres (Neon em produção).
//
// Uso: DATABASE_URL=postgres://usuario:senha@host/banco npm run test:postgres
// Sem DATABASE_URL ele só avisa e sai (o `npm test` cobre o fallback
// em arquivo). Use um banco DESCARTÁVEL: o teste cria conta/progresso
// nele e confere as tabelas por dentro (hash da senha, sessão etc).

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATABASE_URL = process.env.DATABASE_URL;
if (!DATABASE_URL) {
  console.log("Sem DATABASE_URL: pulando o teste do Postgres (npm test cobre o arquivo local).");
  process.exit(0);
}

const PORT = 10124;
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

function startServer(dataDir, databaseUrl = DATABASE_URL) {
  const proc = spawn("node", ["server/server.mjs"], {
    cwd: root,
    env: { ...process.env, PORT: String(PORT), DATA_DIR: dataDir, DATABASE_URL: databaseUrl },
    stdio: ["ignore", "pipe", "pipe"],
  });
  proc.stderr.on("data", (d) => process.stderr.write(`[servidor] ${d}`));
  return proc;
}

async function waitHealth(timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return await res.json();
    } catch {
      /* ainda subindo */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("servidor não subiu");
}

async function call(path, body, cookie) {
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

const action = (name, args, cookie) =>
  call("/actions", { action: name, args }, cookie).then((r) => {
    if (r.status !== 200) throw new Error(`${name}: ${JSON.stringify(r.body)}`);
    return r.body.data;
  });

// Banco limpo + arquivo antigo pra importar.
const pool = new pg.Pool({ connectionString: DATABASE_URL });
await pool.query(
  `DROP TABLE IF EXISTS "progress", "records", "accounts", "sessions" CASCADE`,
);
const dataDir = mkdtempSync(join(tmpdir(), "ameba-pg-teste-"));
const legacyCode = "AMEBA-ABCD-EFGH";
writeFileSync(
  join(dataDir, "db.json"),
  JSON.stringify({
    progress: {
      rows: [
        {
          id: 41,
          playerKey: `code:${legacyCode}`,
          cleared: 2,
          victories: 2,
          bossesTotal: 9,
          runs: 30,
          coins: 1234,
          essence: 55,
          talents: "{}",
          ownedAccessories: '["florzinha"]',
          equippedAccessory: "florzinha",
          code: legacyCode,
          displayName: "Legado",
          muted: 0,
          preferredDifficulty: 1,
          preferredSkin: 0,
          lastPicks: "[]",
          updatedAt: { __date: Date.now() },
        },
      ],
      nextId: 42,
    },
    records: { rows: [], nextId: 1 },
  }),
);

let server = startServer(dataDir);
try {
  console.log("== Postgres: subida, migração e importação do JSON antigo ==");
  let health = await waitHealth();
  for (let i = 0; i < 40 && !health.dbReady; i++) {
    await new Promise((r) => setTimeout(r, 500));
    health = await (await fetch(`${BASE}/health`)).json();
  }
  check("health mostra banco postgres pronto", health.storage === "postgres" && health.dbReady === true, JSON.stringify(health));

  const tables = await pool.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
  );
  const names = tables.rows.map((r) => r.table_name);
  check(
    "tabelas criadas sozinhas",
    ["accounts", "progress", "records", "sessions"].every((t) => names.includes(t)),
    names.join(","),
  );

  const legacy = await action("getProgress", { clientId: `acct:${legacyCode}` });
  check(
    "progresso do arquivo antigo importado pro Postgres",
    legacy.coins === 1234 && legacy.cleared === 2 && legacy.owned.includes("florzinha"),
  );

  console.log("== Postgres: conta, progresso e sessão ==");
  const username = `PgTeste${Math.floor(Math.random() * 100000)}`;
  const registered = await call("/auth/register", {
    username,
    password: "senha-do-pg-123",
    linkCode: legacyCode,
  });
  check(
    "criar conta vinculando o código antigo",
    registered.status === 200 && registered.body.coins === 1234 && registered.body.cleared === 2,
    JSON.stringify(registered.body),
  );
  const cookie = registered.setCookie.split(";")[0];
  await action("addCoins", { clientId: "aparelho-novo-1", amount: 66 }, cookie);
  const prog = await action("getProgress", { clientId: "aparelho-novo-2" }, cookie);
  check("progresso da conta no Postgres", prog.coins === 1300 && prog.accountUsername === username);

  const accountRow = await pool.query(
    `SELECT username, password_hash, linked_code FROM accounts WHERE username = $1`,
    [username],
  );
  check(
    "senha guardada só como hash scrypt",
    accountRow.rows[0]?.password_hash.startsWith("scrypt$") &&
      !accountRow.rows[0].password_hash.includes("senha-do-pg-123"),
  );
  const sessionRows = await pool.query(`SELECT token_hash FROM sessions`);
  check(
    "sessão guardada só como hash do token",
    sessionRows.rows.length >= 1 &&
      sessionRows.rows.every((r) => /^[0-9a-f]{64}$/.test(r.token_hash)),
  );

  console.log("== Postgres: reinício do servidor não perde nada ==");
  server.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 800));
  // Sem o arquivo antigo: tudo tem que vir do Postgres.
  const emptyDir = mkdtempSync(join(tmpdir(), "ameba-pg-vazio-"));
  server = startServer(emptyDir);
  health = await waitHealth();
  for (let i = 0; i < 40 && !health.dbReady; i++) {
    await new Promise((r) => setTimeout(r, 500));
    health = await (await fetch(`${BASE}/health`)).json();
  }
  const relogin = await call("/auth/login", { username, password: "senha-do-pg-123" });
  check(
    "entrar de novo depois do reinício, progresso intacto",
    relogin.status === 200 && relogin.body.coins === 1300 && relogin.body.cleared === 2,
    JSON.stringify(relogin.body),
  );
  rmSync(emptyDir, { recursive: true, force: true });

  console.log("== Postgres fora do ar: jogo segue, banco avisa ==");
  server.kill("SIGTERM");
  await new Promise((r) => setTimeout(r, 800));
  server = startServer(dataDir, "postgres://ninguem:ninguem@127.0.0.1:59999/inexistente");
  health = await waitHealth();
  check(
    "health ok mesmo com o banco fora",
    health.ok === true && health.storage === "postgres" && health.dbReady === false,
    JSON.stringify(health),
  );
  const page = await fetch(`${BASE}/`);
  check("jogo continua servido sem banco", page.ok && (await page.text()).includes("Jogo da Ameba"));
} finally {
  server.kill("SIGTERM");
  rmSync(dataDir, { recursive: true, force: true });
  await pool.end();
}

console.log(`\n${passed} passaram, ${failed} falharam`);
process.exit(failed === 0 ? 0 : 1);
