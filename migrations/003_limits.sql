create table if not exists revoked_sessions (
  session_id text primary key,
  revoked_at timestamptz not null default now()
);

create table if not exists rate_events (
  id bigint generated always as identity primary key,
  kind text not null,
  created_at timestamptz not null default now()
);

create index if not exists rate_events_kind_created_idx on rate_events (kind, created_at desc);
