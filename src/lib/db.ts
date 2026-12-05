import { readdir, readFile } from "node:fs/promises";
import pg from "pg";

const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";

type LocalDb = {
  exec: (sql: string) => Promise<unknown>;
  query: <T>(text: string, params?: unknown[]) => Promise<{ rows: T[] }>;
};

const globalForDb = globalThis as unknown as {
  hangoutPool?: pg.Pool;
  hangoutLocal?: Promise<LocalDb>;
  hangoutSchema?: Promise<void>;
};

const schema = [
  `create table if not exists sessions (
    token_hash text primary key,
    username text not null,
    created_at timestamptz not null default now(),
    last_seen timestamptz not null default now()
  )`,
  "create index if not exists sessions_last_seen_idx on sessions (last_seen desc)",
  // One holder per name; older copies of the table may still have duplicates.
  `delete from sessions s
   using sessions o
   where lower(s.username) = lower(o.username)
     and (o.last_seen > s.last_seen or (o.last_seen = s.last_seen and o.token_hash > s.token_hash))`,
  "create unique index if not exists sessions_username_key on sessions (lower(username))",
  "drop index if exists sessions_username_idx",
  `create table if not exists messages (
    id bigint generated always as identity primary key,
    token_hash text not null,
    username text not null,
    body text not null,
    created_at timestamptz not null default now()
  )`,
  "create index if not exists messages_token_created_idx on messages (token_hash, created_at desc)",
  `create table if not exists revoked_sessions (
    session_id text primary key,
    revoked_at timestamptz not null default now()
  )`,
  `create table if not exists rate_events (
    id bigint generated always as identity primary key,
    kind text not null,
    created_at timestamptz not null default now()
  )`,
  "create index if not exists rate_events_kind_created_idx on rate_events (kind, created_at desc)",
  "alter table rate_events add column if not exists subject text not null default ''",
  "create index if not exists rate_events_kind_subject_created_idx on rate_events (kind, subject, created_at desc)",
  "alter table messages add column if not exists reply_to bigint",
  "alter table sessions add column if not exists typing_at timestamptz",
  `create table if not exists reactions (
    message_id bigint not null,
    token_hash text not null,
    emoji text not null,
    created_at timestamptz not null default now(),
    primary key (message_id, token_hash, emoji)
  )`,
  `create table if not exists deleted_messages (
    id bigint primary key,
    deleted_at timestamptz not null default now()
  )`,
  "create index if not exists deleted_messages_deleted_at_idx on deleted_messages (deleted_at desc)",
  `create table if not exists joined_names (
    name_key text primary key,
    username text not null,
    first_at timestamptz not null default now(),
    last_at timestamptz not null default now(),
    joins int not null default 1
  )`,
  "create index if not exists joined_names_last_at_idx on joined_names (last_at desc)",
  "alter table messages add column if not exists reacted_at timestamptz",
  "create index if not exists messages_reacted_at_idx on messages (reacted_at) where reacted_at is not null",
  "create index if not exists messages_created_at_idx on messages (created_at desc)",
  "alter table sessions add column if not exists agent boolean not null default false",
  "alter table messages add column if not exists agent boolean not null default false",
];

export async function sql<T = Record<string, unknown>>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  try {
    await ensureSchema();
    if (databaseUrl !== "") {
      return (await pool().query(text, params)).rows as T[];
    }
    return (await (await local()).query<T>(text, params)).rows;
  } catch (error) {
    const code =
      typeof error === "object" && error && "code" in error
        ? String((error as { code?: unknown }).code ?? "")
        : "";
    if (databaseUrl === "" && error instanceof Error) console.error(error.message);
    else console.error(code ? `query failed ${code}` : "query failed");
    throw new Error("query failed");
  }
}

function pool() {
  if (!globalForDb.hangoutPool) {
    const created = new pg.Pool({
      connectionString: databaseUrl,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    });
    created.on("error", () => {
      console.error("database pool error");
    });
    globalForDb.hangoutPool = created;
  }
  return globalForDb.hangoutPool;
}

async function ensureSchema() {
  globalForDb.hangoutSchema ??= applySchema().catch((error: unknown) => {
    globalForDb.hangoutSchema = undefined;
    throw error;
  });
  await globalForDb.hangoutSchema;
}

async function applySchema() {
  if (databaseUrl !== "") {
    for (const statement of schema) await pool().query(statement);
    return;
  }
  const db = await local();
  for (const statement of schema) await db.exec(statement);
}

async function local(): Promise<LocalDb> {
  globalForDb.hangoutLocal ??= startLocal().catch((error: unknown) => {
    globalForDb.hangoutLocal = undefined;
    throw error;
  });
  return globalForDb.hangoutLocal;
}

async function startLocal(): Promise<LocalDb> {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = new PGlite();
  const files = (await readdir("migrations").catch(() => []))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  for (const file of files) {
    await db.exec(await readFile(`migrations/${file}`, "utf8"));
  }
  return db;
}
