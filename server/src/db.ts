// Banco da versão standalone (Render).
//
// Dois modos, mesma cara de consultas (select/insert/update/delete com
// eq/and/desc/limit, igual ao que actions.ts usa):
//
// 1. DATABASE_URL presente (produção): Postgres de verdade fora do
//    Render (Neon gratuito). Progresso, ranking, contas e sessões
//    moram lá e sobrevivem a reinício/redeploy/hibernação do Render.
//    As tabelas são criadas sozinhas na subida (migração idempotente)
//    e, na primeira conexão, se o Postgres estiver vazio e existir um
//    data/db.json antigo, o conteúdo dele é importado uma vez — nada
//    do que já estava salvo se perde na troca.
// 2. Sem DATABASE_URL (desenvolvimento/teste local): arquivo JSON em
//    data/db.json, como antes. Nada quebra sem o banco externo.
//
// Salas do coop e Modo Aberto vivem só na memória nos dois modos
// (são efêmeras por natureza; se o servidor reiniciar, os jogadores
// criam outra sala — progresso e conta continuam).
//
// Se o Postgres cair ou demorar: o jogo NÃO derruba junto. O servidor
// sobe e serve o cliente e o coop normalmente; só as operações que
// precisam do banco esperam (com teto de tempo) e falham com erro
// claro, e a conexão é refeita sozinha com espera crescente. O
// /health continua ok e só reporta o estado do banco.

import { existsSync, readFileSync } from "node:fs";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Pool } from "pg";
import type { Condition, Order } from "./shims/drizzle-orm";
import type { Column, Table } from "./shims/sqlite-core";
import * as schema from "./schema";

type Row = Record<string, unknown>;

// Tabelas que persistem (Postgres ou arquivo). O resto é memória.
const PERSISTED_TABLES = new Set(["progress", "records", "accounts", "sessions"]);

// Nome real da tabela (ver __tableName no shim: a coluna "name" do
// ranking sobrescreve o campo name da tabela).
function tableName(table: Table): string {
  return table.__tableName;
}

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

// Monta a linha completa de um insert (defaults, ids, datas), do mesmo
// jeito nos dois modos.
function buildInsertRow(
  table: Table,
  values: Row,
  nextAutoId: () => unknown,
): Row {
  const row: Row = {};
  for (const [key, col] of Object.entries(table.columns)) {
    if (values[key] !== undefined) {
      row[key] = values[key];
    } else if (col.autoIncrement) {
      row[key] = nextAutoId();
    } else if (col.defaultFn) {
      row[key] = col.defaultFn();
    } else if (col.hasDefault) {
      row[key] = col.defaultValue;
    } else {
      row[key] = null;
    }
  }
  return row;
}

// ---------- banco em memória (base do JSON e das tabelas efêmeras) ----------
export class MemoryDb {
  readonly kind: "arquivo" | "postgres" = "arquivo";
  protected tables = new Map<string, TableState>();

  protected onMutate(_tableName: string): void {}

  saveNow(): void {}

  async close(): Promise<void> {}

  status(): { kind: string; ready: boolean } {
    return { kind: this.kind, ready: true };
  }

  protected state(table: Table): TableState {
    let state = this.tables.get(tableName(table));
    if (!state) {
      state = { rows: [], nextId: 1 };
      this.tables.set(tableName(table), state);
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
            return rows.map((row) => ({ ...row }));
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
        const row = buildInsertRow(table, values, () => state.nextId++);
        // Mantém o contador acima de qualquer id explícito (arena_world id=1).
        const id = row.id;
        if (typeof id === "number" && id >= state.nextId) {
          state.nextId = id + 1;
        }
        state.rows.push(row);
        db.onMutate(tableName(table));
        return Promise.resolve({ ...row });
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
            if (changed > 0) db.onMutate(tableName(table));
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
        if (state.rows.length !== before) db.onMutate(tableName(table));
        return Promise.resolve(before - state.rows.length);
      },
    };
  }
}

// ---------- fallback local: arquivo JSON ----------
export class JsonDb extends MemoryDb {
  private file: string;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(dataDir: string) {
    super();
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

  protected override onMutate(tableName: string) {
    if (!PERSISTED_TABLES.has(tableName)) return;
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, 250);
    this.saveTimer.unref?.();
  }

