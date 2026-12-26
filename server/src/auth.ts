// Contas com usuário + senha (versão standalone / Render).
//
// Como funciona:
// - Criar conta: nome de usuário único + senha. A senha NUNCA é
//   guardada — só o hash scrypt com sal aleatório (node:crypto).
// - Entrar: confere o hash e cria uma sessão de 30 dias. O navegador
//   guarda o token num cookie httpOnly (server/server.mjs); no banco
//   fica só o SHA-256 do token, então vazar o banco não vaza sessão.
// - Logado, o progresso mora na linha de `progress` da conta
//   (player_key "account:<uuid>") e carrega sozinho em qualquer
//   aparelho — sem código de sincronização.
// - Quem já jogava pelo código fixo AMEBA-XXXX-XXXX vincula esse
//   progresso à conta uma vez (na criação ou depois, logado): junta
//   o melhor dos dois lados e não apaga nada. Quem não quiser conta
//   continua como convidado/código, sem travar nada.
// - Sem e-mail nesta etapa (usuário + senha basta): por isso não há
//   recuperação de senha — a interface avisa pra guardar bem a senha.
//
// As contas e sessões moram no mesmo banco do progresso: Postgres
// externo (Neon) via DATABASE_URL em produção, arquivo JSON local no
// desenvolvimento (ver db.ts). Nenhuma credencial mora no código.

import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { eq } from "drizzle-orm";
import { isOffensiveName, OFFENSIVE_NAME_MESSAGE } from "../../client/src/nameFilter";
import {
  ensureAccountCode,
  findProgressByCode,
  mergeProgressInto,
  normalizeAccessCode,
  progressSummary,
  resolveClientPlayerKey,
} from "./actions";
import type { GameDb } from "./db";
import * as schema from "./schema";
import type { Ctx } from "./shims/space-sdk";

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias
export const SESSION_COOKIE = "ameba_sessao";

export interface AuthUser {
  id: number;
  username: string;
  playerKey: string;
  linkedCode: string | null;
}

export class AuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function ctxFor(db: GameDb, user?: AuthUser | null): Ctx {
  return {
    db: () => db,
    viewer: null,
    invalidateQueries: () => {},
    accountKey: user?.playerKey ?? null,
    accountUsername: user?.username ?? null,
  };
}

// ---------- validação ----------
const USERNAME_RE = /^[\p{L}\p{N}._-]+$/u;
const RESERVED_USERNAMES = new Set([
  "admin", "administrador", "suporte", "sistema", "moderador",
  "ameba", "jogo-da-ameba", "jogodaameba", "render", "neon", "oficial",
]);

export function validateUsername(raw: unknown): {
  username: string;
  usernameLower: string;
} {
  const username = typeof raw === "string" ? raw.trim() : "";
  if (username.length < 3 || username.length > 24) {
    throw new AuthError(400, "O nome de usuário precisa ter de 3 a 24 caracteres.");
  }
  if (!USERNAME_RE.test(username)) {
    throw new AuthError(
      400,
      "O nome de usuário só pode ter letras, números, ponto, hífen e underline — sem espaços.",
    );
  }
  if (isOffensiveName(username)) {
    throw new AuthError(400, OFFENSIVE_NAME_MESSAGE);
  }
  const usernameLower = username.normalize("NFKC").toLowerCase();
  if (RESERVED_USERNAMES.has(usernameLower)) {
    throw new AuthError(400, "Esse nome de usuário é reservado. Escolhe outro aí.");
  }
  return { username, usernameLower };
}

export function validatePassword(raw: unknown): string {
  const password = typeof raw === "string" ? raw : "";
  if (password.length < 6) {
    throw new AuthError(400, "A senha precisa ter pelo menos 6 caracteres.");
  }
  if (password.length > 128) {
    throw new AuthError(400, "A senha ficou longa demais (máximo 128 caracteres).");
  }
  return password;
}

// ---------- senha (scrypt) ----------
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function scryptAsync(
  password: string,
  salt: Buffer,
  keylen: number,
  params: { N: number; r: number; p: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keylen, params, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const derived = await scryptAsync(password, salt, SCRYPT.keylen, SCRYPT);
  return [
    "scrypt",
    SCRYPT.N,
    SCRYPT.r,
    SCRYPT.p,
    salt.toString("base64"),
    derived.toString("base64"),
  ].join("$");
}

export async function verifyPassword(
  password: string,
  stored: string,
): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  if (![N, r, p].every((n) => Number.isInteger(n) && n > 0)) return false;
  const salt = Buffer.from(parts[4] ?? "", "base64");
  const expected = Buffer.from(parts[5] ?? "", "base64");
  if (salt.length === 0 || expected.length === 0) return false;
  const derived = await scryptAsync(password, salt, expected.length, { N, r, p });
  return derived.length === expected.length && timingSafeEqual(derived, expected);
}

