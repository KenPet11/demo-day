-- Demo Day: tables. Everything lives in schema "app", which the API does not expose.
-- The only way in is the functions in schema "public" (002, 003). No student data is in this file.
create schema if not exists app;
revoke all on schema app from anon, authenticated;

create table app.settings (key text primary key, value text not null);

create table app.ventures (
  n int primary key,                          -- the number on the table card
  code text not null unique,                  -- the code printed in the card's QR
  round int not null check (round in (1, 2)), -- the round this venture demos in
  name text, builder text, partner_names text,
  objective text, job text, job_time text,
  pitch_video text, cx_url text, cx_text text,
  photo_path text, photo_url text,
  is_spare boolean not null default false,
  pitching boolean not null default false,
  pitch_order int,
  updated_at timestamptz not null default now()
);

create table app.people (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,                 -- the secret in a personal link
  role text not null check (role in ('student', 'guest', 'judge')),
  name text not null,
  name_key text generated always as (lower(regexp_replace(btrim(name), '\s+', ' ', 'g'))) stored,
  email text,
  venture_n int references app.ventures (n) on update cascade on delete set null,
  walk_round int check (walk_round in (1, 2)), -- null: walks both rounds
  present boolean not null default true,       -- judges: counted in the split
  source text not null default 'roster',       -- roster | door | sim
  created_at timestamptz not null default now()
);
create index people_name_key on app.people (name_key);

-- ventures a person may not back: their own and their partners'
create table app.blocked (
  person_id uuid not null references app.people (id) on delete cascade,
  venture_n int not null references app.ventures (n) on update cascade on delete cascade,
  primary key (person_id, venture_n)
);

create table app.rounds (
  round int primary key check (round in (1, 2, 3)),  -- 3 is the pitches (judges)
  label text not null,
  opens_at timestamptz,
  closes_at timestamptz
);
insert into app.rounds (round, label) values (1, 'Round one'), (2, 'Round two'), (3, 'Pitches');

create table app.investments (
  id bigint generated always as identity primary key,
  person_id uuid not null references app.people (id) on delete cascade,
  venture_n int not null references app.ventures (n) on update cascade,
  round int not null references app.rounds (round),
  amount bigint not null check (amount > 0),
  reason text not null,
  followup boolean not null default false,
  contact text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (person_id, venture_n)
);
create index investments_venture on app.investments (venture_n);

-- every change, kept: the record behind the count and each student's report
create table app.investment_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  action text not null,
  person_id uuid, venture_n int, round int, amount bigint,
  reason text, followup boolean, contact text
);

create table app.notes (
  id bigint generated always as identity primary key,
  person_id uuid not null references app.people (id) on delete cascade,
  venture_n int not null references app.ventures (n) on update cascade,
  body text not null,
  updated_at timestamptz not null default now(),
  unique (person_id, venture_n)
);

-- Row-level security on every table, with no policy: the API roles can read and write nothing directly.
alter table app.settings enable row level security;
alter table app.ventures enable row level security;
alter table app.people enable row level security;
alter table app.blocked enable row level security;
alter table app.rounds enable row level security;
alter table app.investments enable row level security;
alter table app.investment_log enable row level security;
alter table app.notes enable row level security;
revoke all on all tables in schema app from anon, authenticated;

-- pictures: a private bucket; the app only ever gets signed addresses, after the password
insert into storage.buckets (id, name, public) values ('faces', 'faces', false) on conflict (id) do nothing;