  override saveNow() {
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
}

// ---------- Postgres (Neon) ----------
const PERSISTED_SCHEMA_TABLES: Table[] = [
  schema.progress as unknown as Table,
  schema.records as unknown as Table,
  schema.accounts as unknown as Table,
  schema.sessions as unknown as Table,
];

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function columnSqlType(col: Column): string {
  if (col.type === "text") return "TEXT";
  // timestamp_ms vira BIGINT de milissegundos: mesma semântica do
  // arquivo JSON e das actions (Date <-> ms), sem fuso pra errar.
  if (col.mode === "timestamp_ms") return "BIGINT";
  return "INTEGER";
}

// Literal SQL de um default do schema (número/texto/booleano).
function sqlLiteral(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "string") return `'${value.replace(/'/g, "''")}'`;
  return null;
}

// DEFAULT que acompanha a coluna no DDL. Sem ele, adicionar uma
// coluna NOT NULL nova numa tabela que JÁ TEM linhas é recusado pelo
// Postgres ("column ... contains null values"): a migração falhava
// em toda tentativa, o banco nunca ficava pronto e o /health
// reportava dbReady:false pra sempre (foi o que aconteceu com
// fx_opacity & cia. na mega atualização, sobre o Neon já populado).
// Com DEFAULT, as linhas existentes nascem preenchidas com o valor
// do schema (fx_opacity=85, damage_numbers=1, discovered='[]', ...).
// Coluna NOT NULL sem default no schema (ex.: timestamp com
// $defaultFn) entra com o zero do tipo no ALTER, pelo mesmo motivo.
// UNIQUE fica sem default constante no ALTER: preencher várias
// linhas com o mesmo valor violaria a unicidade.
function columnDefaultSql(col: Column, forAlter: boolean): string | null {
  if (forAlter && col.isUnique) return null;
  if (col.hasDefault) return sqlLiteral(col.defaultValue);
  if (!forAlter || !col.isNotNull) return null;
  return col.type === "text" ? "''" : "0";
}

function columnDdl(col: Column, forAlter = false): string {
  const parts = [quoteIdent(col.name)];
  if (col.primary && col.autoIncrement) {
    parts.push("SERIAL PRIMARY KEY");
    return parts.join(" ");
  }
  parts.push(columnSqlType(col));
  const def = columnDefaultSql(col, forAlter);
  if (def !== null) parts.push(`DEFAULT ${def}`);
  if (col.primary) parts.push("PRIMARY KEY");
  if (col.isNotNull) parts.push("NOT NULL");
  if (col.isUnique) parts.push("UNIQUE");
  return parts.join(" ");
}

// Valor indo pro Postgres: Date -> ms; o resto vai como está.
function toDbValue(value: unknown): unknown {
  if (value instanceof Date) return value.getTime();
  if (value === undefined) return null;
  return value;
}

// Linha voltando do Postgres: nomes de coluna -> chaves do objeto,
// BIGINT (string no driver) -> número, timestamp_ms -> Date.
function fromDbRow(table: Table, raw: Row): Row {
  const out: Row = {};
  for (const [key, col] of Object.entries(table.columns)) {
    let value = raw[col.name];
    if (typeof value === "string" && col.type === "integer") {
      const n = Number(value);
      value = Number.isFinite(n) ? n : value;
    }
    if (col.mode === "timestamp_ms" && typeof value === "number") {
      value = new Date(value);
    }
    out[key] = value === undefined ? null : value;
  }
  return out;
}

export class DbUnavailableError extends Error {
  constructor() {
    super(
      "O banco de dados está fora do ar agora. O jogo continua, mas conta e progresso voltam em instantes — tenta de novo daqui a pouco.",
    );
    this.name = "DbUnavailableError";
  }
}

const QUERY_TIMEOUT_MS = 10_000;
const READY_WAIT_MS = 12_000;

export class PgDb extends MemoryDb {
  override readonly kind = "postgres" as const;
  private pool: Pool;
  private dataDir: string;
  private ready = false;
  private readyWaiters: Array<() => void> = [];
  private initStarted = false;
  private closed = false;

  constructor(databaseUrl: string, dataDir: string) {
    super();
    this.dataDir = dataDir;
    this.pool = new Pool({
      connectionString: databaseUrl,
      // Neon free suspende quando ocioso: a primeira conexão pode
      // demorar alguns segundos pra acordar o banco.
      max: 5,
      connectionTimeoutMillis: 10_000,
      query_timeout: QUERY_TIMEOUT_MS,
      idleTimeoutMillis: 30_000,
    });
    // Erro em conexão ociosa não pode derrubar o processo.
    this.pool.on("error", (err) => {
      console.error("Postgres: erro em conexão ociosa (seguindo).", err.message);
    });
    void this.initWithRetry();
  }

