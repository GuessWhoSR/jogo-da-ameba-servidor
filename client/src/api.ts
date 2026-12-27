// Cliente das ações do servidor standalone (mesma origem).
//
// POST /actions { action, args } -> { data } | { error }
// Os tipos vêm de server/src/actions.ts (import só de tipo: nada do
// servidor entra no bundle do navegador).
//
// Conta com usuário/senha: /auth/* com sessão em cookie httpOnly (o
// JavaScript nunca vê o token). Logado, o progresso vem da conta no
// banco externo (Neon) em qualquer aparelho — a cópia local abaixo
// nem entra em cena, pra não misturar progresso de outra pessoa que
// usou este navegador, nem ressuscitar a conta depois do logout.
//
// Cópia do progresso no navegador (só sem login): toda vez que o
// progresso é lido, o código de sincronização (AMEBA2-…, que carrega
// o progresso inteiro) fica guardado aqui. Se o servidor estiver sem
// o banco externo e reiniciar perdendo o arquivo de dados, a próxima
// leitura percebe a conta zerada e restaura a partir dessa cópia,
// automaticamente, uma vez por sessão.

import type { Actions } from "../../server/src/actions";

type ActionFn<T> = T extends {
  handler: (ctx: never, args: infer A) => Promise<infer R>;
}
  ? (args: A) => Promise<R>
  : never;

export type Api = { [K in keyof Actions]: ActionFn<Actions[K]> };

const PROGRESS_COPY_KEY = "ameba-progresso-copia";

interface ProgressCopy {
  code: string;
  saveCode: string;
  coins: number;
  cleared: number;
  runs: number;
}

function readProgressCopy(): ProgressCopy | null {
  try {
    const raw = window.localStorage.getItem(PROGRESS_COPY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProgressCopy;
    return typeof parsed?.saveCode === "string" && parsed.saveCode
      ? parsed
      : null;
  } catch {
    return null;
  }
}

function writeProgressCopy(copy: ProgressCopy) {
  try {
    window.localStorage.setItem(PROGRESS_COPY_KEY, JSON.stringify(copy));
  } catch {
    /* navegador sem armazenamento: segue sem cópia local */
  }
}

export interface AuthUserInfo {
  username: string;
  linkedCode: string | null;
}

export interface AuthState {
  user: AuthUserInfo | null;
  // "postgres" = banco externo (Neon) ligado; "arquivo" = fallback
  // local do servidor (desenvolvimento ou DATABASE_URL ainda não
  // configurada no Render).
  storage: string;
  dbReady: boolean;
}

export interface AuthResult extends AuthState {
  coins: number;
  cleared: number;
}

let authState: AuthState | null = null;
let authStatePromise: Promise<AuthState> | null = null;

async function callAuth(path: string, body?: unknown): Promise<unknown> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    credentials: "same-origin",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let parsed: { error?: string } | null = null;
  try {
    parsed = (await res.json()) as { error?: string };
  } catch {
    parsed = null;
  }
  if (!res.ok || parsed?.error) {
    throw new Error(
      parsed?.error ??
        "Não consegui falar com o servidor do jogo. Confere a internet e tenta de novo.",
    );
  }
  return parsed;
}

export function getAuthState(force = false): Promise<AuthState> {
  if (force) {
    authState = null;
    authStatePromise = null;
  }
  if (authState) return Promise.resolve(authState);
  // Logo depois de um deploy (ou com o banco na nuvem acordando), a
  // primeira leitura da sessão pode falhar por alguns segundos. Sem
  // tentar de novo, o jogo caía pra convidado com 0 moedas mesmo com
  // o cookie de sessão válido no aparelho — foi o que o Julio viu ao
  // recarregar depois do deploy. Tenta de novo com espera crescente
  // antes de concluir que não há login; falha nunca fica guardada.
  authStatePromise ??= (async (): Promise<AuthState> => {
    const waits = [0, 800, 1600, 3200, 6000];
    for (let i = 0; i < waits.length; i++) {
      if (waits[i]) await new Promise((r) => setTimeout(r, waits[i]));
      try {
        const data = (await callAuth("/auth/me")) as AuthState;
        authState = data;
        return data;
      } catch {
        if (i === waits.length - 1) {
          authStatePromise = null;
          return { user: null, storage: "arquivo", dbReady: false };
        }
      }
    }
    return { user: null, storage: "arquivo", dbReady: false };
  })();
  return authStatePromise;
}

