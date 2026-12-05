-- When a post's reactions last changed, so a screen can ask only for what moved.
alter table messages add column if not exists reacted_at timestamptz;
create index if not exists messages_reacted_at_idx on messages (reacted_at) where reacted_at is not null;
create index if not exists messages_created_at_idx on messages (created_at desc);