  override status(): { kind: string; ready: boolean } {
    return { kind: this.kind, ready: this.ready };
  }

  override async close(): Promise<void> {
    this.closed = true;
    await this.pool.end().catch(() => {});
  }

  private async initWithRetry(): Promise<void> {
    if (this.initStarted) return;
    this.initStarted = true;
    let delay = 1_000;
    while (!this.closed && !this.ready) {
      try {
        await this.migrate();
        await this.importLegacyJsonIfEmpty();
        this.ready = true;
        console.log("Postgres conectado: progresso, ranking e contas no banco externo.");
        for (const wake of this.readyWaiters.splice(0)) wake();
      } catch (err) {
        console.error(
          `Postgres indisponível na subida (${err instanceof Error ? err.message : err}). Tentando de novo em ${Math.round(delay / 1000)}s; o jogo segue no ar.`,
        );
        await new Promise((r) => setTimeout(r, delay));
        delay = Math.min(delay * 2, 30_000);
      }
    }
  }

  // Migração idempotente: cria as tabelas e colunas que faltarem,
  // sem apagar nem reescrever o que já existe (contas, progresso e
  // ranking ficam intactos; coluna nova só preenche as linhas
  // antigas com o default do schema). Rodar em toda subida é seguro.
  private async migrate(): Promise<void> {
    // Tudo numa consulta só: Render (Virgínia) -> Neon (São Paulo)
    // tem latência alta por ida-e-volta, e são dezenas de comandos.
    // Sem parâmetros, o driver usa o protocolo simples e o Postgres
    // executa o lote como uma transação implícita (tudo ou nada).
    const statements: string[] = [];
    for (const table of PERSISTED_SCHEMA_TABLES) {
      const name = quoteIdent(tableName(table));
      const columns = Object.values(table.columns);
      statements.push(
        `CREATE TABLE IF NOT EXISTS ${name} (${columns.map((c) => columnDdl(c)).join(", ")})`,
      );
      for (const col of columns) {
        if (col.primary) continue;
        const colName = quoteIdent(col.name);
        // forAlter=true: o DEFAULT vai junto pra tabela populada
        // aceitar a coluna NOT NULL nova (ver columnDefaultSql).
        statements.push(
          `ALTER TABLE ${name} ADD COLUMN IF NOT EXISTS ${columnDdl(col, true)}`,
        );
        // Cura coluna que já existia sem default / aceitando NULL
        // (criada por versão anterior ou migração parcial): fixa o
        // default do schema, preenche NULLs e só então exige NOT
        // NULL. Tudo idempotente e sem tocar nos valores já salvos.
        const def = columnDefaultSql(col, true);
        if (col.hasDefault && def !== null) {
          statements.push(
            `ALTER TABLE ${name} ALTER COLUMN ${colName} SET DEFAULT ${def}`,
          );
        }
        if (col.isNotNull && def !== null) {
          statements.push(
            `UPDATE ${name} SET ${colName} = ${def} WHERE ${colName} IS NULL`,
          );
        }
        if (col.isNotNull) {
          statements.push(
            `ALTER TABLE ${name} ALTER COLUMN ${colName} SET NOT NULL`,
          );
        }
      }
    }
    // Índices das consultas quentes (login, sessão, progresso, ranking).
    statements.push(
      `CREATE INDEX IF NOT EXISTS "sessions_account_idx" ON "sessions" ("account_id")`,
      `CREATE INDEX IF NOT EXISTS "records_player_idx" ON "records" ("player_key")`,
    );
    await this.pool.query(statements.join(";\n"));
  }

