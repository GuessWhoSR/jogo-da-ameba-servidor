// Substituto mínimo de "drizzle-orm/sqlite-core" para a versão
// standalone: schema.ts roda igual, mas as tabelas viram descrições
// simples que o banco em JSON (../db.ts) entende. Nenhum SQL de verdade.

export interface Column {
  __column: true;
  /** Nome da propriedade no objeto da linha (ex.: "hostKey"). */
  key: string;
  /** Nome original da coluna (ex.: "host_key"). */
  name: string;
  type: "integer" | "text";
  mode?: string;
  primary: boolean;
  autoIncrement: boolean;
  isUnique: boolean;
  isNotNull: boolean;
  hasDefault: boolean;
  defaultValue: unknown;
  defaultFn: (() => unknown) | null;
  primaryKey(opts?: { autoIncrement?: boolean }): Column;
  notNull(): Column;
  unique(): Column;
  default(value: unknown): Column;
  $defaultFn(fn: () => unknown): Column;
}

function makeColumn(
  type: "integer" | "text",
  name: string,
  opts?: { mode?: string; enum?: readonly string[] },
): Column {
  const col: Column = {
    __column: true,
    key: name,
    name,
    type,
    mode: opts?.mode,
    primary: false,
    autoIncrement: false,
    isUnique: false,
    isNotNull: false,
    hasDefault: false,
    defaultValue: null,
    defaultFn: null,
    primaryKey(pkOpts) {
      col.primary = true;
      col.autoIncrement = Boolean(pkOpts?.autoIncrement);
      return col;
    },
    notNull() {
      col.isNotNull = true;
      return col;
    },
    unique() {
      col.isUnique = true;
      return col;
    },
    default(value) {
      col.hasDefault = true;
      col.defaultValue = value;
      return col;
    },
    $defaultFn(fn) {
      col.defaultFn = fn;
      return col;
    },
  };
  return col;
}

export function integer(
  name: string,
  opts?: { mode?: string },
): Column {
  return makeColumn("integer", name, opts);
}

export function text(
  name: string,
  opts?: { enum?: readonly string[] },
): Column {
  return makeColumn("text", name, opts);
}

export interface Table {
  __table: true;
  // Nome real da tabela. Fica em campo próprio porque uma coluna
  // chamada "name" (ranking) sobrescreve `name` no objeto da tabela —
  // e as actions acessam essa coluna como schema.records.name.
  __tableName: string;
  name: string;
  columns: Record<string, Column>;
  [key: string]: unknown;
}

export function sqliteTable(
  name: string,
  columns: Record<string, Column>,
): Table {
  const table: Table = { __table: true, __tableName: name, name, columns };
  for (const [key, col] of Object.entries(columns)) {
    col.key = key;
    table[key] = col;
  }
  return table;
}