function rememberAuth(data: AuthState): AuthState {
  authState = data;
  authStatePromise = Promise.resolve(data);
  return data;
}

export async function registerAccount(input: {
  username: string;
  password: string;
  currentClientId: string;
  linkCode?: string;
}): Promise<AuthResult> {
  const data = (await callAuth("/auth/register", input)) as AuthResult;
  rememberAuth(data);
  return data;
}

export async function loginAccount(input: {
  username: string;
  password: string;
}): Promise<AuthResult> {
  const data = (await callAuth("/auth/login", input)) as AuthResult;
  rememberAuth(data);
  return data;
}

export async function logoutAccount(): Promise<AuthState> {
  const data = (await callAuth("/auth/logout", {})) as AuthState;
  rememberAuth({ ...data, user: null });
  // A cópia local não pode ressuscitar o progresso da conta na
  // sessão de convidado seguinte neste navegador.
  clearProgressCopy();
  return authState as AuthState;
}

export async function linkAccountCode(code: string): Promise<AuthResult> {
  const data = (await callAuth("/auth/link-code", { code })) as AuthResult;
  rememberAuth(data);
  return data;
}

export function clearProgressCopy() {
  try {
    window.localStorage.removeItem(PROGRESS_COPY_KEY);
  } catch {
    /* sem armazenamento: nada a limpar */
  }
}

async function callAction(action: string, args: unknown): Promise<unknown> {
  const res = await fetch("/actions", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args: args ?? {} }),
  });
  let body: { data?: unknown; error?: string } | null = null;
  try {
    body = (await res.json()) as { data?: unknown; error?: string };
  } catch {
    body = null;
  }
  if (!res.ok || body?.error) {
    throw new Error(
      body?.error ??
        "Não consegui falar com o servidor do jogo. Confere a internet e tenta de novo.",
    );
  }
  return body?.data;
}

let restoreAttempted = false;

async function getProgressWithLocalCopy(
  args: { clientId: string },
): Promise<unknown> {
  // Logado com usuário/senha, o banco externo é a verdade: nada de
  // cópia local restaurando/misturando progresso neste navegador.
  const auth = await getAuthState();
  const data = (await callAction("getProgress", args)) as {
    code: string;
    saveCode: string;
    coins: number;
    cleared: number;
    runs: number;
    essence: number;
    accountUsername: string | null;
  };
  if (auth.user || data.accountUsername) return data;
  const copy = readProgressCopy();
  const serverLooksReset =
    data.coins === 0 && data.cleared === 0 && data.runs === 0 && data.essence === 0;
  const copyHasProgress =
    copy !== null && (copy.coins > 0 || copy.cleared > 0 || copy.runs > 0);
  if (!restoreAttempted && serverLooksReset && copyHasProgress && copy) {
    restoreAttempted = true;
    try {
      const restored = (await callAction("claimProgress", {
        clientId: args.clientId,
        code: copy.saveCode,
      })) as { ok: boolean; accountCode: string | null };
      if (restored.ok) {
        if (restored.accountCode) {
          try {
            window.localStorage.setItem("ameba-conta", restored.accountCode);
          } catch {
            /* sem armazenamento */
          }
        }
        const fresh = (await callAction("getProgress", {
          clientId: restored.accountCode
            ? `acct:${restored.accountCode}`
            : args.clientId,
        })) as typeof data;
        writeProgressCopy({
          code: fresh.code,
          saveCode: fresh.saveCode,
          coins: fresh.coins,
          cleared: fresh.cleared,
          runs: fresh.runs,
        });
        return fresh;
      }
    } catch {
      /* restauração falhou: segue com o que o servidor tem */
    }
  }
  // Só sobrescreve a cópia local se ela não for "maior" que o servidor
  // (evita apagar a cópia boa numa leitura feita logo após um reset).
  if (
    !copy ||
    data.coins >= copy.coins ||
    data.cleared >= copy.cleared ||
    data.runs >= copy.runs
  ) {
    writeProgressCopy({
      code: data.code,
      saveCode: data.saveCode,
      coins: data.coins,
      cleared: data.cleared,
      runs: data.runs,
    });
  }
  return data;
}

export const api = new Proxy({} as Api, {
  get(_target, name: string) {
    if (name === "getProgress") {
      return (args: { clientId: string }) => getProgressWithLocalCopy(args);
    }
    return (args: unknown) => callAction(name, args);
  },
});