  // Primeira vez no Postgres: se ele estiver vazio e existir o
  // data/db.json da era do arquivo, importa progresso/ranking/contas
  // dele uma única vez (ids preservados, sequências reajustadas).
  private async importLegacyJsonIfEmpty(): Promise<void> {
    const file = join(this.dataDir, "db.json");
    if (!existsSync(file)) return;
    let raw: Record<string, { rows: Row[] }>;
    try {
      raw = JSON.parse(readFileSync(file, "utf8")) as Record<
        string,
        { rows: Row[] }
      >;
    } catch {
      return;
    }
    for (const table of PERSISTED_SCHEMA_TABLES) {
      const rows = raw[tableName(table)]?.rows;
      if (!Array.isArray(rows) || rows.length === 0) continue;
      const count = await this.pool.query(
        `SELECT COUNT(*)::int AS n FROM ${quoteIdent(tableName(table))}`,
      );
      if ((count.rows[0]?.n ?? 0) > 0) continue;
      const columns = Object.values(table.columns);
      for (const stored of rows) {
        const storedRow = revive(stored) as Row;
        // Linha antiga pode não ter os campos novos do schema (ex.:
        // progresso salvo antes da mega atualização, sem fxOpacity):
        // buildInsertRow completa com os defaults em vez de mandar
        // NULL pra coluna NOT NULL e derrubar a subida inteira.
        const row = buildInsertRow(table, storedRow, () => storedRow.id ?? null);
        const names = columns.map((c) => quoteIdent(c.name)).join(", ");
        const placeholders = columns.map((_, i) => `$${i + 1}`).join(", ");
        await this.pool.query(
          `INSERT INTO ${quoteIdent(tableName(table))} (${names}) VALUES (${placeholders}) ON CONFLICT DO NOTHING`,
          columns.map((c) => {
            let value = row[c.key];
            if ((value === null || value === undefined) && c.isNotNull) {
              if (c.hasDefault) value = c.defaultValue;
              else if (c.defaultFn) value = c.defaultFn();
              else if (!c.isUnique) value = c.type === "text" ? "" : 0;
            }
            return toDbValue(value ?? null);
          }),
        );
      }
      // Reajusta a sequência do id pra não colidir com os importados.
      const idCol = table.columns.id;
      if (idCol?.autoIncrement) {
        await this.pool.query(
          `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX("id") FROM ${quoteIdent(tableName(table))}), 1))`,
          [tableName(table)],
        );
      }
      console.log(`Postgres: importei ${rows.length} linha(s) de ${tableName(table)} do arquivo antigo.`);
    }
  }

  // Espera a migração inicial (com teto): se o banco estiver fora, a
  // operação falha com erro claro em vez de travar o jogo.
  private async whenReady(): Promise<void> {
    if (this.ready) return;
    await Promise.race([
      new Promise<void>((resolve) => this.readyWaiters.push(resolve)),
      new Promise<void>((resolve) => setTimeout(resolve, READY_WAIT_MS)),
    ]);
    if (!this.ready) throw new DbUnavailableError();
  }

  private async query(text: string, values: unknown[] = []) {
    await this.whenReady();
    try {
      return await this.pool.query(text, values);
    } catch (err) {
      const code = (err as { code?: string }).code;
      // Violação de unicidade é regra de negócio (usuário já existe,
      // código já vinculado): sobe como está pra quem chamou tratar.
      if (code === "23505" || code === "23502") throw err;
      console.error("Postgres: consulta falhou.", err instanceof Error ? err.message : err);
      throw new DbUnavailableError();
    }
  }

  private whereSql(
    cond: Condition | undefined,
    values: unknown[],
  ): string {
    if (!cond) return "";
    if (cond.op === "and") {
      const parts = (cond.parts ?? [])
        .map((p) => this.whereSql(p, values))
        .filter(Boolean);
      return parts.length ? `(${parts.join(" AND ")})` : "";
    }
    if (!cond.column) return "";
    if (cond.value === null || cond.value === undefined) {
      return `${quoteIdent(cond.column.name)} IS NULL`;
    }
    values.push(toDbValue(cond.value));
    return `${quoteIdent(cond.column.name)} = $${values.length}`;
  }

