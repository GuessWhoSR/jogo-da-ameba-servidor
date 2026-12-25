// Banco da versão standalone: tabelas em memória com a mesma cara das
// consultas que actions.ts faz (select/insert/update/delete com
// eq/and/desc/limit), persistindo progresso e ranking num arquivo JSON.
//
// O que persiste (data/db.json): progress + records.
// O que vive só na memória: rooms + arena (salas e placa pública são
// efêmeras por natureza; se o servidor reiniciar, as salas fecham e os
// jogadores criam outra — progresso e ranking continuam).
//
// ATENÇÃO (plano free do Render): o disco é efêmero. Redeploy ou
// reinício do serviço pode apagar data/db.json. Por isso o cliente
// guarda uma cópia do progresso no navegador e restaura sozinho se o
// servidor voltar zerado (ver client/src/api.ts). Ranking de outros
// jogadores, porém, pode resetar num redeploy — limitação conhecida
// desta etapa; um banco de verdade entra quando o jogo crescer.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Condition, Order } from "./shims/drizzle-orm";
import type { Column, Table } from "./shims/sqlite-core";

type Row = Record<string, unknown>;

const PERSISTED_TABLES = new Set(["progress", "records"]);

interface TableState {
  rows: Row[];
  nextId: number;
}

function matches(row: Row, cond: Condition | undefined): boolean {
  if (!cond) return true;
  if (cond.op === "and") return (cond.parts ?? []).every((p) => matches(row, p));
  const key = cond.column?.key;
  if (!key) return true;
  return row[key] === cond.value;
}

function compareValues(a: unknown, b: unknown): number {
  const av = a instanceof Date ? a.getTime() : a;
  const bv = b instanceof Date ? b.getTime() : b;
  if (typeof av === "number" && typeof bv === "number") return av - bv;
  return String(av ?? "").localeCompare(String(bv ?? ""));
}

// Datas viram { __date: ms } no JSON e voltam como Date na leitura,
// porque actions.ts usa row.updatedAt.getTime() / toISOString().
function serialize(value: unknown): unknown {
  if (value instanceof Date) return { __date: value.getTime() };
  if (Array.isArray(value)) return value.map(serialize);
  if (value && typeof value === "object") {
    const out: Row = {};
    for (const [k, v] of Object.entries(value as Row)) out[k] = serialize(v);
    return out;
  }
  return value;
}

function revive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(revive);
  if (value && typeof value === "object") {
    const obj = value as Row;
    if (typeof obj.__date === "number" && Object.keys(obj).length === 1) {
      return new Date(obj.__date);
    }
    const out: Row = {};
    for (const [k, v] of Object.entries(obj)) out[k] = revive(v);
    return out;
  }
  return value;
}

export class JsonDb {
  private tables = new Map<string, TableState>();
  private file: string;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(dataDir: string) {
    this.file = join(dataDir, "db.json");
    this.load();
  }

  private load() {
    try {
      if (!existsSync(this.file)) return;
      const raw = JSON.parse(readFileSync(this.file, "utf8")) as Record<
        string,
        { rows: Row[]; nextId: number }
      >;
      for (const [name, state] of Object.entries(raw)) {
        if (!PERSISTED_TABLES.has(name)) continue;
        this.tables.set(name, {
          rows: (revive(state.rows) as Row[]) ?? [],
          nextId: state.nextId ?? 1,
        });
      }
    } catch (err) {
      console.error("Não consegui ler o banco salvo; começando vazio.", err);
    }
  }

  private scheduleSave(tableName: string) {
    if (!PERSISTED_TABLES.has(tableName)) return;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, 250);
    this.saveTimer.unref?.();
  }

  saveNow() {
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      const out: Record<string, unknown> = {};
      for (const name of PERSISTED_TABLES) {
        const state = this.tables.get(name);
        if (state) out[name] = serialize(state);
      }
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify(out));
      renameSync(tmp, this.file);
    } catch (err) {
      console.error("Não consegui salvar o banco em disco.", err);
    }
  }

  private state(table: Table): TableState {
    let state = this.tables.get(table.name);
    if (!state) {
      state = { rows: [], nextId: 1 };
      this.tables.set(table.name, state);
    }
    return state;
  }

  select(projection?: Record<string, Column>) {
    const db = this;
    let table: Table | null = null;
    let cond: Condition | undefined;
    let orders: Order[] = [];
    let limitN: number | undefined;
    const builder = {
      from(t: Table) {
        table = t;
        return builder;
      },
      where(c: Condition) {
        cond = c;
        return builder;
      },
      orderBy(...o: Order[]) {
        orders = o;
        return builder;
      },
      limit(n: number) {
        limitN = n;
        return builder;
      },
      then<TResult>(
        onFulfilled?: ((rows: Row[]) => TResult) | null,
        onRejected?: ((err: unknown) => TResult) | null,
      ): Promise<TResult> {
        return Promise.resolve()
          .then(() => {
            if (!table) throw new Error("select sem from()");
            let rows = db.state(table).rows.filter((r) => matches(r, cond));
            if (orders.length > 0) {
              rows = [...rows].sort((a, b) => {
                for (const order of orders) {
                  const cmp = compareValues(
                    a[order.column.key],
                    b[order.column.key],
                  );
                  if (cmp !== 0) return cmp * order.dir;
                }
                return 0;
              });
            }
            if (limitN !== undefined) rows = rows.slice(0, limitN);
            if (projection) {
              return rows.map((row) => {
                const out: Row = {};
                for (const [alias, col] of Object.entries(projection)) {
                  out[alias] = row[col.key];
                }
                return out;
              });
            }
            return rows;
          })
          .then(onFulfilled, onRejected);
      },
    };
    return builder;
  }

  insert(table: Table) {
    const db = this;
    return {
      values(values: Row) {
        const state = db.state(table);
        const row: Row = {};
        for (const [key, col] of Object.entries(table.columns)) {
          if (values[key] !== undefined) {
            row[key] = values[key];
          } else if (col.autoIncrement) {
            row[key] = state.nextId++;
          } else if (col.defaultFn) {
            row[key] = col.defaultFn();
          } else if (col.hasDefault) {
            row[key] = col.defaultValue;
          } else {
            row[key] = null;
          }
        }
        // Mantém o contador acima de qualquer id explícito (arena_world id=1).
        const id = row.id;
        if (typeof id === "number" && id >= state.nextId) {
          state.nextId = id + 1;
        }
        state.rows.push(row);
        db.scheduleSave(table.name);
        return Promise.resolve(row);
      },
    };
  }

  update(table: Table) {
    const db = this;
    return {
      set(patch: Row) {
        return {
          where(cond: Condition) {
            const state = db.state(table);
            let changed = 0;
            for (const row of state.rows) {
              if (matches(row, cond)) {
                Object.assign(row, patch);
                changed++;
              }
            }
            if (changed > 0) db.scheduleSave(table.name);
            return Promise.resolve(changed);
          },
        };
      },
    };
  }

  delete(table: Table) {
    const db = this;
    return {
      where(cond: Condition) {
        const state = db.state(table);
        const before = state.rows.length;
        state.rows = state.rows.filter((r) => !matches(r, cond));
        if (state.rows.length !== before) db.scheduleSave(table.name);
        return Promise.resolve(before - state.rows.length);
      },
    };
  }
}
