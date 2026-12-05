alter table rate_events add column if not exists subject text not null default '';

create index if not exists rate_events_kind_subject_created_idx on rate_events (kind, subject, created_at desc);
