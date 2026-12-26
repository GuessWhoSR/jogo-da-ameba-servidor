// Substituto mínimo de "@hatch/space-sdk" para a versão standalone:
// defineAction só guarda a definição (esquemas zod + handler); quem
// chama é o servidor Node (server/server.mjs), validando entrada e
// saída com os mesmos esquemas. `z` é o zod de verdade.

import { z } from "zod";

export { z };

export interface ActionDef {
  description: string;
  request: z.ZodTypeAny;
  response: z.ZodTypeAny;
  handler: (ctx: Ctx, args: never) => Promise<unknown>;
}

export function defineAction(def: ActionDef): ActionDef {
  return def;
}

export type ActionsModule = Record<string, ActionDef>;

export interface Ctx {
  db: <T>() => unknown;
  viewer: null;
  invalidateQueries: () => void;
  // Conta com usuário/senha (sessão httpOnly resolvida pelo servidor
  // HTTP): quando presente, toda ação age no progresso dessa conta,
  // em qualquer aparelho, sem código de sincronização.
  accountKey?: string | null;
  accountUsername?: string | null;
}
