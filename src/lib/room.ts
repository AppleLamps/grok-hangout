import { sql } from "@/lib/db";
import type { JoinedName, OnlineUser, Reaction, RoomMessage } from "@/lib/types";

const HISTORY_LIMIT = 80;
// How long a deleted post's id stays in the feed. The client drops its earlier
// pages if it has been out of touch for longer than this.
export const DELETED_MINUTES = 10;

type MessageRow = {
  id: unknown;
  username: string;
  body: string;
  created_at: unknown;
  mine: unknown;
  reply_id?: unknown;
  reply_username?: string | null;
  reply_body?: string | null;
};

// A post with the one it answers, if that one still exists.
const MESSAGE_COLUMNS = `m.id, m.username, m.body, m.created_at, (m.token_hash = $1) as mine,
  p.id as reply_id, p.username as reply_username, left(p.body, 120) as reply_body`;
const MESSAGE_FROM = "from messages m left join messages p on p.id = m.reply_to";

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
    replyTo:
      row.reply_id != null && row.reply_username
        ? { id: asId(row.reply_id), username: row.reply_username, body: row.reply_body ?? "" }
        : null,
    reactions: [],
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
  await sql("delete from deleted_messages where deleted_at < now() - interval '1 day'");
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
  await sql("delete from reactions where message_id < (select coalesce(min(id), 0) from messages)");
}

let lastPrune = 0;

export async function claimRateSlot(kind: "join" | "post" | "react" | "preview", subject: string, limit: number) {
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
  // The name has one row. Take it if it is free, or if whoever held it has gone
  // quiet; their session then has no row and gets "taken" when it comes back.
  const claimed = await sql<{ token_hash: string }>(
    `insert into sessions (token_hash, username)
     values ($1, $2)
     on conflict ((lower(username))) do update
       set token_hash = excluded.token_hash,
           username = excluded.username,
           created_at = now(),
           last_seen = now(),
           typing_at = null
       where sessions.last_seen <= now() - interval '35 seconds'
     returning token_hash`,
    [sessionId, username],
  );
  if (claimed[0]?.token_hash === sessionId) {
    await noteJoin(username);
    return "ok" as const;
  }
  // Another request from this same session may have just claimed it.
  const mine = await sql<{ token_hash: string }>(
    "select token_hash from sessions where token_hash = $1",
    [sessionId],
  );
  return mine[0] ? ("ok" as const) : ("taken" as const);
}

async function noteJoin(username: string) {
  await sql(
    `insert into joined_names (name_key, username) values (lower($1), $1)
     on conflict (name_key) do update
       set username = excluded.username, last_at = now(), joins = joined_names.joins + 1`,
    [username],
  );
}