  override select(projection?: Record<string, Column>) {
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
        return (async () => {
          if (!table) throw new Error("select sem from()");
          const t = table;
          if (!PERSISTED_TABLES.has(tableName(t))) {
            // Salas/placa: memória, igual ao modo arquivo.
            let rows = db.state(t).rows.filter((r) => matches(r, cond));
            if (orders.length > 0) {
              rows = [...rows].sort((a, b) => {
                for (const order of orders) {
                  const cmp = compareValues(a[order.column.key], b[order.column.key]);
                  if (cmp !== 0) return cmp * order.dir;
                }
                return 0;
              });
            }
            if (limitN !== undefined) rows = rows.slice(0, limitN);
            return projectRows(rows.map((r) => ({ ...r })), projection);
          }
          const values: unknown[] = [];
          const where = db.whereSql(cond, values);
          const orderBy = orders.length
            ? ` ORDER BY ${orders
                .map((o) => `${quoteIdent(o.column.name)} ${o.dir === -1 ? "DESC" : "ASC"}`)
                .join(", ")}`
            : "";
          const limit = limitN !== undefined ? ` LIMIT ${Math.max(0, Math.floor(limitN))}` : "";
          const result = await db.query(
            `SELECT * FROM ${quoteIdent(tableName(t))}${where ? ` WHERE ${where}` : ""}${orderBy}${limit}`,
            values,
          );
          return projectRows(
            result.rows.map((raw) => fromDbRow(t, raw as Row)),
            projection,
          );
        })().then(onFulfilled, onRejected);
      },
    };
    return builder;
  }

  override insert(table: Table) {
    const db = this;
    return {
      async values(values: Row): Promise<Row> {
        if (!PERSISTED_TABLES.has(tableName(table))) {
          const state = db.state(table);
          const row = buildInsertRow(table, values, () => state.nextId++);
          const id = row.id;
          if (typeof id === "number" && id >= state.nextId) {
            state.nextId = id + 1;
          }
          state.rows.push(row);
          return { ...row };
        }
        // Id automático fica de fora do INSERT (SERIAL gera), salvo se
        // veio explícito (importação/migração).
        const row = buildInsertRow(table, values, () => null);
        const columns = Object.values(table.columns).filter(
          (col) => !(col.autoIncrement && row[col.key] === null),
        );
        const names = columns.map((c) => quoteIdent(c.name)).join(", ");
        const placeholders = columns.map((_, i) => `$${i + 1}`).join(", ");
        const result = await db.query(
          `INSERT INTO ${quoteIdent(tableName(table))} (${names}) VALUES (${placeholders}) RETURNING *`,
          columns.map((c) => toDbValue(row[c.key])),
        );
        return fromDbRow(table, result.rows[0] as Row);
      },
    };
  }

  override update(table: Table) {
    const db = this;
    return {
      set(patch: Row) {
        return {
          async where(cond: Condition): Promise<number> {
            if (!PERSISTED_TABLES.has(tableName(table))) {
              const state = db.state(table);
              let changed = 0;
              for (const row of state.rows) {
                if (matches(row, cond)) {
                  Object.assign(row, patch);
                  changed++;
                }
              }
              return changed;
            }
            const entries = Object.entries(patch).filter(
              ([key]) => table.columns[key],
            );
            if (entries.length === 0) return 0;
            const values: unknown[] = [];
            const sets = entries
              .map(([key, value]) => {
                values.push(toDbValue(value));
                return `${quoteIdent(table.columns[key]!.name)} = $${values.length}`;
              })
              .join(", ");
            const where = db.whereSql(cond, values);
            const result = await db.query(
              `UPDATE ${quoteIdent(tableName(table))} SET ${sets}${where ? ` WHERE ${where}` : ""}`,
              values,
            );
            return result.rowCount ?? 0;
          },
        };
      },
    };
  }

  override delete(table: Table) {
    const db = this;
    return {
      async where(cond: Condition): Promise<number> {
        if (!PERSISTED_TABLES.has(tableName(table))) {
          const state = db.state(table);
          const before = state.rows.length;
          state.rows = state.rows.filter((r) => !matches(r, cond));
          return before - state.rows.length;
        }
        const values: unknown[] = [];
        const where = db.whereSql(cond, values);
        const result = await db.query(
          `DELETE FROM ${quoteIdent(tableName(table))}${where ? ` WHERE ${where}` : ""}`,
          values,
        );
        return result.rowCount ?? 0;
      },
    };
  }
}

function projectRows(
  rows: Row[],
  projection?: Record<string, Column>,
): Row[] {
  if (!projection) return rows;
  return rows.map((row) => {
    const out: Row = {};
    for (const [alias, col] of Object.entries(projection)) {
      out[alias] = row[col.key];
    }
    return out;
  });
}

export type GameDb = MemoryDb;

// DATABASE_URL (Postgres/Neon) quando presente; senão o arquivo local.
// A connection string vem SÓ da variável de ambiente — nunca do código.
export function createDb(opts: {
  dataDir: string;
  databaseUrl?: string | null;
}): GameDb {
  const url = opts.databaseUrl?.trim();
  if (url) {
    if (!/^postgres(ql)?:\/\//i.test(url)) {
      console.error(
        "DATABASE_URL não parece uma connection string do Postgres (postgres://…); usando o arquivo local.",
      );
      return new JsonDb(opts.dataDir);
    }
    return new PgDb(url, opts.dataDir);
  }
  console.log(
    "Sem DATABASE_URL: usando o arquivo local data/db.json (desenvolvimento/teste).",
  );
  return new JsonDb(opts.dataDir);
}