// Hash descartável pra gastar o mesmo tempo quando o usuário não
// existe: a resposta não entrega se o nome está cadastrado ou não.
let dummyHash: Promise<string> | null = null;
function getDummyHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(18).toString("base64"));
  return dummyHash;
}

// ---------- sessões ----------
function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

async function createSession(db: GameDb, accountId: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.insert(schema.sessions).values({
    tokenHash: tokenHash(token),
    accountId,
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
  });
  return token;
}

export async function resolveSession(
  db: GameDb,
  token: string | null | undefined,
): Promise<AuthUser | null> {
  if (!token || token.length < 20 || token.length > 200) return null;
  const rows = await db
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.tokenHash, tokenHash(token)))
    .limit(1);
  const session = rows[0];
  if (!session) return null;
  const expiresAt =
    session.expiresAt instanceof Date
      ? session.expiresAt.getTime()
      : Number(session.expiresAt);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    await db
      .delete(schema.sessions)
      .where(eq(schema.sessions.id, session.id as number))
      .catch(() => {});
    return null;
  }
  const accounts = await db
    .select()
    .from(schema.accounts)
    .where(eq(schema.accounts.id, session.accountId as number))
    .limit(1);
  const account = accounts[0];
  if (!account) return null;
  return toAuthUser(account);
}

export async function logoutSession(
  db: GameDb,
  token: string | null | undefined,
): Promise<void> {
  if (!token) return;
  await db
    .delete(schema.sessions)
    .where(eq(schema.sessions.tokenHash, tokenHash(token)));
}

function toAuthUser(row: Record<string, unknown>): AuthUser {
  return {
    id: Number(row.id),
    username: String(row.username),
    playerKey: String(row.playerKey),
    linkedCode: typeof row.linkedCode === "string" ? row.linkedCode : null,
  };
}

// ---------- progresso: juntar e atribuir à conta ----------
async function absorbProgress(
  db: GameDb,
  user: AuthUser,
  fromKey: string,
): Promise<void> {
  if (!fromKey || fromKey === user.playerKey) return;
  const ctx = ctxFor(db, user);
  await mergeProgressInto(ctx, fromKey, user.playerKey);
  // Recordes antigos passam a ser da conta (ranking reconhece você
  // logado); nada é apagado, só muda o dono.
  await db
    .update(schema.records)
    .set({ playerKey: user.playerKey })
    .where(eq(schema.records.playerKey, fromKey));
}

async function ensureDisplayName(db: GameDb, user: AuthUser): Promise<void> {
  const ctx = ctxFor(db, user);
  await ensureAccountCode(ctx, user.playerKey);
  const rows = await db
    .select()
    .from(schema.progress)
    .where(eq(schema.progress.playerKey, user.playerKey))
    .limit(1);
  const row = rows[0];
  if (row && !row.displayName) {
    await db
      .update(schema.progress)
      .set({ displayName: user.username, updatedAt: new Date() })
      .where(eq(schema.progress.id, row.id as number));
  }
}

async function checkLinkableCode(
  db: GameDb,
  rawCode: string,
  forAccountId?: number,
): Promise<{ code: string; sourceKey: string }> {
  const code = normalizeAccessCode(rawCode);
  if (!code) {
    throw new AuthError(
      400,
      "Esse código não parece certo. Ele é curtinho, tipo AMEBA-XXXX-XXXX.",
    );
  }
  const ctx = ctxFor(db);
  const source = await findProgressByCode(ctx, code);
  if (!source) {
    throw new AuthError(
      400,
      "Esse código ainda não tem progresso aqui. Confere as letras ou cria a conta sem ele e vincula depois.",
    );
  }
  const holders = await db
    .select()
    .from(schema.accounts)
    .where(eq(schema.accounts.linkedCode, code))
    .limit(1);
  const holder = holders[0];
  if (holder && Number(holder.id) !== forAccountId) {
    throw new AuthError(
      409,
      "Esse código já foi vinculado a outra conta. Se ele é seu, entra naquela conta.",
    );
  }
  return { code, sourceKey: source.playerKey };
}

function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string })?.code === "23505";
}

// ---------- criar conta / entrar / vincular ----------
export interface AuthResult {
  user: AuthUser;
  token: string;
  coins: number;
  cleared: number;
}

