import { sql } from "@/lib/db";
import type { OnlineUser, RoomMessage } from "@/lib/types";

const HISTORY_LIMIT = 80;

type MessageRow = {
  id: unknown;
  username: string;
  body: string;
  created_at: unknown;
  mine: unknown;
};

function asId(value: unknown) {
  const id = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(id)) throw new Error("bad id");
  return id;
}

function asBool(value: unknown) {
  return value === true || value === "t" || value === "true" || value === 1;
}

function asIso(value: unknown) {
  if (value instanceof Date) return value.toISOString();
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) return new Date().toISOString();
  return date.toISOString();
}

function asCount(value: unknown) {
  const count = typeof value === "number" ? value : Number(value);
  return Number.isFinite(count) ? count : 0;
}

function toMessage(row: MessageRow): RoomMessage {
  return {
    id: asId(row.id),
    username: row.username,
    body: row.body,
    createdAt: asIso(row.created_at),
    mine: asBool(row.mine),
  };
}

export async function pruneSessions() {
  await sql("delete from sessions where last_seen < now() - interval '12 hours'");
  await sql(
    `delete from sessions
     where token_hash in (
       select token_hash from sessions
       order by last_seen desc
       offset 3000
     )`,
  );
  await sql("delete from revoked_sessions where revoked_at < now() - interval '8 days'");
  await sql("delete from rate_events where created_at < now() - interval '1 day'");
}

export async function pruneMessages() {
  await sql(
    `delete from messages
     where id <= (
       select id from messages
       order by id desc
       offset 3000
       limit 1
     )`,
  );
}

let lastPrune = 0;

export async function claimRateSlot(kind: "join" | "post", subject: string, limit: number) {
  const rows = await sql(
    `with recent as (
       select count(*)::int as n
       from rate_events
       where kind = $1 and subject = $2 and created_at > now() - interval '60 seconds'
     )
     insert into rate_events (kind, subject)
     select $1, $2 from recent where n < $3
     returning 1`,
    [kind, subject, limit],
  );
  return rows.length > 0;
}

export async function isRevoked(sessionId: string) {
  const rows = await sql("select 1 from revoked_sessions where session_id = $1", [sessionId]);
  return Boolean(rows[0]);
}

export async function revokeSession(sessionId: string) {
  await sql(
    "insert into revoked_sessions (session_id) values ($1) on conflict (session_id) do nothing",
    [sessionId],
  );
  await sql("delete from sessions where token_hash = $1", [sessionId]);
}

export async function enterRoom(sessionId: string, username: string) {
  if (Date.now() - lastPrune > 30_000) {
    lastPrune = Date.now();
    await pruneSessions();
  }
  if (await isRevoked(sessionId)) return "revoked" as const;
  const updated = await sql<{ username: string }>(
    "update sessions set last_seen = now() where token_hash = $1 returning username",
    [sessionId],
  );
  if (updated[0]) return "ok" as const;
  const inserted = await sql<{ username: string }>(
    `insert into sessions (token_hash, username)
     select $1, $2
     where not exists (
       select 1 from sessions
       where token_hash = $1
     )
     and not exists (
       select 1 from sessions
       where lower(username) = lower($2)
         and last_seen > now() - interval '35 seconds'
     )
     on conflict (token_hash) do nothing
     returning username`,
    [sessionId, username],
  );
  if (inserted[0]) return "ok" as const;
  const mine = await sql<{ token_hash: string }>(
    "select token_hash from sessions where token_hash = $1",
    [sessionId],
  );
  return mine[0] ? ("ok" as const) : ("taken" as const);
}

async function nameInUse(username: string) {
  const rows = await sql<{ username: string }>(
    `select username from sessions
     where lower(username) = lower($1)
       and last_seen > now() - interval '35 seconds'
     limit 1`,
    [username],
  );
  return rows.length > 0;
}

export async function suggestName(username: string) {
  const tries = ["2", "3", "_x", "4", "5"];
  for (let i = 0; i < 3; i += 1) tries.push(String(10 + Math.floor(Math.random() * 90)));
  for (const suffix of tries) {
    const candidate = username.slice(0, 15 - suffix.length) + suffix;
    if (!(await nameInUse(candidate))) return candidate;
  }
  return null;
}

export async function readFeed(tokenHash: string, after: number, snapshot: boolean) {
  const messages = snapshot
    ? await sql<MessageRow>(
        `select id, username, body, created_at, mine
         from (
           select id, username, body, created_at, (token_hash = $1) as mine
           from messages
           order by id desc
           limit $2
         ) recent
         order by id asc`,
        [tokenHash, HISTORY_LIMIT],
      )
    : await sql<MessageRow>(
        `select id, username, body, created_at, (token_hash = $1) as mine
         from messages
         where id > $2
         order by id asc
         limit 100`,
        [tokenHash, after],
      );

  const online = await sql<{ username: string; you: unknown }>(
    `select username, (token_hash = $1) as you
     from sessions
     where last_seen > now() - interval '35 seconds'
     order by (token_hash = $1) desc, lower(username) asc
     limit 200`,
    [tokenHash],
  );

  return {
    messages: messages.map(toMessage),
    online: online.map(
      (row): OnlineUser => ({
        username: row.username,
        you: asBool(row.you),
      }),
    ),
  };
}

export async function recentPostCount(sessionId: string, username: string) {
  const rows = await sql<{ mine: unknown; room: unknown; last_at: unknown }>(
    `select
       count(*) filter (where token_hash = $1 or lower(username) = lower($2))::int as mine,
       count(*)::int as room,
       max(created_at) filter (where token_hash = $1 or lower(username) = lower($2)) as last_at
     from messages
     where created_at > now() - interval '60 seconds'`,
    [sessionId, username],
  );
  const row = rows[0];
  const lastAt = row?.last_at ? Date.parse(asIso(row.last_at)) : 0;
  return {
    mine: asCount(row?.mine),
    room: asCount(row?.room),
    lastAt,
  };
}

export async function insertMessage(tokenHash: string, username: string, body: string) {
  const rows = await sql<MessageRow>(
    `insert into messages (token_hash, username, body)
     values ($1, $2, $3)
     returning id, username, body, created_at, true as mine`,
    [tokenHash, username, body],
  );
  const row = rows[0];
  if (!row) throw new Error("insert failed");
  return toMessage(row);
}

export async function deleteOwnMessage(tokenHash: string, id: number) {
  const rows = await sql<{ id: unknown }>(
    "delete from messages where id = $1 and token_hash = $2 returning id",
    [id, tokenHash],
  );
  return Boolean(rows[0]);
}
