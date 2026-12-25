// Substituto mínimo de "drizzle-orm" para a versão standalone:
// só os operadores que actions.ts usa (eq, and, desc), como objetos
// simples que o banco em JSON (../db.ts) interpreta.

import type { Column } from "./sqlite-core";

export interface Condition {
  op: "eq" | "and";
  column?: Column;
  value?: unknown;
  parts?: Condition[];
}

export interface Order {
  column: Column;
  dir: 1 | -1;
}

export function eq(column: Column, value: unknown): Condition {
  return { op: "eq", column, value };
}

export function and(...parts: Condition[]): Condition {
  return { op: "and", parts };
}

export function desc(column: Column): Order {
  return { column, dir: -1 };
}

export function asc(column: Column): Order {
  return { column, dir: 1 };
}
