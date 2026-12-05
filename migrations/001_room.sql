create table if not exists sessions (
  token_hash text primary key,
  username text not null,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);

create index if not exists sessions_last_seen_idx on sessions (last_seen desc);
create index if not exists sessions_username_idx on sessions (lower(username));

create table if not exists messages (
  id bigint generated always as identity primary key,
  token_hash text not null,
  username text not null,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists messages_token_created_idx on messages (token_hash, created_at desc);
