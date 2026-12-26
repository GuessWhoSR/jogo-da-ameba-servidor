// Ponto de entrada do servidor standalone: expõe as mesmas ações do
// jogo (actions.ts, copiado do Space sem alterações) rodando sobre o
// banco em JSON, e o servidor autoritativo do coop (match.ts), que
// simula as partidas aqui no servidor usando o mesmo motor do cliente
// (client/src/game.ts). O build (build.mjs) junta tudo em
// dist/actions.mjs, trocando "@hatch/space-sdk" e "drizzle-orm" pelos
// substitutos locais.

import { Actions } from "./actions";
import { JsonDb } from "./db";
import { createMatchServer } from "./match";
import {
  isOffensiveName,
  OFFENSIVE_NAME_MESSAGE,
} from "../../client/src/nameFilter";

export { Actions, JsonDb, createMatchServer, isOffensiveName, OFFENSIVE_NAME_MESSAGE };

export function createCtx(db: JsonDb) {
  return {
    db: () => db,
    viewer: null,
    invalidateQueries: () => {},
  };
}
