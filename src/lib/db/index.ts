import fs from "node:fs";
import path from "node:path";

/**
 * Database access layer.
 *
 * - Local / demo: PGlite (real Postgres compiled to WASM), persisted in .data/pglite,
 *   or in memory for tests (GA_DB=memory).
 * - Production: any Postgres reachable via DATABASE_URL (e.g. Supabase), using postgres.js.
 *
 * Tenant isolation: every tenant-scoped operation must go through `withTenant`, which runs
 * inside a transaction as the non-privileged `garage_app` role with `app.tenant_id` set,
 * so Row Level Security policies apply. `withSystem` is reserved for migrations, tenant
 * resolution from inbound webhooks, scheduled jobs and demo reset.
 */

export type Row = Record<string, unknown>;

export interface Queryable {
  query<T = Row>(text: string, params?: unknown[]): Promise<T[]>;
}

interface Driver extends Queryable {
  transaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
}

async function createPglite(dataDir?: string): Promise<Driver> {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = dataDir ? new PGlite(dataDir) : new PGlite();
  await db.waitReady;
  const wrap = (q: { query: typeof db.query }): Queryable => ({
    async query<T>(text: string, params: unknown[] = []) {
      const res = await q.query<T>(text, params as unknown[]);
      return res.rows;
    },
  });
  return {
    ...wrap(db),
    transaction: (fn) => db.transaction((tx) => fn(wrap(tx))),
    exec: async (sql) => {
      await db.exec(sql);
    },
    close: () => db.close(),
  };
}

async function createPostgres(url: string): Promise<Driver> {
  const { default: postgres } = await import("postgres");
  const sql = postgres(url, { max: 5, prepare: false });
  const wrap = (q: { unsafe: (t: string, p?: never[]) => Promise<unknown> }): Queryable => ({
    async query<T>(text: string, params: unknown[] = []) {
      return (await q.unsafe(text, params as never[])) as unknown as T[];
    },
  });
  return {
    ...wrap(sql),
    transaction: (fn) => sql.begin((tx) => fn(wrap(tx as never))) as never,
    exec: async (text) => {
      await sql.unsafe(text).simple();
    },
    close: () => sql.end(),
  };
}

const g = globalThis as unknown as { __gaDb?: Promise<Driver> };

function migrationsDir() {
  return path.join(process.cwd(), "supabase", "migrations");
}

export async function runMigrations(driver: Driver) {
  await driver.exec(
    "create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())",
  );
  const applied = new Set(
    (await driver.query<{ version: string }>("select version from schema_migrations")).map((r) => r.version),
  );
  const files = fs.readdirSync(migrationsDir()).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    if (applied.has(f)) continue;
    const text = fs.readFileSync(path.join(migrationsDir(), f), "utf8").replace(
      /create table schema_migrations[^;]*;/,
      "",
    );
    if (!/^[\w.-]+$/.test(f)) throw new Error(`Bad migration name ${f}`);
    try {
      await driver.exec(`begin;\n${text}\ninsert into schema_migrations(version) values ('${f}');\ncommit;`);
    } catch (e) {
      await driver.exec("rollback;").catch(() => undefined);
      throw new Error(`Migration ${f} failed: ${(e as Error).message}`);
    }
  }
}

async function init(): Promise<Driver> {
  const url = process.env.DATABASE_URL;
  let driver: Driver;
  if (url && process.env.GA_DB !== "memory") {
    driver = await createPostgres(url);
  } else if (process.env.GA_DB === "memory") {
    driver = await createPglite();
  } else {
    const dir = path.join(process.cwd(), ".data", "pglite");
    fs.mkdirSync(dir, { recursive: true });
    driver = await createPglite(dir);
  }
  await runMigrations(driver);
  return driver;
}

export function getDriver(): Promise<Driver> {
  if (!g.__gaDb) g.__gaDb = init();
  return g.__gaDb;
}

/** Testing only: drop the cached connection so a fresh in-memory DB is created. */
export async function resetDriverForTests() {
  if (g.__gaDb) {
    const d = await g.__gaDb;
    await d.close();
  }
  g.__gaDb = undefined;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function withTenant<T>(tenantId: string, fn: (tx: Queryable) => Promise<T>): Promise<T> {
  if (!UUID_RE.test(tenantId)) throw new Error("Invalid tenant id");
  const d = await getDriver();
  return d.transaction(async (tx) => {
    await tx.query("select set_config('app.tenant_id', $1, true)", [tenantId]);
    await tx.query("set local role garage_app");
    return fn(tx);
  });
}

export async function withSystem<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
  const d = await getDriver();
  return d.transaction(fn);
}

export async function one<T = Row>(q: Queryable, text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await q.query<T>(text, params);
  return rows[0] ?? null;
}
