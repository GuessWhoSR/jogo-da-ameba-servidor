// Teste de integração do modo Postgres (Neon em produção).
//
// Uso: DATABASE_URL=postgres://usuario:senha@host/banco npm run test:postgres
// Sem DATABASE_URL ele só avisa e sai (o `npm test` cobre o fallback
// em arquivo). Use um banco DESCARTÁVEL: o teste apaga e recria as
// tabelas DELE (nunca rode contra o Neon de produção), cria
// conta/progresso e confere as tabelas por dentro (hash, sessão etc).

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

async function waitDbReady(timeoutMs = 30000) {
  let health = await waitHealth(timeoutMs);
  const start = Date.now();
  while (!health.dbReady && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 500));
    health = await (await fetch(`${BASE}/health`)).json();
  }
  return health;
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

const pool = new pg.Pool({ connectionString: DATABASE_URL });

// Regressão da mega atualização: banco ANTIGO já populado (esquema da
// versão do login, sem as colunas novas) recebendo o servidor novo.
// A migração tem que adicionar as colunas NOT NULL novas com DEFAULT,
// preservar conta/progresso/recorde e deixar dbReady:true — sem
// default, o Postgres recusa ("contains null values") e o banco
// nunca fica pronto. Só tabelas do banco descartável do teste.
console.log("== Postgres: migração sobre banco antigo populado ==");
await pool.query(
  `DROP TABLE IF EXISTS "progress", "records", "accounts", "sessions" CASCADE`,
);
await pool.query(`CREATE TABLE "progress" (
  "id" SERIAL PRIMARY KEY, "player_key" TEXT NOT NULL UNIQUE,
  "cleared" INTEGER NOT NULL, "victories" INTEGER NOT NULL,
  "bosses_total" INTEGER NOT NULL, "runs" INTEGER NOT NULL,
  "coins" INTEGER NOT NULL, "essence" INTEGER NOT NULL,
  "talents" TEXT NOT NULL, "owned_accessories" TEXT NOT NULL,
  "equipped_accessory" TEXT, "code" TEXT UNIQUE,
  "display_name" TEXT, "muted" INTEGER NOT NULL,
  "preferred_difficulty" INTEGER NOT NULL, "preferred_skin" INTEGER NOT NULL,
  "last_picks" TEXT NOT NULL, "updated_at" BIGINT NOT NULL)`);
await pool.query(`CREATE TABLE "records" (
  "id" SERIAL PRIMARY KEY, "player_key" TEXT NOT NULL, "name" TEXT NOT NULL,
  "mode" TEXT NOT NULL, "seconds" INTEGER NOT NULL, "kills" INTEGER NOT NULL,
  "level" INTEGER NOT NULL, "bosses" INTEGER NOT NULL,
  "difficulty" INTEGER NOT NULL, "victory" INTEGER NOT NULL,
  "wave" INTEGER NOT NULL, "created_at" BIGINT NOT NULL)`);
await pool.query(`CREATE TABLE "accounts" (
  "id" SERIAL PRIMARY KEY, "username" TEXT NOT NULL,
  "username_lower" TEXT NOT NULL UNIQUE, "password_hash" TEXT NOT NULL,
  "player_key" TEXT NOT NULL UNIQUE, "linked_code" TEXT UNIQUE,
  "created_at" BIGINT NOT NULL, "updated_at" BIGINT NOT NULL)`);
await pool.query(`CREATE TABLE "sessions" (
  "id" SERIAL PRIMARY KEY, "token_hash" TEXT NOT NULL UNIQUE,
  "account_id" INTEGER NOT NULL, "expires_at" BIGINT NOT NULL,
  "created_at" BIGINT NOT NULL)`);
{
  const now = Date.now();
  await pool.query(
    `INSERT INTO progress (player_key, cleared, victories, bosses_total, runs, coins, essence, talents, owned_accessories, equipped_accessory, code, display_name, muted, preferred_difficulty, preferred_skin, last_picks, updated_at)
     VALUES ('account:uuid-antigo', 3, 3, 12, 40, 7777, 90, '{}', '["florzinha"]', 'florzinha', NULL, 'Antigo', 0, 1, 0, '[]', $1),
            ('code:AMEBA-ABCD-EFGH', 2, 2, 9, 30, 1234, 55, '{}', '[]', NULL, 'AMEBA-ABCD-EFGH', 'Legado', 0, 0, 0, '[]', $1)`,
    [now],
  );
  await pool.query(
    `INSERT INTO accounts (username, username_lower, password_hash, player_key, linked_code, created_at, updated_at)
     VALUES ('Antigo', 'antigo', 'scrypt$placeholder', 'account:uuid-antigo', NULL, $1, $1)`,
    [now],
  );
  await pool.query(
    `INSERT INTO records (player_key, name, mode, seconds, kills, level, bosses, difficulty, victory, wave, created_at)
     VALUES ('account:uuid-antigo', 'Antigo', 'solo', 600, 500, 20, 3, 1, 1, 20, $1)`,
    [now],
  );
}
{
  const oldDir = mkdtempSync(join(tmpdir(), "ameba-pg-antigo-"));
  const oldServer = startServer(oldDir);
  try {
    const health = await waitDbReady();
    check(
      "banco antigo populado fica pronto (dbReady)",
      health.storage === "postgres" && health.dbReady === true,
      JSON.stringify(health),
    );
    const kept = await pool.query(
      `SELECT player_key, coins, cleared, fx_opacity, damage_numbers, damage_size, discovered, missions_done
       FROM progress ORDER BY id`,
    );
    check(
      "progressos antigos preservados, colunas novas com default",
      kept.rows.length === 2 &&
        kept.rows[0].coins === 7777 && kept.rows[0].cleared === 3 &&
        kept.rows[1].coins === 1234 &&
        kept.rows.every(
          (r) => r.fx_opacity === 85 && r.damage_numbers === 1 &&
            r.damage_size === 100 && r.discovered === "[]" && r.missions_done === 0,
        ),
      JSON.stringify(kept.rows),
    );
    const keptAccount = await pool.query(`SELECT username FROM accounts`);
    const keptRecord = await pool.query(
      `SELECT name, kills, daily FROM records`,
    );
    check(
      "conta e recorde antigos preservados, records.daily criada",
      keptAccount.rows.length === 1 && keptAccount.rows[0].username === "Antigo" &&
        keptRecord.rows.length === 1 && keptRecord.rows[0].kills === 500 &&
        keptRecord.rows[0].daily === null,
      JSON.stringify({ keptAccount: keptAccount.rows, keptRecord: keptRecord.rows }),
    );
  } finally {
    oldServer.kill("SIGTERM");
    await new Promise((r) => setTimeout(r, 800));
    rmSync(oldDir, { recursive: true, force: true });
  }
}

// Banco limpo + arquivo antigo pra importar.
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
