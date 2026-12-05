alter table messages add column if not exists reply_to bigint;

alter table sessions add column if not exists typing_at timestamptz;

create table if not exists reactions (
  message_id bigint not null,
  token_hash text not null,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, token_hash, emoji)
);
