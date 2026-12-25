// Cliente das ações do servidor standalone (mesma origem).
//
// POST /actions { action, args } -> { data } | { error }
// Os tipos vêm de server/src/actions.ts (import só de tipo: nada do
// servidor entra no bundle do navegador).
//
// Cópia do progresso no navegador: toda vez que o progresso é lido, o
// código de sincronização (AMEBA2-…, que carrega o progresso inteiro)
// fica guardado aqui. Se o servidor reiniciar e perder o arquivo de
// dados (no plano free do Render o disco é efêmero), a próxima leitura
// percebe a conta zerada e restaura o progresso a partir dessa cópia,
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

async function callAction(action: string, args: unknown): Promise<unknown> {
  const res = await fetch("/actions", {
    method: "POST",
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
  const data = (await callAction("getProgress", args)) as {
    code: string;
    saveCode: string;
    coins: number;
    cleared: number;
    runs: number;
    essence: number;
  };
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
