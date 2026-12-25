// Ponto de entrada do servidor standalone: expõe as mesmas ações do
// jogo (actions.ts, copiado do Space sem alterações) rodando sobre o
// banco em JSON. O build (build.mjs) junta tudo em dist/actions.mjs,
// trocando "@hatch/space-sdk" e "drizzle-orm" pelos substitutos locais.

import { Actions } from "./actions";
import { JsonDb } from "./db";

export { Actions, JsonDb };

export function createCtx(db: JsonDb) {
  return {
    db: () => db,
    viewer: null,
    invalidateQueries: () => {},
  };
}
