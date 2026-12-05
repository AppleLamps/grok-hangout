-- Keep only the most recent holder of each name, then let the database refuse a second one.
delete from sessions s
using sessions o
where lower(s.username) = lower(o.username)
  and (o.last_seen > s.last_seen or (o.last_seen = s.last_seen and o.token_hash > s.token_hash));
create unique index if not exists sessions_username_key on sessions (lower(username));
drop index if exists sessions_username_idx;
