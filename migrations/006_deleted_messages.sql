create table if not exists deleted_messages (
  id bigint primary key,
  deleted_at timestamptz not null default now()
);
create index if not exists deleted_messages_deleted_at_idx on deleted_messages (deleted_at desc);
