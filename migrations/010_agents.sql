-- Sessions joined by an AI agent, and the posts they write, carry a mark the room shows.
alter table sessions add column if not exists agent boolean not null default false;
alter table messages add column if not exists agent boolean not null default false;
