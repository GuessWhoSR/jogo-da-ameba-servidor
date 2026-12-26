// Ponto de entrada do servidor standalone: expõe as ações do jogo
// (actions.ts) rodando sobre Postgres externo (Neon, via
// DATABASE_URL) ou o arquivo JSON local de fallback (db.ts), as
// contas com usuário/senha (auth.ts) e o servidor autoritativo do
// coop (match.ts), que simula as partidas aqui no servidor usando o
// mesmo motor do cliente (client/src/game.ts). O build (build.mjs)
// junta tudo em dist/actions.mjs, trocando "@hatch/space-sdk" e
// "drizzle-orm" pelos substitutos locais e deixando o driver `pg`
// externo (resolvido pelo node_modules do servidor).

import { Actions } from "./actions";
import {
  AuthError,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  linkCodeToAccount,
  loginAccount,
  logoutSession,
  registerAccount,
  resolveSession,
  type AuthUser,
} from "./auth";
import { createDb, DbUnavailableError, JsonDb, type GameDb } from "./db";
import { createMatchServer } from "./match";
import {
  isOffensiveName,
  OFFENSIVE_NAME_MESSAGE,
} from "../../client/src/nameFilter";

export {
  Actions,
  AuthError,
  createDb,
  createMatchServer,
  DbUnavailableError,
  isOffensiveName,
  JsonDb,
  linkCodeToAccount,
  loginAccount,
  logoutSession,
  OFFENSIVE_NAME_MESSAGE,
  registerAccount,
  resolveSession,
  SESSION_COOKIE,
  SESSION_TTL_MS,
};
export type { AuthUser, GameDb };

export function createCtx(db: GameDb, user?: AuthUser | null) {
  return {
    db: () => db,
    viewer: null,
    invalidateQueries: () => {},
    accountKey: user?.playerKey ?? null,
    accountUsername: user?.username ?? null,
  };
}
