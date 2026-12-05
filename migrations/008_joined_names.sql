-- Every name that has walked into the room, for the running tally.
create table if not exists joined_names (
  name_key text primary key,
  username text not null,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  joins int not null default 1
);
create index if not exists joined_names_last_at_idx on joined_names (last_at desc);