async function readJoined() {
  const rows = await sql<{ username: string; last_at: unknown; total: unknown }>(
    `select username, last_at, count(*) over ()::int as total
     from joined_names
     order by last_at desc
     limit 20`,
  );
  const recent = rows.map((row): JoinedName => ({ username: row.username, at: asIso(row.last_at) }));
  return { total: asCount(rows[0]?.total), recent };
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

async function reactionsBetween(tokenHash: string, firstId: number, lastId: number) {
  const rows = await sql<{ message_id: unknown; emoji: string; n: unknown; mine: unknown }>(
    `select message_id, emoji, count(*)::int as n, bool_or(token_hash = $1) as mine
     from reactions
     where message_id between $2 and $3
     group by message_id, emoji
     order by min(created_at) asc`,
    [tokenHash, firstId, lastId],
  );
  const byMessage = new Map<number, Reaction[]>();
  for (const row of rows) {
    const id = asId(row.message_id);
    const list = byMessage.get(id) ?? [];
    list.push({ emoji: row.emoji, count: asCount(row.n), mine: asBool(row.mine) });
    byMessage.set(id, list);
  }
  return byMessage;
}

async function withReactions(tokenHash: string, messages: RoomMessage[]) {
  if (messages.length === 0) return messages;
  const reactions = await reactionsBetween(tokenHash, messages[0].id, messages[messages.length - 1].id);
  return messages.map((message) => ({ ...message, reactions: reactions.get(message.id) ?? [] }));
}

async function hasEarlierThan(id: number) {
  const rows = await sql("select 1 from messages where id < $1 limit 1", [id]);
  return rows.length > 0;
}

// The page of posts that came before `before`, oldest first.
export async function readEarlier(tokenHash: string, before: number) {
  const rows = await sql<MessageRow>(
    `select * from (
       select ${MESSAGE_COLUMNS}
       ${MESSAGE_FROM}
       where m.id < $2
       order by m.id desc
       limit $3
     ) page
     order by id asc`,
    [tokenHash, before, HISTORY_LIMIT],
  );
  const messages = await withReactions(tokenHash, rows.map(toMessage));
  return {
    messages,
    hasEarlier: messages.length > 0 ? await hasEarlierThan(messages[0].id) : false,
  };
}

export async function readFeed(tokenHash: string, after: number, snapshot: boolean) {
  const rows = snapshot
    ? await sql<MessageRow>(
        `select * from (
           select ${MESSAGE_COLUMNS}
           ${MESSAGE_FROM}
           order by m.id desc
           limit $2
         ) recent
         order by id asc`,
        [tokenHash, HISTORY_LIMIT],
      )
    : await sql<MessageRow>(
        `select ${MESSAGE_COLUMNS}
         ${MESSAGE_FROM}
         where m.id > $2
         order by m.id asc
         limit 100`,
        [tokenHash, after],
      );
  const messages = await withReactions(tokenHash, rows.map(toMessage));

  const online = await sql<{ username: string; you: unknown; typing: unknown }>(
    `select username, (token_hash = $1) as you,
       (typing_at is not null and typing_at > now() - interval '6 seconds') as typing
     from sessions
     where last_seen > now() - interval '35 seconds'
     order by (token_hash = $1) desc, lower(username) asc
     limit 200`,
    [tokenHash],
  );

  // The room's clock, and the posts deleted lately, so a screen that still
  // holds one from an earlier page can drop it.
  const room = await sql<{ now: unknown; gone: string | null }>(
    `select now() as now, (
       select string_agg(id::text, ',') from (
         select id from deleted_messages
         where deleted_at > now() - interval '${DELETED_MINUTES} minutes'
         order by deleted_at desc
         limit 200
       ) lately
     ) as gone`,
  );

  return {
    messages,
    joined: await readJoined(),
    now: asIso(room[0]?.now),
    deleted: (room[0]?.gone ?? "").split(",").filter(Boolean).map(asId),
    online: online.map(
      (row): OnlineUser => ({
        username: row.username,
        you: asBool(row.you),
      }),
    ),
    typing: online.filter((row) => asBool(row.typing) && !asBool(row.you)).map((row) => row.username),
    hasEarlier: snapshot && messages.length > 0 ? await hasEarlierThan(messages[0].id) : false,
  };
}

export async function setTyping(sessionId: string, typing: boolean) {
  await sql(`update sessions set typing_at = ${typing ? "now()" : "null"} where token_hash = $1`, [sessionId]);
}

// Adds the reaction, or takes it back if this person already gave it.
export async function toggleReaction(tokenHash: string, messageId: number, emoji: string) {
  const exists = await sql("select 1 from messages where id = $1", [messageId]);
  if (!exists[0]) return null;
  const removed = await sql(
    "delete from reactions where message_id = $1 and token_hash = $2 and emoji = $3 returning 1",
    [messageId, tokenHash, emoji],
  );
  if (!removed[0]) {
    await sql(
      `insert into reactions (message_id, token_hash, emoji) values ($1, $2, $3)
       on conflict do nothing`,
      [messageId, tokenHash, emoji],
    );
  }
  const reactions = await reactionsBetween(tokenHash, messageId, messageId);
  return reactions.get(messageId) ?? [];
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

export async function insertMessage(tokenHash: string, username: string, body: string, replyTo: number | null) {
  const inserted = await sql<{ id: unknown }>(
    `insert into messages (token_hash, username, body, reply_to)
     values ($1, $2, $3, (select id from messages where id = $4))
     returning id`,
    [tokenHash, username, body, replyTo],
  );
  if (!inserted[0]) throw new Error("insert failed");
  const rows = await sql<MessageRow>(`select ${MESSAGE_COLUMNS} ${MESSAGE_FROM} where m.id = $2`, [
    tokenHash,
    asId(inserted[0].id),
  ]);
  const row = rows[0];
  if (!row) throw new Error("insert failed");
  await setTyping(tokenHash, false);
  return toMessage(row);
}

export async function deleteOwnMessage(tokenHash: string, id: number) {
  const rows = await sql<{ id: unknown }>(
    "delete from messages where id = $1 and token_hash = $2 returning id",
    [id, tokenHash],
  );
  if (rows[0]) {
    await sql("delete from reactions where message_id = $1", [id]);
    await sql("insert into deleted_messages (id) values ($1) on conflict do nothing", [id]);
  }
  return Boolean(rows[0]);
}
