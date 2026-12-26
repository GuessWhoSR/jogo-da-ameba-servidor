// Tipos mínimos do driver `pg` (só o que db.ts usa), pra não precisar
// do pacote de tipos inteiro. O build marca `pg` como externo: quem
// resolve é o node_modules do servidor (Render/local).
declare module "pg" {
  export interface PgQueryResult {
    rows: Array<Record<string, unknown>>;
    rowCount: number | null;
  }
  export interface PgPoolConfig {
    connectionString?: string;
    max?: number;
    connectionTimeoutMillis?: number;
    query_timeout?: number;
    idleTimeoutMillis?: number;
  }
  export class Pool {
    constructor(config?: PgPoolConfig);
    query(text: string, values?: unknown[]): Promise<PgQueryResult>;
    on(event: "error", listener: (err: Error) => void): void;
    end(): Promise<void>;
  }
}