export async function registerAccount(
  db: GameDb,
  input: {
    username?: unknown;
    password?: unknown;
    currentClientId?: unknown;
    linkCode?: unknown;
  },
): Promise<AuthResult> {
  const { username, usernameLower } = validateUsername(input.username);
  const password = validatePassword(input.password);

  const existing = await db
    .select()
    .from(schema.accounts)
    .where(eq(schema.accounts.usernameLower, usernameLower))
    .limit(1);
  if (existing[0]) {
    throw new AuthError(
      409,
      "Esse nome de usuário já está em uso. Se a conta é sua, entra com sua senha; senão, escolhe outro nome.",
    );
  }

  // Valida o vínculo ANTES de criar, pra não nascer conta pela metade.
  const linkRaw =
    typeof input.linkCode === "string" && input.linkCode.trim()
      ? input.linkCode.trim()
      : null;
  const link = linkRaw ? await checkLinkableCode(db, linkRaw) : null;

  // Identidade atual do aparelho (convidado ou código fixo): o
  // progresso dela entra na conta nova, sem perder nada.
  const currentClientId =
    typeof input.currentClientId === "string" &&
    input.currentClientId.length >= 4 &&
    input.currentClientId.length <= 64
      ? input.currentClientId
      : null;
  const currentKey = currentClientId
    ? await resolveClientPlayerKey(ctxFor(db), currentClientId)
    : null;
  const currentCode = currentClientId?.startsWith("acct:")
    ? normalizeAccessCode(currentClientId.slice(5))
    : null;

  // Código da sessão atual só é marcado como vinculado se ainda
  // estiver livre (senão o progresso entra, mas o vínculo continua
  // sendo da conta que vinculou primeiro).
  let implicitLinkedCode: string | null = null;
  if (!link && currentCode) {
    const holders = await db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.linkedCode, currentCode))
      .limit(1);
    if (!holders[0]) implicitLinkedCode = currentCode;
  }

  const playerKey = `account:${randomUUID()}`;
  let inserted: Record<string, unknown>;
  try {
    inserted = await db.insert(schema.accounts).values({
      username,
      usernameLower,
      passwordHash: await hashPassword(password),
      playerKey,
      linkedCode: link?.code ?? implicitLinkedCode,
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new AuthError(
        409,
        "Esse nome de usuário (ou código vinculado) já está em uso. Tenta entrar ou escolhe outro nome.",
      );
    }
    throw err;
  }
  const user = toAuthUser(inserted);

  if (currentKey) await absorbProgress(db, user, currentKey);
  if (link && link.sourceKey !== currentKey) {
    await absorbProgress(db, user, link.sourceKey);
  }
  await ensureDisplayName(db, user);
  const token = await createSession(db, user.id);
  const summary = await progressSummary(ctxFor(db, user), user.playerKey);
  return { user, token, coins: summary.coins, cleared: summary.cleared };
}

export async function loginAccount(
  db: GameDb,
  input: { username?: unknown; password?: unknown },
): Promise<AuthResult> {
  const usernameRaw = typeof input.username === "string" ? input.username.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  const usernameLower = usernameRaw.normalize("NFKC").toLowerCase();
  const rows = usernameLower
    ? await db
        .select()
        .from(schema.accounts)
        .where(eq(schema.accounts.usernameLower, usernameLower))
        .limit(1)
    : [];
  const account = rows[0];
  const ok = await verifyPassword(
    password,
    account ? String(account.passwordHash) : await getDummyHash(),
  );
  if (!account || !ok) {
    // Mesma mensagem pra usuário inexistente e senha errada.
    throw new AuthError(401, "Usuário ou senha incorretos. Confere e tenta de novo.");
  }
  const user = toAuthUser(account);
  // Limpa sessões vencidas dessa conta (faxina barata no login).
  const sessions = await db
    .select()
    .from(schema.sessions)
    .where(eq(schema.sessions.accountId, user.id))
    .limit(50);
  for (const session of sessions) {
    const expiresAt =
      session.expiresAt instanceof Date
        ? session.expiresAt.getTime()
        : Number(session.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      await db
        .delete(schema.sessions)
        .where(eq(schema.sessions.id, session.id as number))
        .catch(() => {});
    }
  }
  const token = await createSession(db, user.id);
  const summary = await progressSummary(ctxFor(db, user), user.playerKey);
  return { user, token, coins: summary.coins, cleared: summary.cleared };
}

export async function linkCodeToAccount(
  db: GameDb,
  user: AuthUser,
  rawCode: unknown,
): Promise<{ user: AuthUser; coins: number; cleared: number }> {
  const raw = typeof rawCode === "string" ? rawCode.trim() : "";
  if (!raw) {
    throw new AuthError(400, "Cola seu código fixo (AMEBA-XXXX-XXXX) pra vincular.");
  }
  const { code, sourceKey } = await checkLinkableCode(db, raw, user.id);
  if (user.linkedCode && user.linkedCode !== code) {
    throw new AuthError(
      409,
      "Sua conta já tem um código vinculado. O progresso dele já foi juntado aqui.",
    );
  }
  await absorbProgress(db, user, sourceKey);
  if (!user.linkedCode) {
    try {
      await db
        .update(schema.accounts)
        .set({ linkedCode: code, updatedAt: new Date() })
        .where(eq(schema.accounts.id, user.id));
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new AuthError(409, "Esse código já foi vinculado a outra conta.");
      }
      throw err;
    }
    user = { ...user, linkedCode: code };
  }
  const summary = await progressSummary(ctxFor(db, user), user.playerKey);
  return { user, coins: summary.coins, cleared: summary.cleared };
}
