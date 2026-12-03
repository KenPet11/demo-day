-- demo-day (Supabase project iazhmaexqiumxxxkmtaz): the live schema, generated from the database catalog on 2026-12-03 18:45:48.03424+00.
-- Run on a fresh Supabase project (it has the anon, authenticated and service_role roles, pgcrypto and uuid-ossp in schema extensions).
-- Order: schema, tables, functions, keys and checks, foreign keys, indexes, row level security, policies, grants, comments, storage.
set check_function_bodies = false;
create schema if not exists app;

-- schema grants
revoke all on schema app from public, anon, authenticated, service_role;
grant USAGE on schema app to anon;
grant USAGE on schema app to service_role;

-- tables
create table app.blocked (
  person_id uuid not null,
  venture_n integer not null
);

create table app.cx_votes (
  person_id uuid not null,
  venture_n integer not null,
  updated_at timestamp with time zone default now() not null
);

create table app.investment_log (
  id bigint generated always as identity not null,
  at timestamp with time zone default now() not null,
  action text not null,
  person_id uuid,
  venture_n integer,
  round integer,
  amount bigint,
  reason text,
  followup boolean,
  contact text
);

create table app.investments (
  id bigint generated always as identity not null,
  person_id uuid not null,
  venture_n integer not null,
  round integer not null,
  amount bigint not null,
  reason text not null,
  followup boolean default false not null,
  contact text,
  created_at timestamp with time zone default now() not null,
  updated_at timestamp with time zone default now() not null
);

create table app.notes (
  id bigint generated always as identity not null,
  person_id uuid not null,
  venture_n integer not null,
  body text not null,
  updated_at timestamp with time zone default now() not null
);

create table app.people (
  id uuid default gen_random_uuid() not null,
  token text not null,
  role text not null,
  name text not null,
  name_key text generated always as (lower(regexp_replace(btrim(name), '\s+'::text, ' '::text, 'g'::text))) stored,
  email text,
  venture_n integer,
  walk_round integer,
  present boolean default true not null,
  source text default 'roster'::text not null,
  created_at timestamp with time zone default now() not null,
  photo_path text,
  photo_url text
);

create table app.rounds (
  round integer not null,
  label text not null,
  opens_at timestamp with time zone,
  closes_at timestamp with time zone
);

create table app.settings (
  key text not null,
  value text not null
);

create table app.ventures (
  n integer not null,
  code text not null,
  round integer not null,
  name text,
  builder text,
  partner_names text,
  objective text,
  job text,
  job_time text,
  pitch_video text,
  cx_url text,
  cx_text text,
  photo_path text,
  photo_url text,
  is_spare boolean default false not null,
  pitching boolean default false not null,
  pitch_order integer,
  updated_at timestamp with time zone default now() not null,
  feedback_only boolean default false not null,
  linkedin text,
  canvas jsonb,
  thumb_path text,
  thumb_url text,
  story jsonb,
  spark numeric,
  away boolean default false not null
);

-- functions (112)
CREATE OR REPLACE FUNCTION app.access(p_key text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k text := app.norm(p_key);
begin
  if k = '' or length(k) > 80 then return null; end if;
  if exists (select 1 from app.people where token = k) then return 'person'; end if;
  if exists (select 1 from app.ventures where code = k) then return 'venture'; end if;
  if exists (select 1 from app.settings where key = 'door_code' and value = k) then return 'door'; end if;
  if exists (select 1 from app.settings s where s.key = 'password_hash' and s.value = extensions.crypt(k, s.value)) then return 'password'; end if;
  return null;
end $function$
;

CREATE OR REPLACE FUNCTION app.account(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me app.people; inv jsonb; rs jsonb; bl jsonb;
begin
  select * into me from app.people where id = p_id;
  select coalesce(jsonb_agg(jsonb_build_object('venture', i.venture_n, 'round', i.round, 'amount', i.amount, 'reason', i.reason,
           'followup', i.followup, 'contact', i.contact, 'at', i.updated_at) order by i.updated_at desc), '[]'::jsonb)
    into inv from app.investments i where i.person_id = p_id;
  select jsonb_agg(jsonb_build_object('round', r.round, 'label', r.label, 'opens_at', r.opens_at, 'closes_at', r.closes_at,
           'open', app.is_open(r.round), 'money', m.money, 'spent', s.spent, 'left', m.money - s.spent,
           'top_cap', case when me.role = 'judge' then m.money else m.money / 2 end,
           'other_cap', case when me.role = 'judge' then m.money else m.money / 4 end) order by r.round)
    into rs
    from app.rounds r
    cross join lateral (select app.round_money(me.role, me.walk_round, me.present, r.round) as money) m
    cross join lateral (select coalesce(sum(i.amount), 0)::bigint as spent from app.investments i
                        where i.person_id = p_id and i.round = r.round) s;
  select coalesce(jsonb_agg(b.venture_n), '[]'::jsonb) into bl from app.blocked b where b.person_id = p_id;
  return jsonb_build_object('ok', true, 'now', now(),
    'person', jsonb_build_object('name', me.name, 'role', me.role, 'venture', me.venture_n, 'walk_round', me.walk_round,
                                 'has_email', me.email is not null),
    'rounds', rs, 'investments', inv, 'blocked', bl, 'cx', app.cx_json(p_id),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('venture', n.venture_n, 'body', n.body)), '[]'::jsonb)
              from app.notes n where n.person_id = p_id));
end $function$
;

CREATE OR REPLACE FUNCTION app.board(p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare st jsonb; pn int; pitch jsonb;
begin
  if app.access(p_key) is null and not app.is_host(p_key) then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  st := app.setting_json('stage');
  if st ? 'pitch' then
    pn := (st->'pitch'->>'n')::int;
    pitch := app.card(pn) || (st->'pitch') || jsonb_build_object(
      'objective', (select v.objective from app.ventures v where v.n = pn),
      'lead', (select coalesce(v.story->>'line', v.canvas->'lead'->>'text') from app.ventures v where v.n = pn),
      'thumb', (select v.thumb_url from app.ventures v where v.n = pn),
      'order', (select v.pitch_order from app.ventures v where v.n = pn),
      'of', (select count(*) from app.ventures v where v.pitching));
  end if;
  return jsonb_build_object('ok', true, 'now', now(),
    'scene', coalesce(st->>'scene', 'welcome'),
    'round', (st->>'round')::int,
    'rounds', app.rounds_json(),
    'ventures', (select count(*) from app.ventures v where v.name is not null),
    'lineup', app.lineup(),
    'pitch', pitch,
    'practice', app.practice_json(),
    'awards', app.prizes_json(false));
end $function$
;

CREATE OR REPLACE FUNCTION app.c(r jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select case when (r->>'ok')::boolean then 'ok' else r->>'code' end $function$
;

CREATE OR REPLACE FUNCTION app.card(p_n integer)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('n', v.n, 'name', v.name, 'builder', v.builder, 'photo', v.photo_url, 'round', v.round)
  from app.ventures v where v.n = p_n and v.name is not null
$function$
;

CREATE OR REPLACE FUNCTION app.claim(p_key text, p_person uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me app.people;
begin
  if app.access(p_key) is null then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  if app.link_only() then return app.err('link_only', 'Students come in through their own link. Ask Kendyl for yours.'); end if;
  select * into me from app.people where id = p_person and role = 'student';
  if not found then return app.err('who', 'We couldn''t find that name. Type it instead.'); end if;
  return jsonb_build_object('ok', true, 'token', me.token, 'person', app.person_json(me));
end $function$
;

CREATE OR REPLACE FUNCTION app.classmates_json()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'photo', p.photo_url) order by p.name), '[]'::jsonb)
    from app.people p
   where p.role = 'student' and p.venture_n is null and coalesce(p.source, '') <> 'sim' and p.photo_url is not null
$function$
;

CREATE OR REPLACE FUNCTION app.cx_json(p_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('state', app.cx_state(), 'vote', (select c.venture_n from app.cx_votes c where c.person_id = p_id))
$function$
;

CREATE OR REPLACE FUNCTION app.cx_leaders()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('n', t.n, 'votes', t.votes) order by t.n), '[]'::jsonb)
  from (select c.venture_n as n, count(*)::int as votes from app.cx_votes c group by c.venture_n) t
  where t.votes = (select max(q.k) from (select count(*) as k from app.cx_votes group by venture_n) q)
$function$
;

CREATE OR REPLACE FUNCTION app.cx_state()
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when (select closes_at is not null and closes_at <= now() from app.rounds where round = 2) then 'closed'
    when exists (select 1 from app.rounds where round in (1, 2) and opens_at is not null and opens_at <= now()) then 'open'
    else 'not_open' end
$function$
;

CREATE OR REPLACE FUNCTION app.cx_vote(p_token text, p_venture integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me app.people; st text := app.cx_state();
begin
  select * into me from app.people where token = app.norm(p_token);
  if not found then return app.err('who', 'We don''t recognise this link.'); end if;
  if st = 'not_open' then return app.err('not_open', 'Voting opens when round one starts.'); end if;
  if st = 'closed' then return app.err('locked', 'Voting closed when round two locked.'); end if;
  if p_venture is null then
    delete from app.cx_votes where person_id = me.id;
    return app.account(me.id);
  end if;
  if not exists (select 1 from app.ventures v where v.n = p_venture and v.name is not null) then
    return app.err('no_venture', 'That venture isn''t on the floor.');
  end if;
  if app.feedback_only(p_venture) then return app.err('not_eligible', 'This venture takes feedback, not votes.'); end if;
  if exists (select 1 from app.blocked b where b.person_id = me.id and b.venture_n = p_venture) then
    return app.err('own', 'Not your own venture, and not your partner''s.');
  end if;
  insert into app.cx_votes (person_id, venture_n) values (me.id, p_venture)
    on conflict (person_id) do update set venture_n = excluded.venture_n, updated_at = now();
  return app.account(me.id);
end $function$
;

CREATE OR REPLACE FUNCTION app.enter(p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k text := app.norm(p_key); kind text; me app.people; vn int;
begin
  kind := app.access(k);
  if kind is null then return app.err('no_entry', 'That doesn''t open Demo Day. Check the password, or scan a table card.'); end if;
  if kind = 'person' then
    select * into me from app.people where token = k;
    return jsonb_build_object('ok', true, 'kind', kind, 'person', app.person_json(me));
  elsif kind = 'venture' then
    select n into vn from app.ventures where code = k;
    return jsonb_build_object('ok', true, 'kind', kind, 'venture', vn);
  end if;
  return jsonb_build_object('ok', true, 'kind', kind);
end $function$
;

CREATE OR REPLACE FUNCTION app.err(p_code text, p_message text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('ok', false, 'code', p_code, 'message', p_message)
$function$
;

CREATE OR REPLACE FUNCTION app.feedback(p_token text, p_venture integer, p_body text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me app.people; body text := left(btrim(coalesce(p_body, '')), 2000); words int;
begin
  select * into me from app.people where token = app.norm(p_token);
  if not found then return app.err('who', 'We don''t recognise this link.'); end if;
  if not exists (select 1 from app.ventures v where v.n = p_venture and v.name is not null and v.feedback_only) then
    return app.err('no_venture', 'That venture isn''t on the floor.');
  end if;
  if exists (select 1 from app.blocked b where b.person_id = me.id and b.venture_n = p_venture) then
    return app.err('own', 'Not your own venture, and not your partner''s.');
  end if;
  if body = '' then
    delete from app.notes where person_id = me.id and venture_n = p_venture;
  else
    select count(*) into words from regexp_split_to_table(body, '\s+') w where w ~ '[[:alnum:]]';
    if words < 3 then return app.err('reason', 'Say it in at least three words. It''s the feedback the builder gets.'); end if;
    insert into app.notes (person_id, venture_n, body) values (me.id, p_venture, body)
      on conflict (person_id, venture_n) do update set body = excluded.body, updated_at = now();
  end if;
  return app.account(me.id);
end $function$
;

CREATE OR REPLACE FUNCTION app.feedback_only(p_n integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select v.feedback_only from app.ventures v where v.n = p_n), false)
$function$
;

CREATE OR REPLACE FUNCTION app.guide(p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if app.access(p_key) is null then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  return jsonb_build_object('ok', true, 'now', now(),
    'updated_at', (select max(updated_at) from app.ventures),
    'rounds', app.rounds_json(),
    'students_by_link', app.link_only(),
    'classmates', app.classmates_json(),
    'spark_class', nullif(app.setting_json('spark_class'), '{}'::jsonb),
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'code', v.code, 'round', v.round, 'name', v.name,
        'builder', v.builder, 'partners', v.partner_names, 'objective', v.objective, 'job', v.job, 'job_time', v.job_time,
        'video', v.pitch_video, 'cx_url', v.cx_url, 'cx_text', v.cx_text, 'photo', v.photo_url,
        'pitching', v.pitching, 'pitch_order', v.pitch_order, 'feedback_only', v.feedback_only, 'away', v.away,
        'linkedin', v.linkedin, 'canvas', v.canvas, 'thumb', v.thumb_url, 'story', v.story, 'spark', v.spark) order by v.n), '[]'::jsonb)
      from app.ventures v where not (v.is_spare and v.name is null)));
end $function$
;

CREATE OR REPLACE FUNCTION app.host_away(p_host text, p_n integer, p_on boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v app.ventures;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  select * into v from app.ventures where n = p_n and name is not null;
  if not found then return app.err('no_venture', 'That venture isn''t on the floor.'); end if;
  if coalesce(p_on, false) then
    if v.away then return jsonb_build_object('ok', true, 'n', p_n, 'away', true); end if;
    if v.feedback_only then return app.err('feedback_only', 'That venture already takes feedback, not money.'); end if;
    if exists (select 1 from app.investments i where i.venture_n = p_n) or exists (select 1 from app.cx_votes c where c.venture_n = p_n) then
      return app.err('has_money', 'Money or votes are already on that venture, so it stays open.');
    end if;
    update app.ventures set away = true, feedback_only = true, pitching = false, pitch_order = null where n = p_n;
  else
    if not v.away then return jsonb_build_object('ok', true, 'n', p_n, 'away', false); end if;
    update app.ventures set away = false, feedback_only = false where n = p_n;
  end if;
  return jsonb_build_object('ok', true, 'n', p_n, 'away', coalesce(p_on, false));
end $function$
;

CREATE OR REPLACE FUNCTION app.host_feedback_only(p_host text, p_n integer, p_on boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_on and exists (select 1 from app.investments i where i.venture_n = p_n) then
    return app.err('has_money', 'Money is already on that venture. Clear it first.');
  end if;
  update app.ventures set feedback_only = coalesce(p_on, false),
         pitching = case when p_on then false else pitching end, pitch_order = case when p_on then null else pitch_order end
   where n = p_n and name is not null;
  if not found then return app.err('no_venture', 'That venture isn''t on the floor.'); end if;
  return jsonb_build_object('ok', true, 'n', p_n, 'feedback_only', coalesce(p_on, false));
end $function$
;

CREATE OR REPLACE FUNCTION app.host_guide(p_host text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true, 'now', now(),
    'updated_at', (select max(updated_at) from app.ventures),
    'rounds', app.rounds_json(),
    'students_by_link', app.link_only(),
    'classmates', app.classmates_json(),
    'spark_class', nullif(app.setting_json('spark_class'), '{}'::jsonb),
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'code', v.code, 'round', v.round, 'name', v.name,
        'builder', v.builder, 'partners', v.partner_names, 'objective', v.objective, 'job', v.job, 'job_time', v.job_time,
        'video', v.pitch_video, 'cx_url', v.cx_url, 'cx_text', v.cx_text, 'photo', v.photo_url,
        'pitching', v.pitching, 'pitch_order', v.pitch_order, 'feedback_only', v.feedback_only, 'away', v.away,
        'linkedin', v.linkedin, 'canvas', v.canvas, 'thumb', v.thumb_url, 'story', v.story, 'spark', v.spark) order by v.n), '[]'::jsonb)
      from app.ventures v where not (v.is_spare and v.name is null)));
end $function$
;

CREATE OR REPLACE FUNCTION app.host_judge(p_host text, p_name text, p_new_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare nm text := btrim(regexp_replace(coalesce(p_new_name, ''), '\s+', ' ', 'g'));
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if length(nm) < 2 or length(nm) > 80 or nm !~ '[[:alpha:]]' then return app.err('name', 'Type the judge''s name.'); end if;
  begin
    update app.people set name = nm where role = 'judge' and name_key = lower(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')));
    if not found then return app.err('who', 'No judge by that name.'); end if;
  exception when unique_violation then
    return app.err('taken', 'Someone else already has that name.');
  end;
  return jsonb_build_object('ok', true, 'name', nm);
end $function$
;

CREATE OR REPLACE FUNCTION app.host_ledger(p_host text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true,
    'bets', (select coalesce(jsonb_agg(jsonb_build_object('venture', i.venture_n, 'venture_name', v.name, 'round', i.round,
          'amount', i.amount, 'reason', i.reason, 'followup', i.followup, 'contact', coalesce(i.contact, p.email),
          'who', p.name, 'role', p.role, 'at', i.updated_at) order by i.venture_n, i.updated_at), '[]'::jsonb)
      from app.investments i join app.people p on p.id = i.person_id join app.ventures v on v.n = i.venture_n),
    'guests', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'at', created_at) order by created_at), '[]'::jsonb)
      from app.people where role = 'guest'),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('venture', n.venture_n, 'who', p.name, 'body', n.body)), '[]'::jsonb)
      from app.notes n join app.people p on p.id = n.person_id));
end $function$
;

CREATE OR REPLACE FUNCTION app.host_link_only(p_host text, p_on boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_on is true then
    insert into app.settings (key, value) values ('students_by_link', 'on') on conflict (key) do update set value = 'on';
  elsif p_on is false then
    delete from app.settings where key = 'students_by_link';
  end if;
  return jsonb_build_object('ok', true, 'students_by_link', app.link_only());
end $function$
;

CREATE OR REPLACE FUNCTION app.host_mark_sim(p_host text, p_tokens text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k int;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  update app.people set source = 'sim' where token = any (p_tokens) and token like 'sim-%' and name like 'sim-%';
  get diagnostics k = row_count;
  return jsonb_build_object('ok', true, 'marked', k);
end $function$
;

CREATE OR REPLACE FUNCTION app.host_ok(p_host text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select app.is_host(p_host) $function$
;

CREATE OR REPLACE FUNCTION app.host_people(p_host text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true, 'people',
    (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'role', p.role, 'token', p.token, 'venture', p.venture_n,
        'walk_round', p.walk_round, 'present', p.present, 'source', p.source,
        'bets', (select count(*) from app.investments i where i.person_id = p.id)) order by p.role, p.name), '[]'::jsonb)
     from app.people p));
end $function$
;

CREATE OR REPLACE FUNCTION app.host_person_photo(p_host text, p_token text, p_path text, p_url text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k int;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  -- only a student with no venture of their own: a builder's picture belongs to their venture
  update app.people set photo_path = nullif(btrim(coalesce(p_path, '')), ''), photo_url = nullif(btrim(coalesce(p_url, '')), '')
   where token = p_token and role = 'student' and venture_n is null and coalesce(source, '') <> 'sim';
  get diagnostics k = row_count;
  if k = 0 then return app.err('who', 'No classmate without a venture has that link.'); end if;
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION app.host_photo(p_host text, p_code text, p_path text, p_url text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  update app.ventures set photo_path = p_path, photo_url = p_url where code = lower(p_code);
  if not found then return app.err('no_venture', 'No venture with that code.'); end if;
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION app.host_picks(p_host text, p_ns integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare ns int[] := coalesce(p_ns, '{}'); bad text;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if coalesce(array_length(ns, 1), 0) > 4 then return app.err('picks', 'Up to four picks.'); end if;
  if (select count(distinct u.x) from unnest(ns) as u (x)) <> coalesce(array_length(ns, 1), 0) then return app.err('picks', 'That venture is already picked.'); end if;
  -- the alias is u (x), never n: an unqualified n inside would be the venture's own column, and every number would pass
  if exists (select 1 from unnest(ns) as u (x) where not exists (select 1 from app.ventures v where v.n = u.x and v.name is not null)) then
    return app.err('no_venture', 'That venture isn''t on the floor.');
  end if;
  select string_agg(v.name, ', ' order by v.n) into bad from app.ventures v where v.feedback_only and v.n = any (ns);
  if bad is not null then return app.err('not_eligible', bad || ' takes feedback, not money, and is not in the final pitches.'); end if;
  if coalesce(array_length(ns, 1), 0) = 0 then
    delete from app.settings where key = 'picks';
  else
    perform app.set_json('picks', to_jsonb(ns));
  end if;
  return jsonb_build_object('ok', true, 'picks', to_jsonb(app.picks()));
end $function$
;

CREATE OR REPLACE FUNCTION app.host_pitch(p_host text, p_n integer, p_phase text, p_minutes numeric DEFAULT 3)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare st jsonb; opened boolean := false;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_phase = 'off' then
    st := app.setting_json('stage') - 'pitch';
    if st->>'scene' = 'pitch' then st := st || jsonb_build_object('scene', 'lineup'); end if;
    perform app.set_json('stage', st);
    return jsonb_build_object('ok', true, 'now', now(), 'stage', st);
  end if;
  if p_phase not in ('up', 'pitch', 'questions') then return app.err('phase', 'up, pitch, questions or off.'); end if;
  if not exists (select 1 from app.ventures v where v.n = p_n and v.pitching and v.name is not null) then
    return app.err('not_pitching', 'That venture is not on the pitch list.');
  end if;
  if p_phase <> 'up' and (p_minutes is null or p_minutes <= 0 or p_minutes > 30) then return app.err('minutes', 'Up to 30 minutes.'); end if;
  st := app.stage_set(jsonb_build_object('scene', 'pitch', 'pitch',
          jsonb_build_object('n', p_n, 'phase', p_phase)
          || case when p_phase = 'up' then '{}'::jsonb
                  else jsonb_build_object('ends_at', now() + make_interval(secs => (p_minutes * 60)::double precision), 'minutes', p_minutes) end));
  if p_phase = 'pitch' then
    update app.rounds set opens_at = now(), closes_at = null where round = 3 and opens_at is null;
    opened := found;
  end if;
  return jsonb_build_object('ok', true, 'now', now(), 'stage', st, 'judges_opened', opened);
end $function$
;

CREATE OR REPLACE FUNCTION app.host_pitching(p_host text, p_ns integer[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare bad text;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  select string_agg(v.name, ', ' order by v.n) into bad from app.ventures v where v.feedback_only and v.n = any (coalesce(p_ns, '{}'));
  if bad is not null then return app.err('not_eligible', bad || ' takes feedback, not money, and is not in the final pitches.'); end if;
  update app.ventures set pitching = false, pitch_order = null where pitching;
  update app.ventures v set pitching = true, pitch_order = o.ord
    from unnest(coalesce(p_ns, '{}')) with ordinality as o (n, ord) where v.n = o.n and v.name is not null;
  return jsonb_build_object('ok', true, 'pitching',
    (select coalesce(jsonb_agg(n order by pitch_order), '[]'::jsonb) from app.ventures where pitching));
end $function$
;

CREATE OR REPLACE FUNCTION app.host_practice(p_host text, p_action text, p_venture integer DEFAULT NULL::integer, p_amount bigint DEFAULT NULL::bigint, p_reason text DEFAULT NULL::text, p_who text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare reason text := btrim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g')); words int;
        who text := left(btrim(regexp_replace(coalesce(p_who, ''), '\s+', ' ', 'g')), 40);
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_action = 'on' then
    if not exists (select 1 from app.settings where key = 'practice') then perform app.set_json('practice', '{"on": true}'::jsonb); end if;
    perform app.stage_set(jsonb_build_object('scene', 'practice'));
  elsif p_action = 'off' then
    delete from app.settings where key = 'practice';
    if app.setting_json('stage')->>'scene' = 'practice' then perform app.stage_set(jsonb_build_object('scene', 'welcome')); end if;
  elsif p_action = 'clear' then
    update app.settings set value = '{"on": true}' where key = 'practice';
  elsif p_action = 'bet' then
    if not exists (select 1 from app.settings where key = 'practice') then
      return app.err('practice_off', 'Practice is off. Start it on the host screen first.');
    end if;
    if not exists (select 1 from app.ventures v where v.n = p_venture and v.name is not null) then
      return app.err('no_venture', 'That venture isn''t on the floor.');
    end if;
    if p_amount is null or p_amount <= 0 then return app.err('amount', 'Type an amount.'); end if;
    if p_amount > 250000 then
      return app.err('cap_half', 'One venture can take at most half of your round.') || jsonb_build_object('cap', 250000);
    end if;
    select count(*) into words from regexp_split_to_table(reason, ' ') w where w ~ '[[:alnum:]]';
    if words < 3 then return app.err('reason', 'Say why, in at least three words. It''s the feedback the builder gets.'); end if;
    perform app.set_json('practice', jsonb_build_object('on', true, 'bet', jsonb_build_object('n', p_venture, 'amount', p_amount,
      'reason', left(reason, 600), 'who', coalesce(nullif(who, ''), 'Kendyl'), 'at', now())));
    perform app.stage_set(jsonb_build_object('scene', 'practice'));
  else
    return app.err('action', 'on, bet, clear or off.');
  end if;
  return jsonb_build_object('ok', true, 'now', now(), 'practice', app.practice_json());
end $function$
;

CREATE OR REPLACE FUNCTION app.host_present(p_host text, p_name text, p_present boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  update app.people set present = p_present where role = 'judge' and name_key = lower(btrim(p_name));
  if not found then return app.err('who', 'No judge by that name.'); end if;
  return jsonb_build_object('ok', true, 'judges',
    (select jsonb_agg(jsonb_build_object('name', name, 'present', present,
              'share', app.round_money(role, walk_round, present, 3)) order by name) from app.people where role = 'judge'));
end $function$
;

CREATE OR REPLACE FUNCTION app.host_prize(p_host text, p_prize text, p_action text, p_winners jsonb DEFAULT NULL::jsonb, p_detail text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pz jsonb := app.setting_json('prizes'); me jsonb; w jsonb := '[]'::jsonb; e jsonb; nm text; k int;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_action = 'title' then
    pz := pz - 'current';
  elsif p_action = 'all' then
    pz := pz || jsonb_build_object('current', 'all');
  else
    if p_prize is null or p_prize not in ('cx', 'spark', 'judgment') then return app.err('prize', 'cx, spark or judgment.'); end if;
    me := coalesce(pz->p_prize, '{}'::jsonb);
    if p_action = 'set' then
      if p_prize = 'judgment' then return app.err('prize', 'The app counts this one. Nobody enters it.'); end if;
      if jsonb_typeof(coalesce(p_winners, '[]'::jsonb)) <> 'array' then return app.err('winners', 'Up to four winners.'); end if;
      if jsonb_array_length(coalesce(p_winners, '[]'::jsonb)) > 4 then return app.err('winners', 'Up to four winners.'); end if;
      for e in select * from jsonb_array_elements(coalesce(p_winners, '[]'::jsonb)) loop
        if e ? 'n' then
          if not exists (select 1 from app.ventures v where v.n = (e->>'n')::int and v.name is not null) then
            return app.err('no_venture', 'That venture isn''t on the floor.');
          end if;
          w := w || jsonb_build_array(jsonb_build_object('n', (e->>'n')::int));
        else
          nm := left(btrim(regexp_replace(coalesce(e->>'name', ''), '\s+', ' ', 'g')), 80);
          if length(nm) < 2 then return app.err('winners', 'Type the winner''s name.'); end if;
          w := w || jsonb_build_array(jsonb_build_object('name', nm));
        end if;
      end loop;
      me := (me - 'by') || jsonb_build_object('winners', w, 'detail', left(btrim(coalesce(p_detail, '')), 60));
      if jsonb_array_length(w) > 0 then me := me || jsonb_build_object('by', 'hand'); end if;
    elsif p_action in ('name', 'reveal') then
      if p_prize = 'cx' and coalesce(me->>'by', '') <> 'hand' then
        w := app.cx_leaders();
        if jsonb_array_length(w) > 4 then w := (select jsonb_agg(s.x) from (select x from jsonb_array_elements(w) x limit 4) s); end if;
        if jsonb_array_length(w) > 0 then
          k := (w->0->>'votes')::int;
          me := me || jsonb_build_object('winners', (select jsonb_agg(jsonb_build_object('n', (x->>'n')::int)) from jsonb_array_elements(w) x),
                                         'detail', k::text || case when k = 1 then ' vote' else ' votes' end, 'by', 'count');
        elsif p_action = 'reveal' then
          return app.err('no_winner', 'Nobody has voted in the app. Enter the winner first.');
        end if;
      end if;
      if p_action = 'name' then
        me := me || jsonb_build_object('status', 'named');
        if p_prize = 'judgment' then me := me - 'winners'; end if;
      else
        if p_prize = 'judgment' then
          if exists (select 1 from app.rounds r where app.is_open(r.round)) then
            return app.err('still_open', 'A round is still open. Lock it first: the count is not final.');
          end if;
          select coalesce(jsonb_agg(jsonb_build_object('n', t.n, 'total', t.total, 'room', t.room, 'judges', t.judges, 'backers', t.backers) order by t.n), '[]'::jsonb)
            into w
            from (select v.n, sum(i.amount)::bigint as total,
                         coalesce(sum(i.amount) filter (where i.round in (1, 2)), 0)::bigint as room,
                         coalesce(sum(i.amount) filter (where i.round = 3), 0)::bigint as judges,
                         count(*)::int as backers
                    from app.ventures v join app.investments i on i.venture_n = v.n
                   where v.name is not null group by v.n) t
           where t.total = (select max(q.s) from (select sum(i2.amount) as s from app.investments i2 group by i2.venture_n) q);
          if jsonb_array_length(w) = 0 then return app.err('no_money', 'No money has been placed.'); end if;
          me := me || jsonb_build_object('winners', w, 'detail', '');
        elsif jsonb_array_length(coalesce(me->'winners', '[]'::jsonb)) = 0 then
          return app.err('no_winner', 'Enter the winner first.');
        end if;
        me := me || jsonb_build_object('status', 'revealed');
      end if;
      pz := pz || jsonb_build_object('current', p_prize);
    elsif p_action = 'hide' then
      me := me || jsonb_build_object('status', 'hidden');
      if p_prize = 'judgment' then me := me - 'winners'; end if;
      if pz->>'current' = p_prize then pz := pz - 'current'; end if;
    else
      return app.err('action', 'set, name, reveal, hide, all or title.');
    end if;
    pz := pz || jsonb_build_object(p_prize, me);
  end if;
  perform app.set_json('prizes', pz);
  if p_action in ('name', 'reveal', 'all', 'title') then perform app.stage_set(jsonb_build_object('scene', 'awards')); end if;
  return jsonb_build_object('ok', true, 'prizes', app.prizes_json(true));
end $function$
;

CREATE OR REPLACE FUNCTION app.host_propose(p_host text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pk int[]; top jsonb; top_ns int[]; cut bigint; tied jsonb; r2 app.rounds;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  select coalesce(array_agg(p.n order by p.ord), '{}'::int[]) into pk
    from unnest(app.picks()) with ordinality as p (n, ord)
    join app.ventures v on v.n = p.n and v.name is not null and not v.feedback_only;
  with room as (
    select v.n, sum(i.amount)::bigint as room, count(*)::int as backers
      from app.ventures v join app.investments i on i.venture_n = v.n and i.round in (1, 2)
     where v.name is not null and not v.feedback_only and not (v.n = any (pk))
     group by v.n having sum(i.amount) > 0
  ), ranked as (
    select r.*, row_number() over (order by r.room desc, r.backers desc, r.n) as place from room r
  )
  select coalesce(jsonb_agg(jsonb_build_object('n', n, 'room', room, 'backers', backers) order by place) filter (where place <= 4), '[]'::jsonb),
         coalesce(array_agg(n order by place) filter (where place <= 4), '{}'::int[]),
         min(room) filter (where place <= 4)
    into top, top_ns, cut from ranked;
  select coalesce(jsonb_agg(t.n order by t.n), '[]'::jsonb) into tied
    from (select v.n from app.ventures v join app.investments i on i.venture_n = v.n and i.round in (1, 2)
           where v.name is not null and not v.feedback_only and not (v.n = any (pk)) and not (v.n = any (top_ns))
           group by v.n having sum(i.amount) = cut) t;
  select * into r2 from app.rounds where round = 2;
  return jsonb_build_object('ok', true, 'now', now(),
    'picks', to_jsonb(pk), 'top', top, 'tied', tied,
    'list', (select coalesce(jsonb_agg(x.n order by random()), '[]'::jsonb) from unnest(pk || top_ns) as x (n)),
    'round_two_locked', (r2.opens_at is not null and r2.closes_at is not null and r2.closes_at <= now()));
end $function$
;

CREATE OR REPLACE FUNCTION app.host_round(p_host text, p_round integer, p_action text, p_minutes numeric DEFAULT 22)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_round not in (1, 2, 3) then return app.err('round', 'No such round.'); end if;
  if p_action = 'start' then
    update app.rounds set opens_at = now(),
           closes_at = case when p_minutes is null then null else now() + make_interval(secs => (p_minutes * 60)::double precision) end
     where round = p_round;
    if p_round in (1, 2) then perform app.stage_set(jsonb_build_object('scene', 'round', 'round', p_round)); end if;
  elsif p_action = 'stop' then
    update app.rounds set closes_at = now() where round = p_round and opens_at is not null;
  elsif p_action = 'extend' then
    update app.rounds set closes_at = greatest(coalesce(closes_at, now()), now()) + make_interval(secs => (coalesce(p_minutes, 1) * 60)::double precision)
     where round = p_round and opens_at is not null;
  elsif p_action = 'reset' then
    update app.rounds set opens_at = null, closes_at = null where round = p_round;
  else
    return app.err('action', 'start, stop, extend or reset.');
  end if;
  return jsonb_build_object('ok', true, 'now', now(), 'rounds', app.rounds_json());
end $function$
;

CREATE OR REPLACE FUNCTION app.host_seed(p_host text, p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare x jsonb; pid uuid; vn int; nv int := 0; np int := 0;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p ? 'password' then
    insert into app.settings (key, value) values ('password_hash', extensions.crypt(lower(btrim(p->>'password')), extensions.gen_salt('bf', 6)))
      on conflict (key) do update set value = excluded.value;
  end if;
  if p ? 'door_code' then
    insert into app.settings (key, value) values ('door_code', lower(btrim(p->>'door_code')))
      on conflict (key) do update set value = excluded.value;
  end if;
  if p ? 'spark_class' then
    if jsonb_typeof(p->'spark_class') = 'object' and jsonb_typeof(p->'spark_class'->'low') = 'number'
       and jsonb_typeof(p->'spark_class'->'high') = 'number' and jsonb_typeof(p->'spark_class'->'median') = 'number' then
      perform app.set_json('spark_class', jsonb_build_object('low', p->'spark_class'->'low', 'high', p->'spark_class'->'high', 'median', p->'spark_class'->'median'));
    else
      delete from app.settings where key = 'spark_class';
    end if;
  end if;
  update app.ventures v set n = -1000 - v.n
    from jsonb_array_elements(coalesce(p->'ventures', '[]'::jsonb)) e
   where v.code = lower(e->>'code') and v.n <> (e->>'n')::int;
  for x in select * from jsonb_array_elements(coalesce(p->'ventures', '[]'::jsonb)) loop
    insert into app.ventures as v (n, code, round, name, builder, partner_names, objective, job, job_time, pitch_video, cx_url, cx_text, is_spare, linkedin, canvas, story, spark)
    values ((x->>'n')::int, lower(x->>'code'), (x->>'round')::int, x->>'name', x->>'builder', x->>'partner_names', x->>'objective',
            x->>'job', x->>'job_time', x->>'pitch_video', x->>'cx_url', x->>'cx_text', coalesce((x->>'is_spare')::boolean, false), nullif(btrim(x->>'linkedin'), ''), case when jsonb_typeof(x->'canvas') = 'object' then x->'canvas' end,
            case when jsonb_typeof(x->'story') = 'object' then (x->'story') - 'src' - 'github' - 'source_commit' end,
            case when jsonb_typeof(x->'spark') = 'number' then (x->>'spark')::numeric end)
    on conflict (code) do update
      set n = excluded.n, round = excluded.round, name = excluded.name, builder = excluded.builder,
          partner_names = excluded.partner_names, objective = excluded.objective, job = excluded.job,
          job_time = excluded.job_time, pitch_video = excluded.pitch_video, cx_url = excluded.cx_url,
          cx_text = excluded.cx_text, is_spare = excluded.is_spare, linkedin = excluded.linkedin, canvas = excluded.canvas, story = excluded.story, spark = excluded.spark, updated_at = now()
      where (v.n, v.round, v.name, v.builder, v.partner_names, v.objective, v.job, v.job_time, v.pitch_video, v.cx_url, v.cx_text, v.is_spare, v.linkedin, v.canvas, v.story, v.spark)
            is distinct from
            (excluded.n, excluded.round, excluded.name, excluded.builder, excluded.partner_names, excluded.objective, excluded.job,
             excluded.job_time, excluded.pitch_video, excluded.cx_url, excluded.cx_text, excluded.is_spare, excluded.linkedin, excluded.canvas, excluded.story, excluded.spark);
    nv := nv + 1;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p->'people', '[]'::jsonb)) loop
    select n into vn from app.ventures where code = lower(x->>'venture_code');
    insert into app.people (token, role, name, email, venture_n, walk_round, source)
    values (lower(x->>'token'), x->>'role', x->>'name', nullif(x->>'email', ''), vn, (x->>'walk_round')::int, 'roster')
    on conflict (token) do update
      set role = excluded.role, name = excluded.name, email = excluded.email,
          venture_n = excluded.venture_n, walk_round = excluded.walk_round
    returning id into pid;
    delete from app.blocked where person_id = pid;
    insert into app.blocked (person_id, venture_n)
      select pid, v.n from app.ventures v
       where v.code in (select lower(c) from jsonb_array_elements_text(coalesce(x->'blocked_codes', '[]'::jsonb)) c);
    np := np + 1;
  end loop;
  return jsonb_build_object('ok', true, 'ventures', nv, 'people', np);
end $function$
;

CREATE OR REPLACE FUNCTION app.host_stage(p_host text, p_scene text, p_round integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rnd int := coalesce(p_round, (app.setting_json('stage')->>'round')::int);
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_scene = 'reset' then
    delete from app.settings where key in ('stage', 'practice', 'prizes');
    return jsonb_build_object('ok', true, 'stage', '{}'::jsonb);
  end if;
  if p_scene not in ('welcome', 'round', 'lineup', 'awards') then return app.err('scene', 'welcome, round, lineup or awards.'); end if;
  if p_scene = 'round' and (rnd is null or rnd not in (1, 2)) then return app.err('round', 'Round one or round two.'); end if;
  return jsonb_build_object('ok', true, 'stage',
    app.stage_set(jsonb_build_object('scene', p_scene) || case when p_scene = 'round' then jsonb_build_object('round', rnd) else '{}'::jsonb end));
end $function$
;

CREATE OR REPLACE FUNCTION app.host_state(p_host text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true, 'now', now(), 'rounds', app.rounds_json(),
    'stage', app.setting_json('stage'),
    'practice', app.practice_json(),
    'prizes', app.prizes_json(true),
    'picks', to_jsonb(app.picks()),
    'cx', jsonb_build_object('state', app.cx_state(), 'voted', (select count(*) from app.cx_votes),
            'top', (select coalesce(jsonb_agg(jsonb_build_object('n', t.n, 'votes', t.votes) order by t.votes desc, t.n), '[]'::jsonb)
                    from (select c.venture_n as n, count(*)::int as votes from app.cx_votes c group by c.venture_n order by 2 desc, 1 limit 5) t)),
    'judges', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'present', p.present,
                 'share', app.round_money(p.role, p.walk_round, p.present, 3),
                 'placed', (select coalesce(sum(i.amount), 0)::bigint from app.investments i where i.person_id = p.id)) order by p.name), '[]'::jsonb)
               from app.people p where p.role = 'judge'),
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'name', v.name, 'builder', v.builder, 'round', v.round,
                 'photo', v.photo_url, 'pitching', v.pitching, 'pitch_order', v.pitch_order, 'feedback_only', v.feedback_only, 'away', v.away) order by v.n), '[]'::jsonb)
               from app.ventures v where v.name is not null),
    'classmates', (select coalesce(jsonb_agg(p.name order by p.name), '[]'::jsonb)
                   from app.people p where p.role = 'student' and p.venture_n is null and p.source = 'roster'),
    'counts', jsonb_build_object(
      'students', (select count(*) from app.people where role = 'student'),
      'guests', (select count(*) from app.people where role = 'guest'),
      'backers', (select count(distinct person_id) from app.investments),
      'bets', (select count(*) from app.investments),
      'placed', (select coalesce(sum(amount), 0)::bigint from app.investments)),
    'students_by_link', app.link_only());
end $function$
;

CREATE OR REPLACE FUNCTION app.host_thumb(p_host text, p_code text, p_path text, p_url text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  update app.ventures set thumb_path = nullif(p_path, ''), thumb_url = nullif(p_url, '') where code = lower(p_code);
  if not found then return app.err('no_venture', 'No venture with that code.'); end if;
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION app.host_totals(p_host text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true, 'now', now(), 'rounds', app.rounds_json(),
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'name', v.name, 'builder', v.builder, 'round', v.round,
          'pitching', v.pitching, 'feedback_only', v.feedback_only, 'room', t.room, 'judges', t.judges, 'total', t.room + t.judges, 'backers', t.backers,
          'votes', (select count(*)::int from app.cx_votes c where c.venture_n = v.n))
          order by t.room + t.judges desc, v.n), '[]'::jsonb)
      from app.ventures v
      cross join lateral (select coalesce(sum(i.amount) filter (where i.round in (1, 2)), 0)::bigint as room,
                                 coalesce(sum(i.amount) filter (where i.round = 3), 0)::bigint as judges,
                                 count(*)::int as backers
                          from app.investments i where i.venture_n = v.n) t
      where v.name is not null),
    'people', (select jsonb_build_object('students', count(*) filter (where role = 'student'),
                 'guests', count(*) filter (where role = 'guest'), 'judges', count(*) filter (where role = 'judge'),
                 'invested', (select count(distinct person_id) from app.investments),
                 'voted', (select count(*) from app.cx_votes)) from app.people));
end $function$
;

CREATE OR REPLACE FUNCTION app.host_wipe(p_host text, p_what text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k int;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_what not in ('sim', 'door', 'bets', 'log') then return app.err('what', 'sim, door, bets or log.'); end if;
  if p_what = 'log' then
    if exists (select 1 from app.investments) then
      return app.err('bets_stand', 'The record is kept while any bet stands. Clear the rehearsal bets first.');
    end if;
    delete from app.investment_log where true;
    get diagnostics k = row_count;
    return jsonb_build_object('ok', true, 'removed', k);
  end if;
  insert into app.investment_log (action, person_id, venture_n, round, amount, reason, followup, contact)
    select 'wiped:' || p_what, i.person_id, i.venture_n, i.round, i.amount, i.reason, i.followup, i.contact
      from app.investments i join app.people p on p.id = i.person_id
     where p_what = 'bets' or (p_what = 'sim' and p.source = 'sim') or (p_what = 'door' and p.source in ('door', 'sim'));
  if p_what = 'sim' then delete from app.people where source = 'sim';
  elsif p_what = 'door' then delete from app.people where source in ('door', 'sim');
  else delete from app.investments where true; delete from app.notes where true; delete from app.cx_votes where true;
  end if;
  get diagnostics k = row_count;
  return jsonb_build_object('ok', true, 'removed', k);
end $function$
;

CREATE OR REPLACE FUNCTION app.invest(p_token text, p_venture integer, p_amount bigint, p_reason text DEFAULT ''::text, p_followup boolean DEFAULT false, p_contact text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me app.people; v app.ventures; rnd int; money bigint; others bigint[]; total bigint; over_quarter int;
        reason text := btrim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g')); words int;
        contact text := nullif(left(btrim(coalesce(p_contact, '')), 120), ''); had boolean;
begin
  select * into me from app.people where token = app.norm(p_token) for update;
  if not found then return app.err('who', 'We don''t recognise this link.'); end if;
  select * into v from app.ventures where n = p_venture;
  if not found or v.name is null then return app.err('no_venture', 'That venture isn''t on the floor.'); end if;
  if exists (select 1 from app.blocked b where b.person_id = me.id and b.venture_n = v.n) then
    return app.err('own', 'Not your own venture, and not your partner''s. Back someone else.');
  end if;
  if me.role = 'judge' then
    rnd := 3;
    if not v.pitching then return app.err('not_pitching', 'Judges back the ventures that pitch.'); end if;
  else
    rnd := v.round;
  end if;
  money := app.round_money(me.role, me.walk_round, me.present, rnd);
  if money <= 0 then
    return app.err('no_money', case when me.role = 'judge' then 'Your share isn''t open.'
      else 'You demo in this round, so your money is for the other one.' end);
  end if;
  if not app.is_open(rnd) then
    if (select closes_at is not null and now() >= closes_at from app.rounds where round = rnd) then
      return app.err('locked', 'This round is locked. Every bet is final.');
    end if;
    return app.err('not_open', 'Investing opens when the round starts.');
  end if;
  if p_amount is null or p_amount < 0 then return app.err('amount', 'Type an amount.'); end if;

  select exists (select 1 from app.investments i where i.person_id = me.id and i.venture_n = v.n) into had;
  if p_amount = 0 then
    if had then
      delete from app.investments i where i.person_id = me.id and i.venture_n = v.n;
      insert into app.investment_log (action, person_id, venture_n, round, amount) values ('withdraw', me.id, v.n, rnd, 0);
    end if;
    return app.account(me.id);
  end if;

  select count(*) into words from regexp_split_to_table(reason, ' ') w where w ~ '[[:alnum:]]';
  if words < 3 then return app.err('reason', 'Say why, in at least three words. It''s the feedback the builder gets.'); end if;
  if length(reason) > 600 then reason := left(reason, 600); end if;
  if p_followup and contact is null and me.email is null then
    return app.err('contact', 'Add an email or phone number so the builder can reach you.');
  end if;

  select coalesce(array_agg(i.amount), '{}') into others
    from app.investments i where i.person_id = me.id and i.round = rnd and i.venture_n <> v.n;
  select coalesce(sum(a), 0) + p_amount into total from unnest(others) a;
  if total > money then
    return app.err('over', 'That''s more than you have left this round.') || jsonb_build_object('left', money - (total - p_amount));
  end if;
  if me.role <> 'judge' then
    if p_amount > money / 2 then
      return app.err('cap_half', 'One venture can take at most half of your round.') || jsonb_build_object('cap', money / 2);
    end if;
    select count(*) into over_quarter from unnest(others || p_amount) a where a > money / 4;
    if over_quarter > 1 then
      return app.err('cap_quarter', 'Only your biggest bet can go above a quarter of your round. Spread the rest.')
             || jsonb_build_object('cap', money / 4);
    end if;
  end if;

  insert into app.investments (person_id, venture_n, round, amount, reason, followup, contact)
    values (me.id, v.n, rnd, p_amount, reason, coalesce(p_followup, false), contact)
    on conflict (person_id, venture_n) do update
      set amount = excluded.amount, reason = excluded.reason, followup = excluded.followup,
          contact = excluded.contact, round = excluded.round, updated_at = now();
  insert into app.investment_log (action, person_id, venture_n, round, amount, reason, followup, contact)
    values (case when had then 'change' else 'invest' end, me.id, v.n, rnd, p_amount, reason, coalesce(p_followup, false), contact);
  return app.account(me.id);
end $function$
;

CREATE OR REPLACE FUNCTION app.is_host(p text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from app.settings s
                 where s.key = 'host_hash' and s.value = extensions.crypt(coalesce(p, ''), s.value))
$function$
;

CREATE OR REPLACE FUNCTION app.is_open(p_round integer)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select opens_at is not null and now() >= opens_at and (closes_at is null or now() < closes_at)
                   from app.rounds where round = p_round), false)
$function$
;

CREATE OR REPLACE FUNCTION app."join"(p_key text, p_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); me app.people; twin app.people;
        src text := 'door'; hit boolean; gname text;
begin
  if app.access(p_key) is null then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  if length(nm) < 2 or length(nm) > 80 or nm !~ '[[:alpha:]]' then
    return app.err('name', 'Type your name so builders know who backed them.');
  end if;
  if nm like 'sim-%' and app.norm(p_key) = (select value from app.settings where key = 'door_code') then src := 'sim'; end if;
  select * into me from app.people where name_key = lower(nm);
  hit := found;
  if hit and me.role = 'student' and app.link_only() then
    -- a student's name typed at the door while students come in only by link: a guest of its own, never the student's account
    gname := left(me.name, 70) || ' (guest)';
    select * into twin from app.people where name_key = lower(gname);
    if not found then
      insert into app.people (token, role, name, source)
        values ('g' || encode(extensions.gen_random_bytes(9), 'hex'), 'guest', gname, case when me.source = 'sim' then 'sim' else src end)
        on conflict (name_key) do nothing;
      select * into twin from app.people where name_key = lower(gname);
      insert into app.blocked (person_id, venture_n)
        select twin.id, b.venture_n from app.blocked b where b.person_id = me.id
        on conflict do nothing;
    end if;
    return jsonb_build_object('ok', true, 'token', twin.token, 'person', app.person_json(twin), 'notice', 'student_name');
  end if;
  if not hit then
    insert into app.people (token, role, name, source)
      values ('g' || encode(extensions.gen_random_bytes(9), 'hex'), 'guest', nm, src)
      on conflict (name_key) do nothing;
    select * into me from app.people where name_key = lower(nm);
  end if;
  if me.role = 'judge' then return app.err('judge_link', 'Judges come in through their personal link. Ask Kendyl for yours.'); end if;
  return jsonb_build_object('ok', true, 'token', me.token, 'person', app.person_json(me));
end $function$
;

CREATE OR REPLACE FUNCTION app.lineup()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(app.card(v.n) || jsonb_build_object('order', v.pitch_order) order by v.pitch_order), '[]'::jsonb)
  from app.ventures v where v.pitching and v.name is not null
$function$
;

CREATE OR REPLACE FUNCTION app.link_only()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from app.settings s where s.key = 'students_by_link' and s.value = 'on')
$function$
;

CREATE OR REPLACE FUNCTION app.me(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pid uuid;
begin
  select id into pid from app.people where token = app.norm(p_token);
  if pid is null then return app.err('who', 'We don''t recognise this link.'); end if;
  return app.account(pid);
end $function$
;

CREATE OR REPLACE FUNCTION app.money_held(r jsonb, p_round integer)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select x->>'money' from jsonb_array_elements(r->'rounds') x where (x->>'round')::int = p_round $function$
;

CREATE OR REPLACE FUNCTION app.money_left(r jsonb, p_round integer)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select x->>'left' from jsonb_array_elements(r->'rounds') x where (x->>'round')::int = p_round $function$
;

CREATE OR REPLACE FUNCTION app.norm(p text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select lower(btrim(coalesce(p, ''))) $function$
;

CREATE OR REPLACE FUNCTION app.note(p_token text, p_venture integer, p_body text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare me app.people; body text := left(btrim(coalesce(p_body, '')), 2000);
begin
  select * into me from app.people where token = app.norm(p_token);
  if not found then return app.err('who', 'We don''t recognise this link.'); end if;
  if me.role <> 'judge' then return app.err('judges_only', 'Notes are for judges. Your reason on a bet is your feedback.'); end if;
  if not exists (select 1 from app.ventures where n = p_venture and name is not null) then
    return app.err('no_venture', 'That venture isn''t on the floor.');
  end if;
  if body = '' then
    delete from app.notes where person_id = me.id and venture_n = p_venture;
  else
    insert into app.notes (person_id, venture_n, body) values (me.id, p_venture, body)
      on conflict (person_id, venture_n) do update set body = excluded.body, updated_at = now();
  end if;
  return app.account(me.id);
end $function$
;

CREATE OR REPLACE FUNCTION app.person_json(me app.people)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object('name', (me).name, 'role', (me).role, 'venture', (me).venture_n, 'walk_round', (me).walk_round)
$function$
;

CREATE OR REPLACE FUNCTION app.picks()
 RETURNS integer[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select array_agg(x.v::int order by x.ord)
                   from app.settings s, jsonb_array_elements_text(s.value::jsonb) with ordinality as x (v, ord)
                   where s.key = 'picks'), '{}'::int[])
$function$
;

CREATE OR REPLACE FUNCTION app.practice_json()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('on', true, 'bet',
           case when s.value::jsonb ? 'bet'
                then app.card((s.value::jsonb->'bet'->>'n')::int) || ((s.value::jsonb->'bet') - 'n') end)
  from app.settings s where s.key = 'practice'
$function$
;

CREATE OR REPLACE FUNCTION app.prizes_json(p_all boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('current', j.j->'current', 'prizes',
    (select jsonb_agg(
       jsonb_build_object('key', k.key, 'status', coalesce(j.j->k.key->>'status', 'hidden'))
       || case when p_all or j.j->k.key->>'status' = 'revealed'
               then jsonb_build_object('winners', app.winners_json(j.j->k.key->'winners'), 'detail', coalesce(j.j->k.key->>'detail', ''))
               else '{}'::jsonb end
       || case when p_all then jsonb_build_object('by', j.j->k.key->>'by') else '{}'::jsonb end
       order by k.ord)
     from (values ('cx', 1), ('spark', 2), ('judgment', 3)) k (key, ord)))
  from (select app.setting_json('prizes') as j) j
$function$
;

CREATE OR REPLACE FUNCTION app.roster(p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if app.access(p_key) is null then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  if app.link_only() then return jsonb_build_object('ok', true, 'people', '[]'::jsonb); end if;
  return jsonb_build_object('ok', true, 'people',
    (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]'::jsonb)
     from app.people p where p.role = 'student'));
end $function$
;

CREATE OR REPLACE FUNCTION app.round_money(p_role text, p_walk_round integer, p_present boolean, p_round integer)
 RETURNS bigint
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_role = 'judge' then
    if p_round <> 3 or not p_present then return 0; end if;
    return 5000000;
  end if;
  if p_round = 3 then return 0; end if;
  if p_role = 'student' and p_walk_round is not null then
    return case when p_walk_round = p_round then 1000000 else 0 end;
  end if;
  return 500000;
end $function$
;

CREATE OR REPLACE FUNCTION app.rounds_json()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_agg(jsonb_build_object('round', round, 'label', label, 'opens_at', opens_at, 'closes_at', closes_at,
                                      'open', app.is_open(round)) order by round)
  from app.rounds
$function$
;

CREATE OR REPLACE FUNCTION app.run_tests()
 RETURNS TABLE(test text, ok boolean, detail text)
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select * from app.run_tests_core() union all select * from app.run_tests_link_only()
  union all select * from app.run_tests_host_board() union all select * from app.run_tests_feedback_only()
  union all select * from app.run_tests_fewer_taps() union all select * from app.run_tests_profile_extras()
  union all select * from app.run_tests_cx_vote() union all select * from app.run_tests_classmates()
  union all select * from app.run_tests_judge_share() union all select * from app.run_tests_story()
  union all select * from app.run_tests_spark_class() union all select * from app.run_tests_away()
$function$
;

CREATE OR REPLACE FUNCTION app.run_tests_away()
 RETURNS TABLE(test text, ok boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb := '[]'::jsonb; r jsonb; h text := 'test-host-key'; why text := 'they proved the cost';
begin
  begin
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.cx_votes where true; delete from app.people; delete from app.ventures;
    delete from app.investment_log where true;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    insert into app.ventures (n, code, round, name, builder, is_spare) values
      (1, 'v0001', 1, 'One', 'Stu A', false), (2, 'v0002', 2, 'Two', 'Stu B', false), (3, 'v0003', 1, 'Three', 'C', false),
      (4, 'v0004', 2, 'Four', 'D', false), (5, 'v0005', 1, 'Five', 'E', false);
    insert into app.people (token, role, name, email, venture_n, walk_round) values
      ('tok-sa', 'student', 'Stu A', 'a@example.edu', 1, 2), ('tok-g', 'guest', 'Guest One', null, null, null),
      ('tok-g2', 'guest', 'Guest Two', null, null, null);
    perform public.host_round(h, 1, 'start', 22);
    perform public.host_pitching(h, array[4]);

    res := app.t(res, 'not here: no venture is, until the host says so',
      (select count(*)::text from jsonb_array_elements(public.guide('testpass')->'ventures') x where (x->>'away')::boolean), '0');
    res := app.t(res, 'not here: the switch refuses the guide password and a venture that does not exist',
      app.c(public.host_away('testpass', 1, true)) || '/' || app.c(public.host_away(h, 99, true)), 'host/no_venture');
    res := app.t(res, 'not here: the host marks a venture', app.c(public.host_away(h, 1, true)), 'ok');
    res := app.t(res, 'not here: the guide tells the app which venture it is, and that it takes no money',
      (select string_agg((x->>'n') || ':' || (x->>'feedback_only'), ',') from jsonb_array_elements(public.guide('testpass')->'ventures') x where (x->>'away')::boolean), '1:true');
    res := app.t(res, 'not here: the host''s guide and the host screen say the same',
      ((public.host_guide(h)->'ventures') = (public.guide('testpass')->'ventures'))::text || '/' ||
      (select string_agg(x->>'n', ',') from jsonb_array_elements(public.host_state(h)->'ventures') x where (x->>'away')::boolean), 'true/1');
    res := app.t(res, 'not here: money is refused and a vote is refused',
      app.c(public.invest('tok-g', 1, 100000, why)) || '/' || app.c(public.cx_vote('tok-g', 1)), 'feedback_only/not_eligible');
    res := app.t(res, 'not here: every other venture still takes money and a vote',
      app.c(public.invest('tok-g', 3, 100000, why)) || '/' || app.c(public.cx_vote('tok-g', 5)), 'ok/ok');
    res := app.t(res, 'not here: the pitch list refuses it', app.c(public.host_pitching(h, array[3, 1])), 'not_eligible');
    res := app.t(res, 'not here: marking it twice changes nothing', app.c(public.host_away(h, 1, true)) || '/' || (select count(*)::text from app.ventures where away), 'ok/1');

    res := app.t(res, 'not here: a venture that holds money stays open, and so does one that holds a vote',
      app.c(public.host_away(h, 3, true)) || '/' || app.c(public.host_away(h, 5, true)) || '/' || (select count(*)::text from app.ventures where away), 'has_money/has_money/1');
    r := public.host_away(h, 4, true);   -- its own statement: a count in the same statement would not see the change
    res := app.t(res, 'not here: marking a venture that was to pitch takes it off the pitch list',
      app.c(r) || '/' || (select count(*)::text from app.ventures where pitching), 'ok/0');

    res := app.t(res, 'not here: one tap brings it back', app.c(public.host_away(h, 1, false)), 'ok');
    res := app.t(res, 'not here: back, it is not away and takes money again',
      (select (x->>'away') || '/' || (x->>'feedback_only') from jsonb_array_elements(public.guide('testpass')->'ventures') x where (x->>'n')::int = 1)
      || '/' || app.c(public.invest('tok-g2', 1, 100000, why)), 'false/false/ok');
    res := app.t(res, 'not here: bringing back a venture that was never away changes nothing', app.c(public.host_away(h, 2, false)) || '/' || (select feedback_only::text from app.ventures where n = 2), 'ok/false');

    perform public.host_feedback_only(h, 2, true);
    res := app.t(res, 'not here: a venture that already takes feedback only is left as it is, on and off',
      app.c(public.host_away(h, 2, true)) || '/' || app.c(public.host_away(h, 2, false)) || '/' || (select away::text || '/' || feedback_only::text from app.ventures where n = 2), 'feedback_only/ok/false/true');
    res := app.t(res, 'not here: without the key, the guide says nothing', app.c(public.guide('wrong')), 'no_entry');

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the not-here test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $function$
;

CREATE OR REPLACE FUNCTION app.run_tests_classmates()
 RETURNS TABLE(test text, ok boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb := '[]'::jsonb; g jsonb; h text := 'test-host-key'; why text := 'they proved the cost';
begin
  begin
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.cx_votes where true; delete from app.people; delete from app.ventures;
    delete from app.investment_log where true;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    insert into app.ventures (n, code, round, name, builder, is_spare) values
      (1, 'v0001', 1, 'One', 'Stu A', false), (2, 'v0002', 2, 'Two', 'Stu B', false), (3, 'v0003', 1, 'Auditor', 'Aud', false);
    insert into app.people (token, role, name, email, venture_n, walk_round) values
      ('tok-sa', 'student', 'Stu A', 'a@example.edu', 1, 2), ('tok-sb', 'student', 'Stu B', 'b@example.edu', 2, 1),
      ('tok-nv', 'student', 'No Venture', 'n@example.edu', null, null),
      ('tok-g1', 'guest', 'Guest One', null, null, null), ('tok-j1', 'judge', 'Judge One', null, null, null),
      ('sim-nv', 'student', 'sim-No Venture', 'sim@example.edu', null, null);
    perform public.host_mark_sim(h, array['sim-nv']);

    res := app.t(res, 'classmates: with no picture a classmate is not on the wall (no initials among the photographs)', (public.guide('testpass')->'classmates')::text, '[]');
    res := app.t(res, 'classmates: recording a picture needs the host key', app.c(public.host_person_photo('testpass', 'tok-nv', 'p/x.jpg', 'https://signed/nv')), 'host');
    res := app.t(res, 'classmates: only a student with no venture takes a picture this way: not a builder, a guest, a judge, a rehearsal''s student or a link nobody holds',
      app.c(public.host_person_photo(h, 'tok-sa', 'p', 'u')) || '/' || app.c(public.host_person_photo(h, 'tok-g1', 'p', 'u')) || '/' || app.c(public.host_person_photo(h, 'tok-j1', 'p', 'u'))
        || '/' || app.c(public.host_person_photo(h, 'sim-nv', 'p', 'u')) || '/' || app.c(public.host_person_photo(h, 'nope', 'p', 'u')), 'who/who/who/who/who');
    res := app.t(res, 'classmates: the host records the picture', app.c(public.host_person_photo(h, 'tok-nv', 'p/x.jpg', 'https://signed/nv')), 'ok');
    g := public.guide('testpass');
    res := app.t(res, 'classmates: the guide then names the student with no venture, and only them', (g->'classmates')::text, '[{"name": "No Venture", "photo": "https://signed/nv"}]');
    res := app.t(res, 'classmates: not a student who has a venture, not a guest, not a judge, not a rehearsal''s student',
      ((g->'classmates')::text ~ 'Stu A|Stu B|Guest One|Judge One|sim-')::text, 'false');
    res := app.t(res, 'classmates: a classmate carries a name and a picture''s address, nothing else (no email, no link, not where the picture is kept)',
      (select string_agg(k, ',' order by k) from jsonb_object_keys(g->'classmates'->0) k) || '/' || (g::text ~ 'p/x\.jpg|tok-nv|n@example')::text, 'name,photo/false');
    res := app.t(res, 'classmates: the host''s guide gives the same', ((public.host_guide(h)->'classmates') = (g->'classmates'))::text, 'true');
    res := app.t(res, 'classmates: without the key, nobody is named',
      app.c(public.guide('')) || '/' || app.c(public.guide('wrong')) || '/' || (public.guide('wrong')::text ~ 'No Venture|signed')::text, 'no_entry/no_entry/false');
    res := app.t(res, 'classmates: the ventures are as they were', jsonb_array_length(g->'ventures')::text, '3');
    perform public.host_seed(h, jsonb_build_object('people', jsonb_build_array(jsonb_build_object('token', 'tok-nv', 'role', 'student', 'name', 'No Venture', 'email', 'n@example.edu', 'venture_code', null, 'walk_round', null))));
    res := app.t(res, 'classmates: loading the people again keeps the picture', public.guide('testpass')->'classmates'->0->>'photo', 'https://signed/nv');
    perform public.host_person_photo(h, 'tok-nv', '', '');
    res := app.t(res, 'classmates: taking the picture down takes them off the wall', (public.guide('testpass')->'classmates')::text, '[]');

    -- the top prize can never name a venture that takes feedback only: it holds no money, and cannot be switched while it does
    perform public.host_feedback_only(h, 3, true);
    perform public.host_round(h, 1, 'start', 22);
    res := app.t(res, 'top prize: a venture that takes feedback only is refused money', app.c(public.invest('tok-g1', 3, 100000, why)), 'feedback_only');
    perform public.invest('tok-g1', 1, 100000, why);
    res := app.t(res, 'top prize: a venture holding money cannot be switched to feedback only', app.c(public.host_feedback_only(h, 1, true)), 'has_money');
    perform public.host_round(h, 1, 'stop');
    perform public.host_prize(h, 'judgment', 'name');
    res := app.t(res, 'top prize: its winner is the venture with the money, never the one that takes feedback only',
      (select string_agg(w->>'n', ',') from jsonb_array_elements(public.host_prize(h, 'judgment', 'reveal')->'prizes'->'prizes') pr, jsonb_array_elements(pr->'winners') w
        where pr->>'key' = 'judgment'), '1');

    res := app.t(res, 'the API role holds the guide and the picture''s record, and not the list behind them',
      coalesce((select string_agg(f, ',' order by f) from unnest(array['app.guide(text)', 'app.host_guide(text)', 'app.host_person_photo(text,text,text,text)']) f where not has_function_privilege('anon', f, 'execute')), 'held')
        || '/' || has_function_privilege('anon', 'app.classmates_json()', 'execute')::text, 'held/false');

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the classmates test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $function$
;

CREATE OR REPLACE FUNCTION app.run_tests_core()
 RETURNS TABLE(test text, ok boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb := '[]'::jsonb; r jsonb; t1 text; t2 text; ida uuid; idj uuid; h text := 'test-host-key';
        why text := 'clear cost story';
begin
  begin
    -- a clean floor (rolled back at the end, with everything else)
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.people; delete from app.ventures;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    insert into app.ventures (n, code, round, name, builder, is_spare) values
      (1, 'v0001', 1, 'One', 'Stu A', false), (2, 'v0002', 2, 'Two', 'Stu B', false), (3, 'v0003', 1, 'Three', 'C', false),
      (4, 'v0004', 2, 'Four', 'D', false), (5, 'v0005', 1, 'Five', 'E', false), (6, 'v0006', 2, 'Six', 'F', false),
      (7, 'v0007', 1, 'Seven', 'G', false), (8, 'v0008', 2, 'Eight', 'H', false), (9, 'vspare', 1, null, null, true);
    insert into app.people (token, role, name, email, venture_n, walk_round) values
      ('tok-sa', 'student', 'Stu A', 'a@example.edu', 1, 2), ('tok-sb', 'student', 'Stu B', 'b@example.edu', 2, 1),
      ('tok-sc', 'student', 'Stu C', 'c@example.edu', null, null), ('tok-g', 'guest', 'Guest One', null, null, null),
      ('tok-j1', 'judge', 'Judge One', null, null, null), ('tok-j2', 'judge', 'Judge Two', null, null, null),
      ('tok-j3', 'judge', 'Judge Three', null, null, null), ('tok-j4', 'judge', 'Judge Four', null, null, null);
    insert into app.blocked (person_id, venture_n)
      select p.id, x.n from app.people p join (values ('tok-sa', 1), ('tok-sa', 2), ('tok-sb', 2), ('tok-sb', 1)) x (tok, n) on x.tok = p.token;
    select id into ida from app.people where token = 'tok-sa';
    select id into idj from app.people where token = 'tok-j1';

    -- getting in
    res := app.t(res, 'guide refuses a wrong key', app.c(public.guide('nope')), 'no_entry');
    res := app.t(res, 'guide refuses an empty key', app.c(public.guide('')), 'no_entry');
    res := app.t(res, 'guide opens with the password, in any case', app.c(public.guide('  TestPass ')), 'ok');
    res := app.t(res, 'guide opens with the door code, in capitals', app.c(public.guide('TESTDOOR')), 'ok');
    res := app.t(res, 'guide opens with a table card code', app.c(public.guide('v0003')), 'ok');
    res := app.t(res, 'guide opens with a personal link', app.c(public.guide('tok-sa')), 'ok');
    res := app.t(res, 'guide hides a spare card with no venture', jsonb_array_length(public.guide('testpass')->'ventures')::text, '8');
    res := app.t(res, 'guide carries no email and no personal link', (public.guide('testpass')::text ~ '(example\.edu|tok-)')::text, 'false');
    res := app.t(res, 'enter says who a personal link is', public.enter('TOK-SA')->'person'->>'name', 'Stu A');
    res := app.t(res, 'enter says which venture a card code is', public.enter('v0003')->>'venture', '3');
    res := app.t(res, 'account refuses an unknown link', app.c(public.me('nobody')), 'who');
    res := app.t(res, 'a bet with an unknown link is refused', app.c(public.invest('nobody', 4, 1000, why)), 'who');

    -- what each person holds
    res := app.t(res, 'student holds $1,000,000 in the round they walk', app.money_held(public.me('tok-sa'), 2), '1000000');
    res := app.t(res, 'student holds nothing in the round they demo', app.money_held(public.me('tok-sa'), 1), '0');
    res := app.t(res, 'guest holds $500,000 in round one', app.money_held(public.me('tok-g'), 1), '500000');
    res := app.t(res, 'guest holds $500,000 in round two', app.money_held(public.me('tok-g'), 2), '500000');
    res := app.t(res, 'student who does not demo holds $500,000 a round', app.money_held(public.me('tok-sc'), 1) || '+' || app.money_held(public.me('tok-sc'), 2), '500000+500000');
    res := app.t(res, 'four judges hold $5,000,000 each for the pitches', app.money_held(public.me('tok-j1'), 3), '5000000');
    res := app.t(res, 'judge holds nothing at the fair', app.money_held(public.me('tok-j1'), 1) || '+' || app.money_held(public.me('tok-j1'), 2), '0+0');

    -- the clock
    res := app.t(res, 'no bet before the round starts', app.c(public.invest('tok-sa', 4, 100000, why)), 'not_open');
    res := app.t(res, 'the clock refuses a wrong host key', app.c(public.host_round('wrong', 2, 'start', 22)), 'host');
    perform public.host_round(h, 2, 'start', 22);
    res := app.t(res, 'a started round closes 22 minutes later', (select (extract(epoch from closes_at - opens_at) / 60)::int::text from app.rounds where round = 2), '22');

    -- a student in the round they walk
    res := app.t(res, 'own venture refused', app.c(public.invest('tok-sa', 1, 1000, why)), 'own');
    res := app.t(res, 'partner''s venture refused', app.c(public.invest('tok-sa', 2, 1000, why)), 'own');
    res := app.t(res, 'a venture demoing in the round you demo refused', app.c(public.invest('tok-sa', 3, 1000, why)), 'no_money');
    res := app.t(res, 'a spare card with no venture refused', app.c(public.invest('tok-sb', 9, 1000, why)), 'no_venture');
    res := app.t(res, 'a venture that does not exist refused', app.c(public.invest('tok-sa', 99, 1000, why)), 'no_venture');
    res := app.t(res, 'reason of two words refused', app.c(public.invest('tok-sa', 4, 1000, 'nice demo')), 'reason');
    res := app.t(res, 'reason of punctuation refused', app.c(public.invest('tok-sa', 4, 1000, '... !!! ???')), 'reason');
    res := app.t(res, 'empty reason refused', app.c(public.invest('tok-sa', 4, 1000, '   ')), 'reason');
    res := app.t(res, 'negative amount refused', app.c(public.invest('tok-sa', 4, -5, why)), 'amount');
    res := app.t(res, 'a dollar more than half the round refused', app.c(public.invest('tok-sa', 4, 500001, why)), 'cap_half');
    res := app.t(res, 'exactly half the round allowed', app.c(public.invest('tok-sa', 4, 500000, 'they proved the cost')), 'ok');
    res := app.t(res, 'second bet a dollar above a quarter refused', app.c(public.invest('tok-sa', 6, 250001, why)), 'cap_quarter');
    res := app.t(res, 'second bet at a quarter allowed', app.c(public.invest('tok-sa', 6, 250000, why)), 'ok');
    res := app.t(res, 'a bet over what is left refused', app.c(public.invest('tok-sa', 8, 250001, why)), 'over');
    res := app.t(res, 'third bet spends the last quarter', app.c(public.invest('tok-sa', 8, 250000, why)), 'ok');
    res := app.t(res, 'three bets leave nothing', app.money_left(public.me('tok-sa'), 2), '0');
    res := app.t(res, 'a new amount replaces the bet, it does not add', app.money_left(public.invest('tok-sa', 8, 100000, why), 2), '150000');
    perform public.invest('tok-sa', 6, 100000, why);
    res := app.t(res, 'raising a small bet above a quarter while the big one stands refused', app.c(public.invest('tok-sa', 8, 250001, why)), 'cap_quarter');
    res := app.t(res, 'zero takes a bet back', app.money_left(public.invest('tok-sa', 8, 0), 2), '400000');
    res := app.t(res, 'taking a bet back removes it', (select count(*)::text from app.investments where person_id = ida), '2');
    res := app.t(res, 'lowering the big bet lets another one rise', app.c(public.invest('tok-sa', 4, 250000, why)) || '/' || app.c(public.invest('tok-sa', 6, 500000, why)), 'ok/ok');
    res := app.t(res, 'every change is kept in the log', (select count(*)::text from app.investment_log where person_id = ida), '8');

    -- a guest, round by round
    res := app.t(res, 'guest: round one not open yet', app.c(public.invest('tok-g', 3, 1000, why)), 'not_open');
    perform public.host_round(h, 1, 'start', 22);
    res := app.t(res, 'guest: a dollar more than $250,000 on one venture refused', app.c(public.invest('tok-g', 3, 250001, why)), 'cap_half');
    res := app.t(res, 'guest: $250,000 on one venture allowed', app.c(public.invest('tok-g', 3, 250000, why)), 'ok');
    res := app.t(res, 'guest: second bet a dollar above $125,000 refused', app.c(public.invest('tok-g', 5, 125001, why)), 'cap_quarter');
    res := app.t(res, 'guest: two more bets of $125,000 allowed', app.c(public.invest('tok-g', 5, 125000, why)) || '/' || app.c(public.invest('tok-g', 7, 125000, why)), 'ok/ok');
    res := app.t(res, 'guest: round one is spent', app.c(public.invest('tok-g', 1, 1, why)), 'over');
    res := app.t(res, 'guest: round two money is separate', app.money_left(public.invest('tok-g', 4, 250000, why), 2), '250000');
    res := app.t(res, 'follow-up with no way to reach a guest refused', app.c(public.invest('tok-g', 6, 1000, why, true, null)), 'contact');
    res := app.t(res, 'follow-up with a phone number allowed', app.c(public.invest('tok-g', 6, 1000, why, true, '617 555 0100')), 'ok');
    res := app.t(res, 'a student''s follow-up uses the email on file', app.c(public.invest('tok-sb', 3, 1000, why, true, null)), 'ok');

    -- each person sees only their own account
    res := app.t(res, 'my account lists only my bets', jsonb_array_length(public.me('tok-g')->'investments')::text, '5');
    res := app.t(res, 'my account never carries another person''s reason', (public.me('tok-sb')::text like '%they proved the cost%')::text, 'false');
    res := app.t(res, 'the count refuses a wrong host key', app.c(public.host_totals('wrong')), 'host');
    res := app.t(res, 'the ledger refuses a wrong host key', app.c(public.host_ledger('wrong')), 'host');
    res := app.t(res, 'the list of links refuses a wrong host key', app.c(public.host_people('wrong')), 'host');
    res := app.t(res, 'the count adds up for the host',
      (select sum((x->>'total')::bigint)::text from jsonb_array_elements(public.host_totals(h)->'ventures') x),
      (select sum(amount)::text from app.investments));

    -- the countdown ends
    perform public.host_round(h, 2, 'stop');
    res := app.t(res, 'after the countdown a new bet is refused', app.c(public.invest('tok-sa', 8, 1000, why)), 'locked');
    res := app.t(res, 'after the countdown a bet cannot be changed', app.c(public.invest('tok-sa', 4, 1, why)), 'locked');
    res := app.t(res, 'after the countdown a bet cannot be taken back', app.c(public.invest('tok-sa', 4, 0)), 'locked');
    update app.rounds set closes_at = now() - interval '1 second' where round = 1;
    res := app.t(res, 'the round locks at zero with no tap from the host', app.c(public.invest('tok-sb', 5, 1000, why)), 'locked');
    perform public.host_round(h, 1, 'extend', 5);
    res := app.t(res, 'an extended round takes bets again', app.c(public.invest('tok-sb', 5, 1000, why)), 'ok');

    -- judges and the pitches
    res := app.t(res, 'judge: a venture that is not pitching refused', app.c(public.invest('tok-j1', 3, 1000, why)), 'not_pitching');
    perform public.host_pitching(h, array[3, 4]);
    res := app.t(res, 'judge: no bet before the pitches open', app.c(public.invest('tok-j1', 3, 1000, why)), 'not_open');
    perform public.host_round(h, 3, 'start', null);
    res := app.t(res, 'judge: the whole share on one venture allowed', app.c(public.invest('tok-j1', 3, 5000000, why)), 'ok');
    res := app.t(res, 'judge: a dollar more than the share refused', app.c(public.invest('tok-j1', 4, 1, why)), 'over');
    res := app.t(res, 'judge: a venture outside the pitches refused', app.c(public.invest('tok-j2', 5, 1000, why)), 'not_pitching');
    res := app.t(res, 'a judge''s bet does not close a student''s round', app.c(public.invest('tok-sb', 7, 1000, why)), 'ok');
    perform public.host_present(h, 'Judge Four', false);
    res := app.t(res, 'with one judge away the others still hold $5,000,000 each', app.money_held(public.me('tok-j2'), 3), '5000000');
    res := app.t(res, 'a judge who is not there holds nothing', app.c(public.invest('tok-j4', 3, 1000, why)), 'no_money');
    res := app.t(res, 'judge note saved', app.c(public.note('tok-j1', 3, 'Sharp on what a run costs.')), 'ok');
    res := app.t(res, 'a guest cannot leave a judge note', app.c(public.note('tok-g', 3, 'hello there')), 'judges_only');
    res := app.t(res, 'the count splits the room''s money from the judges''',
      (select (x->>'room') || '+' || (x->>'judges') from jsonb_array_elements(public.host_totals(h)->'ventures') x where (x->>'n')::int = 3), '251000+5000000');

    -- the door and the name list
    res := app.t(res, 'door: a wrong code is refused', app.c(public."join"('wrongdoor', 'Ada Lovelace')), 'no_entry');
    res := app.t(res, 'door: an empty name is refused', app.c(public."join"('testdoor', ' ')), 'name');
    r := public."join"('TESTDOOR', 'Ada  Lovelace'); t1 := r->>'token';
    res := app.t(res, 'door: a name makes a guest with $500,000 a round', app.money_held(public.me(t1), 1), '500000');
    t2 := public."join"('v0003', 'ada lovelace')->>'token';
    res := app.t(res, 'door: the same name on another browser is the same account', (t1 = t2)::text, 'true');
    res := app.t(res, 'door: a judge''s name is refused', app.c(public."join"('testdoor', 'judge one')), 'judge_link');
    res := app.t(res, 'name list: a student gets their own link back', public.claim('testdoor', ida)->>'token', 'tok-sa');
    res := app.t(res, 'name list: a judge cannot be picked', app.c(public.claim('testdoor', idj)), 'who');
    res := app.t(res, 'name list: holds students only', jsonb_array_length(public.roster('testpass')->'people')::text, '3');

    -- refreshing from the spine
    res := app.t(res, 'a refresh refuses a wrong host key', app.c(public.host_seed('wrong', '{}'::jsonb)), 'host');
    perform public.host_seed(h, '{"ventures":[{"n":40,"code":"v0004","round":2,"name":"Four","builder":"D"}]}'::jsonb);
    res := app.t(res, 'a refresh moves a table number and keeps its bets', (select count(*)::text from app.investments where venture_n = 40), '2');
    perform public.host_seed(h, '{"password":"NewPass","people":[{"token":"tok-new","role":"student","name":"Stu New","venture_code":"v0005","walk_round":2,"blocked_codes":["v0005","v0006"]}]}'::jsonb);
    res := app.t(res, 'a refresh adds a person with their blocked ventures', (select count(*)::text from app.blocked b join app.people p on p.id = b.person_id where p.token = 'tok-new'), '2');
    res := app.t(res, 'a refresh changes the password', app.c(public.guide('newpass')) || '/' || app.c(public.guide('testpass')), 'ok/no_entry');
    res := app.t(res, 'clearing simulated people leaves real bets', (public.host_wipe(h, 'sim')->>'removed'), '0');

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $function$
;

CREATE OR REPLACE FUNCTION app.run_tests_cx_vote()
 RETURNS TABLE(test text, ok boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb := '[]'::jsonb; r jsonb; b jsonb; h text := 'test-host-key'; why text := 'they proved the cost';
begin
  begin
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.cx_votes where true; delete from app.people; delete from app.ventures;
    delete from app.investment_log where true;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    insert into app.ventures (n, code, round, name, builder, is_spare, canvas) values
      (1, 'v0001', 1, 'One', 'Stu A', false, '{"lead": {"text": "One sentence for guests."}}'), (2, 'v0002', 2, 'Two', 'Stu B', false, null),
      (3, 'v0003', 1, 'Three', 'C', false, null), (4, 'v0004', 2, 'Four', 'D', false, null), (5, 'v0005', 1, 'Five', 'E', false, null),
      (9, 'vspare', 1, null, null, true, null);
    insert into app.people (token, role, name, email, venture_n, walk_round) values
      ('tok-sa', 'student', 'Stu A', 'a@example.edu', 1, 2), ('tok-sb', 'student', 'Stu B', 'b@example.edu', 2, 1),
      ('tok-g1', 'guest', 'Guest One', null, null, null), ('tok-g2', 'guest', 'Guest Two', null, null, null), ('tok-g3', 'guest', 'Guest Three', null, null, null),
      ('tok-j1', 'judge', 'Judge One', null, null, null);
    insert into app.blocked (person_id, venture_n)
      select p.id, x.n from app.people p join (values ('tok-sa', 1), ('tok-sa', 2), ('tok-sb', 2), ('tok-sb', 1)) x (tok, n) on x.tok = p.token;
    perform public.host_feedback_only(h, 5, true);

    res := app.t(res, 'vote: before the first round starts there is no voting', app.c(public.cx_vote('tok-g1', 3)) || '/' || (public.me('tok-g1')->'cx'->>'state'), 'not_open/not_open');
    perform public.host_round(h, 1, 'start', 22);
    res := app.t(res, 'vote: it opens the moment round one starts', public.me('tok-g1')->'cx'->>'state', 'open');
    res := app.t(res, 'vote: a link the app does not know is refused', app.c(public.cx_vote('nope', 3)), 'who');
    res := app.t(res, 'vote: a venture that is not on the floor is refused', app.c(public.cx_vote('tok-g1', 99)) || '/' || app.c(public.cx_vote('tok-g1', 9)), 'no_venture/no_venture');
    res := app.t(res, 'vote: never your own venture, never your partner''s', app.c(public.cx_vote('tok-sa', 1)) || '/' || app.c(public.cx_vote('tok-sa', 2)), 'own/own');
    res := app.t(res, 'vote: a venture that takes feedback only takes no votes', app.c(public.cx_vote('tok-g1', 5)), 'not_eligible');
    r := public.cx_vote('tok-g1', 3);
    res := app.t(res, 'vote: a guest votes, and their own account says where the vote is', app.c(r) || '/' || (r->'cx'->>'vote'), 'ok/3');
    res := app.t(res, 'vote: a student and a judge each have one too', app.c(public.cx_vote('tok-sa', 3)) || '/' || app.c(public.cx_vote('tok-j1', 4)), 'ok/ok');
    perform public.cx_vote('tok-g1', 4);
    res := app.t(res, 'vote: voting again moves the one vote; nobody ever has two',
      (public.me('tok-g1')->'cx'->>'vote') || '/' || (select count(*)::text from app.cx_votes c join app.people p on p.id = c.person_id where p.token = 'tok-g1'), '4/1');
    perform public.cx_vote('tok-g1', null);
    res := app.t(res, 'vote: it can be taken back', coalesce(public.me('tok-g1')->'cx'->>'vote', 'none') || '/' || (select count(*)::text from app.cx_votes), 'none/2');
    perform public.cx_vote('tok-g1', 4); perform public.cx_vote('tok-g2', 4); perform public.cx_vote('tok-g3', 3);
    res := app.t(res, 'vote: the count is told to nobody but the host (not the board, not the guide, not another person''s account)',
      ((public.board('testpass')::text || public.guide('testpass')::text) ~ '"votes"|"voted"|"cx":|cx_votes')::text || '/' || (public.me('tok-g3')::text ~ '"votes"')::text, 'false/false');
    res := app.t(res, 'vote: the host''s count has each venture''s votes',
      (select string_agg((x->>'n') || ':' || (x->>'votes'), ',' order by (x->>'n')::int) from jsonb_array_elements(public.host_totals(h)->'ventures') x), '1:0,2:0,3:2,4:3,5:0');
    res := app.t(res, 'vote: the host screen says how many have voted and who leads',
      (public.host_state(h)->'cx'->>'voted') || '/' || (public.host_state(h)->'cx'->'top'->0->>'n') || '/' || (public.host_state(h)->'cx'->>'state'), '5/4/open');
    res := app.t(res, 'vote: the count refuses the guide password', app.c(public.host_totals('testpass')), 'host');
    perform public.host_round(h, 1, 'stop');
    res := app.t(res, 'vote: still open between the rounds', app.c(public.cx_vote('tok-g3', 4)), 'ok');
    perform public.cx_vote('tok-g3', 3);
    perform public.host_round(h, 2, 'start', 22);
    perform public.host_round(h, 2, 'stop');
    res := app.t(res, 'vote: when round two locks, voting closes', app.c(public.cx_vote('tok-g3', 4)) || '/' || (public.me('tok-g3')->'cx'->>'state') || '/' || (public.me('tok-g3')->'cx'->>'vote'), 'locked/closed/3');
    res := app.t(res, 'vote: and a vote can no longer be taken back', app.c(public.cx_vote('tok-g3', null)), 'locked');

    res := app.t(res, 'vote: before the reveal the board says nothing of a winner', (public.board('tok-g1')::text ~ '"(winners|detail)"')::text, 'false');
    perform public.host_prize(h, 'cx', 'name');
    res := app.t(res, 'vote: naming the prize holds the winner back from the room, and shows the host who leads',
      (public.board('tok-g1')::text ~ '"(winners|detail)"')::text || '/' || (public.host_state(h)->'prizes'->'prizes'->0->'winners'->0->>'name') || '/' || (public.host_state(h)->'prizes'->'prizes'->0->>'by'), 'false/Four/count');
    perform public.host_prize(h, 'cx', 'reveal');
    b := public.board('tok-g1');
    res := app.t(res, 'vote: revealing it with no winner entered takes the winner from the app''s count',
      (b->'awards'->'prizes'->0->'winners'->0->>'name') || '/' || (b->'awards'->'prizes'->0->>'detail') || '/' || jsonb_array_length(b->'awards'->'prizes'->0->'winners')::text, 'Four/3 votes/1');
    perform public.host_prize(h, 'cx', 'set', '[{"n": 3}]'::jsonb, '19 tokens and votes');
    perform public.host_prize(h, 'cx', 'reveal');
    b := public.board('tok-g1');
    res := app.t(res, 'vote: a winner the host enters by hand wins over the count',
      (b->'awards'->'prizes'->0->'winners'->0->>'name') || '/' || (b->'awards'->'prizes'->0->>'detail') || '/' || (public.host_state(h)->'prizes'->'prizes'->0->>'by'), 'Three/19 tokens and votes/hand');
    perform public.host_prize(h, 'cx', 'set', '[]'::jsonb, '');
    perform public.host_prize(h, 'cx', 'reveal');
    res := app.t(res, 'vote: taking the hand entry away gives the prize back to the count', public.board('tok-g1')->'awards'->'prizes'->0->'winners'->0->>'name', 'Four');
    perform public.host_round(h, 2, 'extend', 5);
    perform public.cx_vote('tok-sb', 3);
    perform public.host_round(h, 2, 'stop');
    perform public.host_prize(h, 'cx', 'reveal');
    b := public.board('tok-g1');
    res := app.t(res, 'vote: a tie in the count is two winners',
      (select string_agg(x->>'name', ' and ' order by (x->>'n')::int) from jsonb_array_elements(b->'awards'->'prizes'->0->'winners') x) || '/' || (b->'awards'->'prizes'->0->>'detail'), 'Three and Four/3 votes');
    perform public.host_prize(h, 'cx', 'hide');
    perform public.host_wipe(h, 'bets');
    res := app.t(res, 'vote: wiping every bet for a fresh start clears every vote too', (select count(*)::text from app.cx_votes), '0');
    res := app.t(res, 'vote: with no votes and no winner entered there is nothing to reveal', app.c(public.host_prize(h, 'cx', 'reveal')), 'no_winner');
    res := app.t(res, 'vote: the other prize the host enters still needs its winner', app.c(public.host_prize(h, 'spark', 'reveal')), 'no_winner');

    perform public.host_pitching(h, array[1]);
    perform public.host_pitch(h, 1, 'up');
    res := app.t(res, 'the pitcher''s card carries the one sentence written for guests', public.board('testpass')->'pitch'->>'lead', 'One sentence for guests.');

    res := app.t(res, 'the API role holds the function behind the vote',
      (select string_agg(f, ',' order by f) from unnest(array['app.cx_vote(text,integer)', 'app.host_totals(text)', 'app.host_state(text)', 'app.host_prize(text,text,text,jsonb,text)', 'app.board(text)']) f
        where not has_function_privilege('anon', f, 'execute')), null);

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the vote test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $function$
;

CREATE OR REPLACE FUNCTION app.run_tests_feedback_only()
 RETURNS TABLE(test text, ok boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb := '[]'::jsonb; r jsonb; h text := 'test-host-key'; why text := 'they proved the cost';
begin
  begin
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.people; delete from app.ventures;
    delete from app.investment_log where true;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    insert into app.ventures (n, code, round, name, builder, is_spare) values
      (1, 'v0001', 1, 'One', 'Stu A', false), (2, 'v0002', 2, 'Two', 'Stu B', false), (3, 'v0003', 1, 'Three', 'C', false),
      (4, 'v0004', 2, 'Four', 'D', false);
    insert into app.people (token, role, name, email, venture_n, walk_round) values
      ('tok-sa', 'student', 'Stu A', 'a@example.edu', 1, 2), ('tok-sb', 'student', 'Stu B', 'b@example.edu', 2, 1),
      ('tok-sc', 'student', 'Stu C', 'c@example.edu', null, null), ('tok-g', 'guest', 'Guest One', null, null, null),
      ('tok-j1', 'judge', 'Judge One', null, null, null);
    insert into app.blocked (person_id, venture_n)
      select p.id, x.n from app.people p join (values ('tok-sa', 1), ('tok-sa', 2), ('tok-sb', 2), ('tok-sb', 1)) x (tok, n) on x.tok = p.token;
    perform public.host_round(h, 1, 'start', 22);
    perform public.host_pitching(h, array[4]);

    res := app.t(res, 'feedback only: no venture is, until the host says so',
      (select count(*)::text from jsonb_array_elements(public.guide('testpass')->'ventures') x where (x->>'feedback_only')::boolean), '0');
    res := app.t(res, 'feedback only: the switch refuses a wrong host key', app.c(public.host_feedback_only('testpass', 1, true)), 'host');
    res := app.t(res, 'feedback only: the switch needs a real venture', app.c(public.host_feedback_only(h, 99, true)), 'no_venture');
    perform public.host_feedback_only(h, 1, true);
    res := app.t(res, 'feedback only: the guide tells the app which venture it is',
      (select string_agg(x->>'n', ',') from jsonb_array_elements(public.guide('testpass')->'ventures') x where (x->>'feedback_only')::boolean), '1');
    res := app.t(res, 'feedback only: the host''s guide says the same', ((public.host_guide(h)->'ventures') = (public.guide('testpass')->'ventures'))::text, 'true');

    res := app.t(res, 'feedback only: a guest''s money is refused, with its own reason', app.c(public.invest('tok-g', 1, 100000, why)), 'feedback_only');
    res := app.t(res, 'feedback only: a student''s money is refused too', app.c(public.invest('tok-sb', 1, 100000, why)), 'feedback_only');
    res := app.t(res, 'feedback only: a refused bet leaves no bet and no record',
      (select count(*)::text from app.investments) || '/' || (select count(*)::text from app.investment_log), '0/0');
    res := app.t(res, 'feedback only: every other venture still takes money', app.c(public.invest('tok-g', 3, 100000, why)), 'ok');

    res := app.t(res, 'feedback only: feedback needs three words', app.c(public.note('tok-g', 1, 'nice demo')), 'reason');
    r := public.note('tok-g', 1, 'Clear demo, I liked the flow');
    res := app.t(res, 'feedback only: a guest leaves feedback and sees it on their own account', r->'notes'->0->>'body', 'Clear demo, I liked the flow');
    res := app.t(res, 'feedback only: a guest still cannot leave a note on a venture that takes money', app.c(public.note('tok-g', 3, 'three words here')), 'judges_only');
    res := app.t(res, 'feedback only: a judge''s note on any other venture works as before', app.c(public.note('tok-j1', 3, 'short')), 'ok');
    res := app.t(res, 'feedback only: a judge leaves feedback there too', app.c(public.note('tok-j1', 1, 'worth a follow up')), 'ok');
    res := app.t(res, 'feedback only: not on your own venture, and not on your partner''s', app.c(public.note('tok-sa', 1, 'this is mine')) || '/' || app.c(public.note('tok-sb', 1, 'this is my partner')), 'own/own');
    res := app.t(res, 'feedback only: the builder''s report will carry it, with the name',
      (select string_agg((x->>'who') || ': ' || (x->>'body'), ' | ' order by x->>'who') from jsonb_array_elements(public.host_ledger(h)->'notes') x where (x->>'venture')::int = 1),
      'Guest One: Clear demo, I liked the flow | Judge One: worth a follow up');
    perform public.note('tok-g', 1, '');
    res := app.t(res, 'feedback only: empty feedback takes it back', jsonb_array_length(public.me('tok-g')->'notes')::text, '0');

    res := app.t(res, 'feedback only: the pitch list refuses it', app.c(public.host_pitching(h, array[3, 1])), 'not_eligible');
    res := app.t(res, 'feedback only: a refused pitch list changes nothing', (select string_agg(n::text, ',' order by pitch_order) from app.ventures where pitching), '4');
    res := app.t(res, 'feedback only: the host screen marks it, and lists the classmate with no venture',
      (select string_agg(x->>'n', ',') from jsonb_array_elements(public.host_state(h)->'ventures') x where (x->>'feedback_only')::boolean) || '/' || (public.host_state(h)->'classmates')::text, '1/["Stu C"]');
    res := app.t(res, 'feedback only: the count marks it, with no money',
      (select (x->>'feedback_only') || '/' || (x->>'total') from jsonb_array_elements(public.host_totals(h)->'ventures') x where (x->>'n')::int = 1), 'true/0');
    res := app.t(res, 'feedback only: a venture already holding money cannot be switched', app.c(public.host_feedback_only(h, 3, true)), 'has_money');
    perform public.host_feedback_only(h, 4, true);
    res := app.t(res, 'feedback only: switching a venture on takes it off the pitch list', (select count(*)::text from app.ventures where pitching), '0');
    perform public.host_feedback_only(h, 1, false);
    res := app.t(res, 'feedback only: switched off, the venture takes money again', app.c(public.invest('tok-g', 1, 50000, why)), 'ok');

    -- the wrappers the API exposes run with the caller's rights: the API role must hold every function they name
    res := app.t(res, 'the API role holds the functions behind invest and note',
      (select string_agg(f, ',' order by f) from unnest(array['app.invest(text,integer,bigint,text,boolean,text)', 'app.note(text,integer,text)',
         'app.feedback(text,integer,text)', 'app.feedback_only(integer)']) f where not has_function_privilege('anon', f, 'execute')), null);
    res := app.t(res, 'the wrappers the API exposes name no helper the API role may not call',
      (select string_agg(w.proname, ',' order by w.proname) from pg_proc w join pg_namespace wn on wn.oid = w.pronamespace
        where wn.nspname = 'public' and not w.prosecdef and w.prosrc ~ 'app\.(err|t|c|norm|is_host|access|account)\('), null);

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the feedback-only test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $function$
;

CREATE OR REPLACE FUNCTION app.run_tests_fewer_taps()
 RETURNS TABLE(test text, ok boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb := '[]'::jsonb; r jsonb; h text := 'test-host-key'; why text := 'they proved the cost'; before text;
begin
  begin
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.people; delete from app.ventures;
    delete from app.investment_log where true;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    insert into app.ventures (n, code, round, name, builder, is_spare) values
      (1, 'v0001', 1, 'One', 'A', false), (2, 'v0002', 2, 'Two', 'B', false), (3, 'v0003', 1, 'Three', 'C', false),
      (4, 'v0004', 2, 'Four', 'D', false), (5, 'v0005', 1, 'Five', 'E', false), (6, 'v0006', 2, 'Six', 'F', false),
      (7, 'v0007', 1, 'Seven', 'G', false), (8, 'v0008', 2, 'Eight', 'H', false), (9, 'v0009', 1, 'Nine', 'I', false),
      (10, 'vspare', 1, null, null, true);
    insert into app.people (token, role, name, email, venture_n, walk_round) values
      ('tok-g1', 'guest', 'Guest One', null, null, null), ('tok-g2', 'guest', 'Guest Two', null, null, null),
      ('tok-g3', 'guest', 'Guest Three', null, null, null), ('tok-j1', 'judge', 'Judge One', null, null, null);
    perform public.host_feedback_only(h, 7, true);

    res := app.t(res, 'picks: a wrong host key is refused', app.c(public.host_picks('wrong', array[2])), 'host');
    res := app.t(res, 'picks: the guide password is refused', app.c(public.host_picks('testpass', array[2])), 'host');
    res := app.t(res, 'picks: at most four', app.c(public.host_picks(h, array[1, 2, 3, 4, 5])), 'picks');
    res := app.t(res, 'picks: the same venture twice is refused', app.c(public.host_picks(h, array[2, 2])), 'picks');
    res := app.t(res, 'picks: a venture that is not on the floor is refused', app.c(public.host_picks(h, array[2, 99])), 'no_venture');
    res := app.t(res, 'picks: a spare card with no venture is refused', app.c(public.host_picks(h, array[10])), 'no_venture');
    res := app.t(res, 'picks: a venture that takes feedback only is refused', app.c(public.host_picks(h, array[7])), 'not_eligible');
    res := app.t(res, 'picks: a refused list leaves the picks as they were', (public.host_state(h)->'picks')::text, '[]');
    perform public.host_picks(h, array[6, 2]);
    res := app.t(res, 'picks: the host screen shows them, in her order', (public.host_state(h)->'picks')::text, '[6, 2]');
    res := app.t(res, 'picks: nobody but the host is told (not the board, not the guide, not an account)',
      ((public.board('testpass')::text || public.guide('testpass')::text || public.me('tok-g1')::text) ~ 'picks')::text, 'false');
    res := app.t(res, 'picks: setting them announces nobody', (select count(*)::text from app.ventures where pitching), '0');

    res := app.t(res, 'propose: a wrong host key is refused', app.c(public.host_propose('wrong')), 'host');
    res := app.t(res, 'propose: the guide password is refused', app.c(public.host_propose('testpass')), 'host');
    r := public.host_propose(h);
    res := app.t(res, 'propose: with no money placed the list is her picks and nobody else',
      (select string_agg(x, ',' order by x::int) from jsonb_array_elements_text(r->'list') x) || '/' || (r->'top')::text || '/' || (r->>'round_two_locked'), '2,6/[]/false');
    perform public.host_round(h, 1, 'start', 22);
    perform public.invest('tok-g1', 3, 200000, why);
    perform public.invest('tok-g1', 5, 100000, why);
    perform public.invest('tok-g1', 1, 50000, why);
    perform public.invest('tok-g2', 9, 30000, why);
    perform public.host_round(h, 1, 'stop');
    perform public.host_round(h, 2, 'start', 22);
    perform public.invest('tok-g1', 4, 250000, why);
    perform public.invest('tok-g1', 6, 125000, why);
    perform public.invest('tok-g2', 8, 50000, why);
    res := app.t(res, 'propose: while round two runs it says so', public.host_propose(h)->>'round_two_locked', 'false');
    perform public.host_round(h, 2, 'stop');
    r := public.host_propose(h);
    res := app.t(res, 'propose: once round two has locked it says so', r->>'round_two_locked', 'true');
    res := app.t(res, 'propose: the top four by the room''s money, most first, never one she already picked',
      (select string_agg(x->>'n', ',' order by ord) from jsonb_array_elements(r->'top') with ordinality as t (x, ord)), '4,3,5,1');
    res := app.t(res, 'propose: each of the four comes with its room money', (r->'top'->0->>'room') || '/' || (r->'top'->3->>'room'), '250000/50000');
    res := app.t(res, 'propose: the list is her picks and those four, each once',
      (select string_agg(x, ',' order by x::int) from jsonb_array_elements_text(r->'list') x), '1,2,3,4,5,6');
    res := app.t(res, 'propose: a venture left off with the same money as the last one on is named as tied', (r->'tied')::text, '[8]');
    res := app.t(res, 'propose: it announces nobody and writes nothing',
      (select count(*)::text from app.ventures where pitching) || '/' || (select count(*)::text from app.settings where key = 'stage' and value like '%lineup%'), '0/0');
    perform public.host_pitching(h, array[9]);
    perform public.host_round(h, 3, 'start', null);
    perform public.invest('tok-j1', 9, 4000000, why);
    perform public.host_round(h, 3, 'reset');
    perform public.host_pitching(h, array[]::int[]);
    res := app.t(res, 'propose: the judges'' money does not count toward the four',
      (select string_agg(x->>'n', ',' order by ord) from jsonb_array_elements(public.host_propose(h)->'top') with ordinality as t (x, ord)), '4,3,5,1');
    perform public.host_picks(h, array[6, 2, 4]);
    res := app.t(res, 'propose: picking one of the four moves the next venture up',
      (select string_agg(x->>'n', ',' order by ord) from jsonb_array_elements(public.host_propose(h)->'top') with ordinality as t (x, ord)), '3,5,1,8');
    perform public.host_picks(h, array[6, 2]);

    perform public.host_pitching(h, array[4, 3, 6]);
    perform public.host_pitch(h, 4, 'up');
    res := app.t(res, 'a pitcher''s card going up does not open the judges'' money', app.is_open(3)::text, 'false');
    r := public.host_pitch(h, 4, 'pitch');
    res := app.t(res, 'the first pitch clock to start opens the judges'' money, and says so', app.is_open(3)::text || '/' || (r->>'judges_opened'), 'true/true');
    res := app.t(res, 'a judge can then back a venture that pitches', app.c(public.invest('tok-j1', 4, 1000000, why)), 'ok');
    r := public.host_pitch(h, 3, 'pitch');
    res := app.t(res, 'the next pitch leaves the judges'' money open and does not start it again', app.is_open(3)::text || '/' || (r->>'judges_opened'), 'true/false');
    perform public.host_round(h, 3, 'stop');
    r := public.host_pitch(h, 6, 'pitch');
    res := app.t(res, 'once the host has locked the judges'' money, a later pitch does not reopen it', app.is_open(3)::text || '/' || (r->>'judges_opened'), 'false/false');
    r := public.host_round(h, 3, 'extend', 5);   -- its own statement: a check in the same one would read the rounds as they were before it
    res := app.t(res, 'the host can still open it by hand', app.c(r) || '/' || app.is_open(3)::text, 'ok/true');

    perform public.host_stage(h, 'reset');
    res := app.t(res, 'a fresh day leaves her picks alone', (public.host_state(h)->'picks')::text, '[6, 2]');
    perform public.host_picks(h, array[]::int[]);
    res := app.t(res, 'an empty list clears the picks', (public.host_state(h)->'picks')::text || '/' || (select count(*)::text from app.settings where key = 'picks'), '[]/0');
    res := app.t(res, 'the host screen is told how much is placed in all', public.host_state(h)->'counts'->>'placed', '5805000');

    res := app.t(res, 'the API role holds the functions behind the picks and the proposal',
      (select string_agg(f, ',' order by f) from unnest(array['app.host_picks(text,integer[])', 'app.host_propose(text)', 'app.host_pitch(text,integer,text,numeric)']) f
        where not has_function_privilege('anon', f, 'execute')), null);

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the fewer-taps test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $function$
;

CREATE OR REPLACE FUNCTION app.run_tests_host_board()
 RETURNS TABLE(test text, ok boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb := '[]'::jsonb; r jsonb; b jsonb; h text := 'test-host-key'; why text := 'they proved the cost';
        n1 bigint; n2 bigint; hidden text := '"(winners|detail|total|room|judges|backers)"';
begin
  begin
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.people; delete from app.ventures;
    delete from app.investment_log where true;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    insert into app.ventures (n, code, round, name, builder, is_spare) values
      (1, 'v0001', 1, 'One', 'Stu A', false), (2, 'v0002', 2, 'Two', 'Stu B', false), (3, 'v0003', 1, 'Three', 'C', false),
      (4, 'v0004', 2, 'Four', 'D', false), (5, 'v0005', 1, 'Five', 'E', false), (6, 'v0006', 2, 'Six', 'F', false),
      (9, 'vspare', 1, null, null, true);
    insert into app.people (token, role, name, email, venture_n, walk_round) values
      ('tok-sa', 'student', 'Stu A', 'a@example.edu', 1, 2), ('tok-sb', 'student', 'Stu B', 'b@example.edu', 2, 1),
      ('tok-g', 'guest', 'Guest One', null, null, null),
      ('tok-j1', 'judge', 'Judge One', null, null, null), ('tok-j2', 'judge', 'Judge Two', null, null, null);
    insert into app.blocked (person_id, venture_n)
      select p.id, x.n from app.people p join (values ('tok-sa', 1), ('tok-sa', 2), ('tok-sb', 2), ('tok-sb', 1)) x (tok, n) on x.tok = p.token;

    -- who the board opens for
    res := app.t(res, 'board refuses a wrong key', app.c(public.board('nope')), 'no_entry');
    res := app.t(res, 'board refuses an empty key', app.c(public.board('')), 'no_entry');
    res := app.t(res, 'board opens with the password, the room code, a card, a personal link and the host key',
      app.c(public.board('testpass')) || app.c(public.board('TESTDOOR')) || app.c(public.board('v0003')) || app.c(public.board('tok-g')) || app.c(public.board(h)), 'okokokokok');
    res := app.t(res, 'the host screen refuses a wrong key', app.c(public.host_state('wrong')), 'host');
    res := app.t(res, 'the host screen refuses a key that only opens the guide', app.c(public.host_state('testpass')), 'host');
    res := app.t(res, 'the host screen opens with the host key', app.c(public.host_state(h)), 'ok');
    b := public.board('testpass');
    res := app.t(res, 'a fresh board says welcome, with no pitcher, no practice and three prizes hidden',
      (b->>'scene') || '/' || (b->'pitch')::text || '/' || (b->'practice')::text || '/' ||
      (select string_agg(x->>'status', ',') from jsonb_array_elements(b->'awards'->'prizes') x), 'welcome/null/null/hidden,hidden,hidden');
    res := app.t(res, 'the board counts the ventures, not the spare card', b->>'ventures', '6');
    res := app.t(res, 'the host''s guide is the guide', ((public.host_guide(h)->'ventures') = (public.guide('testpass')->'ventures'))::text, 'true');
    res := app.t(res, 'the host''s guide refuses a wrong key', app.c(public.host_guide('testpass')), 'host');

    -- a round puts its countdown on the board
    perform public.host_round(h, 1, 'start', 22);
    b := public.board('testpass');
    res := app.t(res, 'starting round one puts its countdown on the board', (b->>'scene') || '/' || (b->>'round'), 'round/1');
    res := app.t(res, 'the stage refuses a wrong host key', app.c(public.host_stage('wrong', 'welcome')), 'host');
    res := app.t(res, 'the stage refuses a scene it does not have', app.c(public.host_stage(h, 'fireworks')), 'scene');
    perform public.host_stage(h, 'lineup');
    res := app.t(res, 'the host can put the pitch list on the board by hand', public.board('testpass')->>'scene', 'lineup');
    perform public.host_stage(h, 'round', 2);
    res := app.t(res, 'the host can put round two''s clock on the board by hand', (public.board('testpass')->>'scene') || '/' || (public.board('testpass')->>'round'), 'round/2');
    perform public.host_stage(h, 'welcome');

    -- one real bet, so "practice touches nothing real" has something to be wrong about
    perform public.invest('tok-g', 3, 123457, why);
    select count(*) into n1 from app.investments; select count(*) into n2 from app.investment_log;

    -- the kickoff practice bet
    res := app.t(res, 'practice refuses a wrong host key', app.c(public.host_practice('wrong', 'on')), 'host');
    res := app.t(res, 'a practice bet is refused while practice is off', app.c(public.host_practice(h, 'bet', 3, 100000, why)), 'practice_off');
    perform public.host_practice(h, 'on');
    b := public.board('testpass');
    res := app.t(res, 'starting practice puts the practice scene on the board, waiting for a bet',
      (b->>'scene') || '/' || (b->'practice'->>'on') || '/' || (b->'practice'->'bet')::text, 'practice/true/null');
    res := app.t(res, 'a practice bet needs a reason of three words', app.c(public.host_practice(h, 'bet', 3, 100000, 'nice demo')), 'reason');
    res := app.t(res, 'a practice bet follows a guest''s cap', app.c(public.host_practice(h, 'bet', 3, 250001, why)), 'cap_half');
    res := app.t(res, 'a practice bet needs a real venture', app.c(public.host_practice(h, 'bet', 99, 100000, why)), 'no_venture');
    res := app.t(res, 'a practice bet needs an amount', app.c(public.host_practice(h, 'bet', 3, 0, why)), 'amount');
    r := public.host_practice(h, 'bet', 5, 250000, '  they   proved the cost ', 'Kendyl');
    b := public.board('testpass');
    res := app.t(res, 'the practice bet shows on the board: who, how much, which venture, why',
      (b->'practice'->'bet'->>'who') || '/' || (b->'practice'->'bet'->>'amount') || '/' || (b->'practice'->'bet'->>'name') || '/' || (b->'practice'->'bet'->>'reason'),
      'Kendyl/250000/Five/they proved the cost');
    res := app.t(res, 'the practice bet is no bet: not in the bets, not in the record, not in the count',
      ((select count(*) from app.investments) - n1)::text || '/' || ((select count(*) from app.investment_log) - n2)::text || '/' ||
      (select string_agg((x->>'total'), ',' order by (x->>'n')::int) from jsonb_array_elements(public.host_totals(h)->'ventures') x), '0/0/0,0,123457,0,0,0');
    res := app.t(res, 'the practice bet moves nobody''s money', app.money_left(public.me('tok-g'), 1), '376543');
    perform public.host_practice(h, 'clear');
    b := public.board('testpass');
    res := app.t(res, 'clearing the practice bet takes it off the board and leaves practice on', (b->'practice'->>'on') || '/' || (b->'practice'->'bet')::text, 'true/null');
    perform public.host_practice(h, 'bet', 5, 50000, why);
    perform public.host_practice(h, 'off');
    b := public.board('testpass');
    res := app.t(res, 'ending practice clears it and puts the welcome back', (b->'practice')::text || '/' || (b->>'scene'), 'null/welcome');
    res := app.t(res, 'after practice the real bet stands exactly as it was',
      (select count(*)::text || '/' || sum(amount)::text from app.investments) || '/' || ((select count(*) from app.investment_log) - n2)::text, '1/123457/0');

    -- who pitches, the card and the clock
    perform public.host_pitching(h, array[4, 3]);
    res := app.t(res, 'the board lists who pitches, in order', (select string_agg(x->>'n', ',' order by (x->>'order')::int) from jsonb_array_elements(public.board('testpass')->'lineup') x), '4,3');
    res := app.t(res, 'the pitch clock refuses a wrong host key', app.c(public.host_pitch('wrong', 4, 'up')), 'host');
    res := app.t(res, 'a venture that is not pitching cannot go up', app.c(public.host_pitch(h, 5, 'up')), 'not_pitching');
    res := app.t(res, 'the pitch clock refuses a phase it does not have', app.c(public.host_pitch(h, 4, 'encore')), 'phase');
    perform public.host_pitch(h, 4, 'up');
    b := public.board('testpass');
    res := app.t(res, 'a pitcher''s card goes on the board with the clock waiting',
      (b->>'scene') || '/' || (b->'pitch'->>'name') || '/' || (b->'pitch'->>'phase') || '/' || (b->'pitch'->>'order') || ' of ' || (b->'pitch'->>'of') || '/' || coalesce(b->'pitch'->>'ends_at', 'no clock'),
      'pitch/Four/up/1 of 2/no clock');
    perform public.host_pitch(h, 4, 'pitch');
    b := public.board('testpass');
    res := app.t(res, 'the pitch runs three minutes',
      (b->'pitch'->>'phase') || '/' || round(extract(epoch from ((b->'pitch'->>'ends_at')::timestamptz - (b->>'now')::timestamptz)))::text, 'pitch/180');
    perform public.host_pitch(h, 4, 'questions');
    b := public.board('testpass');
    res := app.t(res, 'the judges'' questions run three minutes',
      (b->'pitch'->>'phase') || '/' || round(extract(epoch from ((b->'pitch'->>'ends_at')::timestamptz - (b->>'now')::timestamptz)))::text, 'questions/180');
    perform public.host_pitch(h, 3, 'pitch', 0.5);
    b := public.board('testpass');
    res := app.t(res, 'the next pitcher replaces the card, and the clock takes another length',
      (b->'pitch'->>'name') || '/' || round(extract(epoch from ((b->'pitch'->>'ends_at')::timestamptz - (b->>'now')::timestamptz)))::text, 'Three/30');
    perform public.host_pitch(h, 3, 'off');
    b := public.board('testpass');
    res := app.t(res, 'taking the card down returns the board to the pitch list', (b->'pitch')::text || '/' || (b->>'scene'), 'null/lineup');

    -- judges: who is here, and a seat taken by a colleague
    perform public.host_present(h, 'Judge Two', false);
    res := app.t(res, 'the host screen shows each judge''s share',
      (select string_agg((x->>'name') || ' ' || (x->>'share'), ', ' order by x->>'name') from jsonb_array_elements(public.host_state(h)->'judges') x),
      'Judge One 5000000, Judge Two 0');
    perform public.host_present(h, 'Judge Two', true);
    res := app.t(res, 'renaming a judge refuses a wrong host key', app.c(public.host_judge('wrong', 'Judge Two', 'Colleague Smith')), 'host');
    res := app.t(res, 'a judge cannot take a name someone already has', app.c(public.host_judge(h, 'Judge Two', 'guest one')), 'taken');
    res := app.t(res, 'renaming needs a judge by that name', app.c(public.host_judge(h, 'Nobody Here', 'Colleague Smith')), 'who');
    perform public.host_judge(h, ' judge  two ', 'Colleague Smith');
    res := app.t(res, 'a colleague takes a judge''s seat: the same link, the new name, the same share',
      (public.me('tok-j2')->'person'->>'name') || '/' || app.money_held(public.me('tok-j2'), 3), 'Colleague Smith/5000000');

    -- the money for the reveal: the room puts Three ahead; the judges put Four on top
    perform public.invest('tok-sb', 3, 300000, why);
    perform public.host_round(h, 2, 'start', 22);
    perform public.invest('tok-sa', 4, 200000, why);
    perform public.host_round(h, 3, 'start', null);
    perform public.invest('tok-j1', 4, 1000000, why);

    -- nothing leaks before the reveal
    res := app.t(res, 'before the reveal the board carries no winner and no total', (public.board('tok-g')::text ~ hidden)::text, 'false');
    res := app.t(res, 'before the reveal the guide carries no total either', (public.guide('tok-g')::text ~ hidden)::text, 'false');
    res := app.t(res, 'the reveal refuses a wrong host key', app.c(public.host_prize('wrong', 'cx', 'name')), 'host');
    res := app.t(res, 'the reveal refuses a key that only opens the guide', app.c(public.host_prize('testpass', 'judgment', 'reveal')), 'host');
    res := app.t(res, 'the reveal refuses a prize it does not have', app.c(public.host_prize(h, 'best hat', 'name')), 'prize');
    res := app.t(res, 'the top prize cannot be revealed while a round is open', app.c(public.host_prize(h, 'judgment', 'reveal')), 'still_open');
    perform public.host_round(h, 1, 'stop'); perform public.host_round(h, 2, 'stop'); perform public.host_round(h, 3, 'stop');

    -- a prize the host enters: Best customer experience
    res := app.t(res, 'a prize with no winner entered cannot be revealed', app.c(public.host_prize(h, 'spark', 'reveal')), 'no_winner');
    res := app.t(res, 'a winner must be a real venture', app.c(public.host_prize(h, 'cx', 'set', '[{"n": 99}]'::jsonb)), 'no_venture');
    res := app.t(res, 'nobody enters the top prize by hand', app.c(public.host_prize(h, 'judgment', 'set', '[{"n": 3}]'::jsonb)), 'prize');
    perform public.host_prize(h, 'cx', 'set', '[{"n": 5}]'::jsonb, '14 tokens');
    b := public.board('tok-g');
    res := app.t(res, 'a winner the host has entered stays off the board', (b->'awards'->'prizes'->0->>'status') || '/' || (b::text ~ hidden)::text || '/' || (b->>'scene'), 'hidden/false/round');
    res := app.t(res, 'the host sees the winner they entered', public.host_state(h)->'prizes'->'prizes'->0->'winners'->0->>'name', 'Five');
    perform public.host_prize(h, 'cx', 'name');
    b := public.board('tok-g');
    res := app.t(res, 'naming a prize puts it on the board and holds the winner back',
      (b->>'scene') || '/' || (b->'awards'->>'current') || '/' || (b->'awards'->'prizes'->0->>'status') || '/' || (b::text ~ hidden)::text, 'awards/cx/named/false');
    perform public.host_prize(h, 'cx', 'reveal');
    b := public.board('tok-g');
    res := app.t(res, 'revealing it shows the winner and the count the host typed',
      (b->'awards'->'prizes'->0->'winners'->0->>'name') || '/' || (b->'awards'->'prizes'->0->'winners'->0->>'builder') || '/' || (b->'awards'->'prizes'->0->>'detail'), 'Five/E/14 tokens');
    res := app.t(res, 'one prize revealed leaves the other two closed',
      ((b->'awards'->'prizes'->1) ? 'winners')::text || '/' || ((b->'awards'->'prizes'->2) ? 'winners')::text || '/' || (b::text ~ '"(total|room|backers)"')::text, 'false/false/false');

    -- Most Spark points: a typed name, and a tie
    perform public.host_prize(h, 'spark', 'set', '[{"name": "  Typed   Name "}, {"n": 1}]'::jsonb, '1,240 Spark');
    perform public.host_prize(h, 'spark', 'reveal');
    b := public.board('tok-g');
    res := app.t(res, 'a winner can be a typed name, and a tie is two winners',
      (b->'awards'->>'current') || '/' || (b->'awards'->'prizes'->1->'winners'->0->>'name') || '/' || (b->'awards'->'prizes'->1->'winners'->1->>'builder'), 'spark/Typed Name/Stu A');

    -- Best AI Native Judgment: counted at the tap
    perform public.host_prize(h, 'judgment', 'name');
    res := app.t(res, 'naming the top prize still shows no total', (public.board('tok-g')::text ~ '"(total|room|backers)"')::text, 'false');
    perform public.host_prize(h, 'judgment', 'reveal');
    b := public.board('tok-g');
    res := app.t(res, 'the top prize is the most money, the room''s and the judges'' together',
      jsonb_array_length(b->'awards'->'prizes'->2->'winners')::text || '/' || (b->'awards'->'prizes'->2->'winners'->0->>'name') || '/' ||
      (b->'awards'->'prizes'->2->'winners'->0->>'total') || '/' || (b->'awards'->'prizes'->2->'winners'->0->>'room') || '/' ||
      (b->'awards'->'prizes'->2->'winners'->0->>'judges') || '/' || (b->'awards'->'prizes'->2->'winners'->0->>'backers'), '1/Four/1200000/200000/1000000/2');
    res := app.t(res, 'the reveal shows the winner''s total and nobody else''s', (select count(*)::text from regexp_matches(b::text, '"total"', 'g')), '1');
    perform public.host_prize(h, 'judgment', 'hide');
    b := public.board('tok-g');
    res := app.t(res, 'taking the top prize back closes it again', (b->'awards'->'prizes'->2->>'status') || '/' || (b::text ~ '"(total|room|backers)"')::text, 'hidden/false');
    perform public.host_round(h, 3, 'extend', 5);
    perform public.invest('tok-j2', 3, 776543, why);
    perform public.host_round(h, 3, 'stop');
    perform public.host_prize(h, 'judgment', 'reveal');
    res := app.t(res, 'a tie at the top is two winners',
      (select string_agg((x->>'name') || ' ' || (x->>'total'), ', ' order by (x->>'n')::int) from jsonb_array_elements(public.board('tok-g')->'awards'->'prizes'->2->'winners') x),
      'Three 1200000, Four 1200000');
    perform public.host_prize(h, null, 'all');
    res := app.t(res, 'all three prizes can share one board', public.board('tok-g')->'awards'->>'current', 'all');
    perform public.host_prize(h, null, 'title');
    res := app.t(res, 'the awards title card names no prize', (public.board('tok-g')->'awards'->'current')::text || '/' || (public.board('tok-g')->>'scene'), 'null/awards');
    perform public.host_prize(h, 'judgment', 'hide');
    perform public.host_wipe(h, 'bets');
    res := app.t(res, 'with no money placed there is no top prize to reveal', app.c(public.host_prize(h, 'judgment', 'reveal')), 'no_money');

    -- a fresh day
    perform public.host_stage(h, 'reset');
    b := public.board('testpass');
    res := app.t(res, 'resetting the stage clears the board, the practice bet and every prize',
      (b->>'scene') || '/' || (b->'practice')::text || '/' || (select string_agg(x->>'status', ',') from jsonb_array_elements(b->'awards'->'prizes') x) || '/' ||
      (select count(*)::text from app.settings where key in ('stage', 'practice', 'prizes')), 'welcome/null/hidden,hidden,hidden/0');

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the host and board test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $function$
;

CREATE OR REPLACE FUNCTION app.run_tests_judge_share()
 RETURNS TABLE(test text, ok boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb := '[]'::jsonb; h text := 'test-host-key'; why text := 'they proved the cost';
begin
  begin
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.cx_votes where true; delete from app.people; delete from app.ventures;
    delete from app.investment_log where true;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    insert into app.ventures (n, code, round, name, builder, is_spare) values (1, 'v0001', 1, 'One', 'A', false), (2, 'v0002', 2, 'Two', 'B', false);
    insert into app.people (token, role, name, email, venture_n, walk_round) values
      ('tok-j1', 'judge', 'Judge One', null, null, null), ('tok-j2', 'judge', 'Judge Two', null, null, null),
      ('tok-j3', 'judge', 'Judge Three', null, null, null), ('tok-j4', 'judge', 'Judge Four', null, null, null);

    res := app.t(res, 'judge share: each of four judges holds $5,000,000',
      app.money_held(public.me('tok-j1'), 3) || '/' || app.money_held(public.me('tok-j2'), 3) || '/' || app.money_held(public.me('tok-j3'), 3) || '/' || app.money_held(public.me('tok-j4'), 3),
      '5000000/5000000/5000000/5000000');
    perform public.host_present(h, 'Judge Four', false);
    res := app.t(res, 'judge share: a judge marked not here holds nothing, and nobody else''s share moves',
      app.money_held(public.me('tok-j1'), 3) || '/' || app.money_held(public.me('tok-j2'), 3) || '/' || app.money_held(public.me('tok-j4'), 3), '5000000/5000000/0');
    perform public.host_present(h, 'Judge Four', true);
    insert into app.people (token, role, name, email, venture_n, walk_round) values ('tok-j5', 'judge', 'Judge Five', null, null, null);
    res := app.t(res, 'judge share: one more judge is one more $5,000,000, and nobody else''s share moves',
      app.money_held(public.me('tok-j1'), 3) || '/' || app.money_held(public.me('tok-j5'), 3), '5000000/5000000');
    res := app.t(res, 'judge share: the host screen shows $5,000,000 beside every judge who is here',
      (select string_agg(distinct x->>'share', ',') from jsonb_array_elements(public.host_state(h)->'judges') x), '5000000');
    perform public.host_pitching(h, array[1]);
    perform public.host_pitch(h, 1, 'up'); perform public.host_pitch(h, 1, 'pitch');
    res := app.t(res, 'judge share: a judge can place all $5,000,000, and not a dollar more',
      app.c(public.invest('tok-j1', 1, 5000000, why)) || '/' || app.c(public.invest('tok-j2', 1, 5000001, why)), 'ok/over');

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the judge share test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $function$
;

CREATE OR REPLACE FUNCTION app.run_tests_link_only()
 RETURNS TABLE(test text, ok boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb := '[]'::jsonb; r jsonb; t1 text; ida uuid; h text := 'test-host-key'; why text := 'clear cost story';
begin
  begin
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.people; delete from app.ventures;
    delete from app.investment_log where true;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    insert into app.ventures (n, code, round, name, builder, is_spare) values
      (1, 'v0001', 1, 'One', 'Stu A', false), (2, 'v0002', 2, 'Two', 'Stu B', false), (3, 'v0003', 1, 'Three', 'C', false), (4, 'v0004', 2, 'Four', 'D', false);
    insert into app.people (token, role, name, email, venture_n, walk_round) values
      ('tok-sa', 'student', 'Stu A', 'a@example.edu', 1, 2), ('tok-sb', 'student', 'Stu B', 'b@example.edu', 2, 1),
      ('tok-g', 'guest', 'Guest One', null, null, null), ('tok-j1', 'judge', 'Judge One', null, null, null);
    insert into app.blocked (person_id, venture_n)
      select p.id, x.n from app.people p join (values ('tok-sa', 1), ('tok-sa', 2), ('tok-sb', 2), ('tok-sb', 1)) x (tok, n) on x.tok = p.token;
    select id into ida from app.people where token = 'tok-sa';
    perform public.host_round(h, 1, 'start', 22);
    perform public.host_round(h, 2, 'start', 22);
    perform public.invest('tok-sa', 4, 500000, 'they proved the cost');

    -- off, the default: exactly as before
    res := app.t(res, 'link only: off until the host turns it on', public.guide('testpass')->>'students_by_link', 'false');
    res := app.t(res, 'link only, off: the name list holds the students', jsonb_array_length(public.roster('testpass')->'people')::text, '2');
    res := app.t(res, 'link only, off: a student can be picked from the list', public.claim('testdoor', ida)->>'token', 'tok-sa');
    res := app.t(res, 'link only, off: a student''s name typed at the door is that student', public."join"('testdoor', 'stu a')->>'token', 'tok-sa');
    res := app.t(res, 'link only: the switch refuses a wrong host key', app.c(public.host_link_only('wrong', true)), 'host');
    res := app.t(res, 'link only: asking the switch changes nothing', public.host_link_only(h)->>'students_by_link', 'false');

    -- on
    res := app.t(res, 'link only: the host turns it on', public.host_link_only(h, true)->>'students_by_link', 'true');
    res := app.t(res, 'link only, on: the guide tells the app', public.guide('testpass')->>'students_by_link', 'true');
    res := app.t(res, 'link only, on: the name list holds no students', jsonb_array_length(public.roster('testpass')->'people')::text, '0');
    res := app.t(res, 'link only, on: a student cannot be picked', app.c(public.claim('testdoor', ida)), 'link_only');
    r := public."join"('testdoor', 'stu  A'); t1 := r->>'token';
    res := app.t(res, 'link only, on: a student''s name typed at the door opens a guest of its own',
      (r->'person'->>'role') || ' / ' || (r->'person'->>'name') || ' / ' || (t1 <> 'tok-sa')::text, 'guest / Stu A (guest) / true');
    res := app.t(res, 'link only, on: the app is told the name is a student''s', r->>'notice', 'student_name');
    res := app.t(res, 'link only, on: that guest holds a guest''s $500,000 a round', app.money_held(public.me(t1), 1) || '+' || app.money_held(public.me(t1), 2), '500000+500000');
    res := app.t(res, 'link only, on: that guest sees none of the student''s bets',
      jsonb_array_length(public.me(t1)->'investments')::text || ' / ' || (public.me(t1)::text like '%they proved the cost%')::text, '0 / false');
    res := app.t(res, 'link only, on: that guest cannot back the student''s own venture or partner', app.c(public.invest(t1, 1, 1000, why)) || '/' || app.c(public.invest(t1, 2, 1000, why)), 'own/own');
    res := app.t(res, 'link only, on: that guest''s bet is its own and leaves the student''s money alone', app.c(public.invest(t1, 3, 100000, why)) || ' / ' || app.money_left(public.me('tok-sa'), 2), 'ok / 500000');
    res := app.t(res, 'link only, on: the same name typed again is the same guest', ((public."join"('v0003', 'STU a')->>'token') = t1)::text, 'true');
    res := app.t(res, 'link only, on: the student''s own link still opens the student''s account',
      (public.me('tok-sa')->'person'->>'role') || ' / ' || jsonb_array_length(public.me('tok-sa')->'investments')::text, 'student / 1');
    res := app.t(res, 'link only, on: a mentor''s name still makes a guest', app.c(public."join"('testdoor', 'Grace Hopper')), 'ok');
    res := app.t(res, 'link only, on: a guest who came before is still that guest', public."join"('testdoor', 'guest one')->>'token', 'tok-g');
    res := app.t(res, 'link only, on: a judge''s name is still refused', app.c(public."join"('testdoor', 'judge one')), 'judge_link');
    perform public.host_link_only(h, false);   -- its own statement: the reads below must start after the change
    res := app.t(res, 'link only: the host turns it off and the name list is back',
      (public.guide('testpass')->>'students_by_link') || ' / ' || jsonb_array_length(public.roster('testpass')->'people')::text, 'false / 2');

    -- emptying the record of rehearsals
    res := app.t(res, 'the record refuses a wrong host key', app.c(public.host_wipe('wrong', 'log')), 'host');
    res := app.t(res, 'the record cannot be emptied while a bet stands', app.c(public.host_wipe(h, 'log')), 'bets_stand');
    perform public.host_wipe(h, 'bets');
    r := public.host_wipe(h, 'log');
    res := app.t(res, 'with no bet standing the record of rehearsals is emptied',
      (r->>'ok') || ' / ' || (select count(*)::text from app.investment_log), 'true / 0');

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the link-only test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $function$
;

CREATE OR REPLACE FUNCTION app.run_tests_profile_extras()
 RETURNS TABLE(test text, ok boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb := '[]'::jsonb; r jsonb; g jsonb; h text := 'test-host-key'; t0 timestamptz;
begin
  begin
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.people; delete from app.ventures;
    delete from app.investment_log where true;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    r := public.host_seed(h, jsonb_build_object('ventures', jsonb_build_array(
      jsonb_build_object('n', 1, 'code', 'v0001', 'round', 1, 'name', 'One', 'builder', 'Ada One', 'objective', 'An objective.',
        'linkedin', ' https://www.linkedin.com/in/ada-one ', 'canvas', jsonb_build_object('customer', 'A grower.', 'job', 'pick the mix.', 'pays', 'the right mix.')),
      jsonb_build_object('n', 2, 'code', 'v0002', 'round', 2, 'name', 'Two', 'builder', 'Ben Two', 'canvas', jsonb_build_object('job', 'only the job.')),
      jsonb_build_object('n', 3, 'code', 'v0003', 'round', 1, 'name', 'Three', 'builder', 'Cy Three', 'linkedin', '', 'canvas', 'not an object'))));
    res := app.t(res, 'extras: the seed takes ventures with the new fields', app.c(r) || '/' || (r->>'ventures'), 'ok/3');
    g := public.guide('testpass');
    res := app.t(res, 'extras: the guide carries a builder''s LinkedIn address, trimmed', g->'ventures'->0->>'linkedin', 'https://www.linkedin.com/in/ada-one');
    res := app.t(res, 'extras: the guide carries the three canvas sentences, as given',
      (g->'ventures'->0->'canvas'->>'customer') || '|' || (g->'ventures'->0->'canvas'->>'job') || '|' || (g->'ventures'->0->'canvas'->>'pays'), 'A grower.|pick the mix.|the right mix.');
    res := app.t(res, 'extras: a builder whose canvas lacks a part simply shows less',
      (g->'ventures'->1->'canvas')::text || '/' || coalesce(g->'ventures'->1->>'linkedin', 'none'), '{"job": "only the job."}/none');
    res := app.t(res, 'extras: an empty LinkedIn cell and a canvas that is not a set of parts are stored as nothing',
      coalesce(g->'ventures'->2->>'linkedin', 'none') || '/' || coalesce(g->'ventures'->2->>'canvas', 'none'), 'none/none');
    res := app.t(res, 'extras: without a key the guide gives none of it', app.c(public.guide('')) || '/' || app.c(public.guide('wrong')), 'no_entry/no_entry');
    res := app.t(res, 'extras: the host''s guide is still the guide', ((public.host_guide(h)->'ventures') = (g->'ventures'))::text, 'true');
    select max(updated_at) into t0 from app.ventures;
    update app.ventures set updated_at = updated_at - interval '1 hour';
    perform public.host_seed(h, jsonb_build_object('ventures', jsonb_build_array(
      jsonb_build_object('n', 1, 'code', 'v0001', 'round', 1, 'name', 'One', 'builder', 'Ada One', 'objective', 'An objective.',
        'linkedin', 'https://www.linkedin.com/in/ada-one', 'canvas', jsonb_build_object('customer', 'A grower.', 'job', 'pick the mix.', 'pays', 'the right mix.')))));
    res := app.t(res, 'extras: seeding a venture again with nothing changed does not move "Last changed"',
      ((select max(updated_at) from app.ventures) < t0)::text, 'true');
    perform public.host_seed(h, jsonb_build_object('ventures', jsonb_build_array(
      jsonb_build_object('n', 1, 'code', 'v0001', 'round', 1, 'name', 'One', 'builder', 'Ada One', 'objective', 'An objective.',
        'linkedin', 'https://www.linkedin.com/in/ada-one', 'canvas', jsonb_build_object('customer', 'A grower.', 'job', 'pick the mix.')))));
    res := app.t(res, 'extras: a canvas sentence the builder took out of their file leaves the guide at the next seed, and "Last changed" moves',
      (public.guide('testpass')->'ventures'->0->'canvas')::text || '/' || ((select max(updated_at) from app.ventures) >= t0)::text, '{"job": "pick the mix.", "customer": "A grower."}/true');

    res := app.t(res, 'extras: no picture until one is uploaded', coalesce(g->'ventures'->0->>'thumb', 'none'), 'none');
    res := app.t(res, 'extras: the picture''s address is set only by the host', app.c(public.host_thumb('testpass', 'v0001', 'thumb-v0001-x.jpg', 'https://signed/x')) || '/' || app.c(public.host_thumb('wrong', 'v0001', 'p', 'u')), 'host/host');
    res := app.t(res, 'extras: a picture needs a real venture', app.c(public.host_thumb(h, 'nope', 'p', 'u')), 'no_venture');
    perform public.host_thumb(h, 'V0001', 'thumb-v0001-x.jpg', 'https://signed/x');
    res := app.t(res, 'extras: the guide then carries the picture''s signed address, and never where it is stored',
      (public.guide('testpass')->'ventures'->0->>'thumb') || '/' || (public.guide('testpass')::text ~ 'thumb_path|thumb-v0001')::text, 'https://signed/x/false');
    perform public.host_pitching(h, array[1]);
    perform public.host_pitch(h, 1, 'up');
    res := app.t(res, 'extras: the pitcher''s card on the board carries their picture and their objective',
      (public.board('testpass')->'pitch'->>'thumb') || '/' || (public.board('testpass')->'pitch'->>'objective'), 'https://signed/x/An objective.');
    res := app.t(res, 'extras: the board without a key gives nothing', app.c(public.board('')), 'no_entry');
    perform public.host_thumb(h, 'v0001', '', '');
    res := app.t(res, 'extras: a picture can be taken down', coalesce(public.guide('testpass')->'ventures'->0->>'thumb', 'none'), 'none');

    res := app.t(res, 'the API role holds the function behind the picture''s address',
      (select string_agg(f, ',' order by f) from unnest(array['app.host_thumb(text,text,text,text)', 'app.guide(text)', 'app.host_guide(text)', 'app.board(text)']) f
        where not has_function_privilege('anon', f, 'execute')), null);

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the profile-extras test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $function$
;

CREATE OR REPLACE FUNCTION app.run_tests_spark_class()
 RETURNS TABLE(test text, ok boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb := '[]'::jsonb; h text := 'test-host-key';
begin
  begin
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.cx_votes where true; delete from app.people; delete from app.ventures;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    insert into app.ventures (n, code, round, name, builder, is_spare) values (1, 'v0001', 1, 'One', 'A', false);

    res := app.t(res, 'class Spark: with none loaded the guide has none', coalesce(public.guide('testpass')->>'spark_class', 'none'), 'none');
    perform public.host_seed(h, '{"spark_class": {"low": 1011, "high": 1523, "median": 1257, "detail": "who scored what", "names": ["A"]}}'::jsonb);
    res := app.t(res, 'class Spark: the guide carries the lowest, the highest and the middle, and nothing else of it',
      (public.guide('testpass')->'spark_class')::text, '{"low": 1011, "high": 1523, "median": 1257}');
    res := app.t(res, 'class Spark: the host''s guide gives the same', ((public.host_guide(h)->'spark_class') = (public.guide('testpass')->'spark_class'))::text, 'true');
    res := app.t(res, 'class Spark: without the key, none of it', app.c(public.guide('wrong')) || '/' || (public.guide('wrong')::text ~ '1257')::text, 'no_entry/false');
    res := app.t(res, 'class Spark: loading it leaves the ventures, the password and the door code as they were',
      jsonb_array_length(public.guide('testpass')->'ventures')::text || '/' || app.c(public.guide('testdoor')), '1/ok');
    perform public.host_seed(h, '{"spark_class": "high"}'::jsonb);
    res := app.t(res, 'class Spark: anything that is not three numbers takes it away', coalesce(public.guide('testpass')->>'spark_class', 'none'), 'none');

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the class Spark test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $function$
;

CREATE OR REPLACE FUNCTION app.run_tests_story()
 RETURNS TABLE(test text, ok boolean, detail text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare res jsonb := '[]'::jsonb; g jsonb; h text := 'test-host-key';
  st jsonb := '{"line": "It files the forms a grower dreads.", "why": "Why anyone wants it.", "learned": "What they learned.", "gave": "What they gave the class.", "src": {"line": "canvas.md line 3"}, "github": "stu-a", "source_commit": "abc1234"}';
begin
  begin
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.cx_votes where true; delete from app.people; delete from app.ventures;
    delete from app.investment_log where true;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    perform public.host_seed(h, jsonb_build_object('ventures', jsonb_build_array(
      jsonb_build_object('n', 1, 'code', 'v0001', 'round', 1, 'name', 'One', 'builder', 'Stu A', 'objective', 'The assignment sentence.', 'story', st, 'spark', 412),
      jsonb_build_object('n', 2, 'code', 'v0002', 'round', 2, 'name', 'Two', 'builder', 'Stu B', 'objective', 'Another.'),
      jsonb_build_object('n', 3, 'code', 'v0003', 'round', 1, 'name', 'Three', 'builder', 'Stu C', 'story', '"not an object"'::jsonb, 'spark', 'lots'))));

    g := public.guide('testpass');
    res := app.t(res, 'story: the guide carries a venture''s story as it was written', (g->'ventures'->0->'story'->>'line') || '/' || (g->'ventures'->0->'story'->>'learned') || '/' || (g->'ventures'->0->'story'->>'gave'),
      'It files the forms a grower dreads./What they learned./What they gave the class.');
    res := app.t(res, 'story: the proof behind it, the builder''s GitHub name and the commit never go in or out',
      (select string_agg(k, ',' order by k) from jsonb_object_keys(g->'ventures'->0->'story') k) || '/' || (g::text ~ 'canvas\.md|stu-a|abc1234')::text || '/' ||
      ((select story::text from app.ventures where n = 1) ~ 'canvas\.md|stu-a|abc1234')::text, 'gave,learned,line,why/false/false');
    res := app.t(res, 'story: the builder''s Spark is one number beside it', g->'ventures'->0->>'spark', '412');
    res := app.t(res, 'story: a venture with no story and no Spark has neither, and is still in the guide',
      coalesce(g->'ventures'->1->>'story', 'none') || '/' || coalesce(g->'ventures'->1->>'spark', 'none') || '/' || jsonb_array_length(g->'ventures')::text, 'none/none/3');
    res := app.t(res, 'story: anything that is not a story or not a number is not kept',
      coalesce(g->'ventures'->2->>'story', 'none') || '/' || coalesce(g->'ventures'->2->>'spark', 'none'), 'none/none');
    res := app.t(res, 'story: the host''s guide gives the same', ((public.host_guide(h)->'ventures') = (g->'ventures'))::text, 'true');
    res := app.t(res, 'story: without the key, none of it',
      app.c(public.guide('')) || '/' || app.c(public.guide('wrong')) || '/' || (public.guide('wrong')::text ~ 'grower|412')::text, 'no_entry/no_entry/false');
    perform public.host_pitching(h, array[1, 2]);
    perform public.host_pitch(h, 1, 'up');
    res := app.t(res, 'story: the pitcher''s card on the board carries the story''s one sentence, and nothing else of it',
      (public.board('testpass')->'pitch'->>'lead') || '/' || (public.board('testpass')::text ~ 'What they learned|Why anyone')::text, 'It files the forms a grower dreads./false');
    perform public.host_pitch(h, 2, 'up');
    res := app.t(res, 'story: a pitcher with no story has no sentence on the card', coalesce(public.board('testpass')->'pitch'->>'lead', 'none'), 'none');
    perform public.host_seed(h, jsonb_build_object('ventures', jsonb_build_array(
      jsonb_build_object('n', 1, 'code', 'v0001', 'round', 1, 'name', 'One', 'builder', 'Stu A', 'objective', 'The assignment sentence.', 'story', jsonb_build_object('line', 'A new sentence.'), 'spark', 430))));
    res := app.t(res, 'story: loading again replaces the story and the Spark, and moves nothing else',
      (public.guide('testpass')->'ventures'->0->'story'->>'line') || '/' || (public.guide('testpass')->'ventures'->0->>'spark') || '/' || (public.guide('testpass')->'ventures'->0->>'objective') || '/' || (public.guide('testpass')->'ventures'->1->>'name'),
      'A new sentence./430/The assignment sentence./Two');

    res := app.t(res, 'the API role still holds the guide, the host''s guide, the board and the seed',
      (select string_agg(f, ',' order by f) from unnest(array['app.guide(text)', 'app.host_guide(text)', 'app.board(text)', 'app.host_seed(text,jsonb)']) f where not has_function_privilege('anon', f, 'execute')), null);

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the story test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $function$
;

CREATE OR REPLACE FUNCTION app.set_json(p_key text, p jsonb)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  insert into app.settings (key, value) values (p_key, p::text)
  on conflict (key) do update set value = excluded.value
$function$
;

CREATE OR REPLACE FUNCTION app.setting_json(p_key text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select s.value::jsonb from app.settings s where s.key = p_key), '{}'::jsonb)
$function$
;

CREATE OR REPLACE FUNCTION app.stage_set(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare st jsonb := jsonb_strip_nulls(app.setting_json('stage') || p);
begin
  perform app.set_json('stage', st);
  return st;
end $function$
;

CREATE OR REPLACE FUNCTION app.t(res jsonb, p_name text, p_got text, p_want text)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select res || jsonb_build_array(jsonb_build_object('test', p_name, 'ok', p_got is not distinct from p_want,
                                                      'detail', case when p_got is distinct from p_want
                                                                     then 'got ' || coalesce(p_got, 'null') || ', wanted ' || coalesce(p_want, 'null') else '' end))
$function$
;

CREATE OR REPLACE FUNCTION app.winners_json(p jsonb)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(case when x.e ? 'n'
                                 then coalesce((select jsonb_build_object('n', v.n, 'name', v.name, 'builder', v.builder, 'photo', v.photo_url)
                                                from app.ventures v where v.n = (x.e->>'n')::int), '{}'::jsonb) || (x.e - 'n')
                                 else x.e end order by x.ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(p, '[]'::jsonb)) with ordinality as x (e, ord)
$function$
;

CREATE OR REPLACE FUNCTION public.board(p_key text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.board(p_key) $function$
;

CREATE OR REPLACE FUNCTION public.claim(p_key text, p_person uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.claim(p_key, p_person) $function$
;

CREATE OR REPLACE FUNCTION public.cx_vote(p_token text, p_venture integer)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.cx_vote(p_token, p_venture) $function$
;

CREATE OR REPLACE FUNCTION public.enter(p_key text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.enter(p_key) $function$
;

CREATE OR REPLACE FUNCTION public.guide(p_key text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.guide(p_key) $function$
;

CREATE OR REPLACE FUNCTION public.host_away(p_host text, p_n integer, p_on boolean)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_away(p_host, p_n, p_on) $function$
;

CREATE OR REPLACE FUNCTION public.host_feedback_only(p_host text, p_n integer, p_on boolean)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_feedback_only(p_host, p_n, p_on) $function$
;

CREATE OR REPLACE FUNCTION public.host_guide(p_host text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.host_guide(p_host) $function$
;

CREATE OR REPLACE FUNCTION public.host_judge(p_host text, p_name text, p_new_name text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_judge(p_host, p_name, p_new_name) $function$
;

CREATE OR REPLACE FUNCTION public.host_ledger(p_host text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.host_ledger(p_host) $function$
;

CREATE OR REPLACE FUNCTION public.host_link_only(p_host text, p_on boolean DEFAULT NULL::boolean)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_link_only(p_host, p_on) $function$
;

CREATE OR REPLACE FUNCTION public.host_mark_sim(p_host text, p_tokens text[])
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_mark_sim(p_host, p_tokens) $function$
;

CREATE OR REPLACE FUNCTION public.host_ok(p_host text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.host_ok(p_host) $function$
;

CREATE OR REPLACE FUNCTION public.host_people(p_host text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.host_people(p_host) $function$
;

CREATE OR REPLACE FUNCTION public.host_person_photo(p_host text, p_token text, p_path text, p_url text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_person_photo(p_host, p_token, p_path, p_url) $function$
;

CREATE OR REPLACE FUNCTION public.host_photo(p_host text, p_code text, p_path text, p_url text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_photo(p_host, p_code, p_path, p_url) $function$
;

CREATE OR REPLACE FUNCTION public.host_picks(p_host text, p_ns integer[])
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_picks(p_host, p_ns) $function$
;

CREATE OR REPLACE FUNCTION public.host_pitch(p_host text, p_n integer, p_phase text, p_minutes numeric DEFAULT 3)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_pitch(p_host, p_n, p_phase, p_minutes) $function$
;

CREATE OR REPLACE FUNCTION public.host_pitching(p_host text, p_ns integer[])
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_pitching(p_host, p_ns) $function$
;

CREATE OR REPLACE FUNCTION public.host_practice(p_host text, p_action text, p_venture integer DEFAULT NULL::integer, p_amount bigint DEFAULT NULL::bigint, p_reason text DEFAULT NULL::text, p_who text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_practice(p_host, p_action, p_venture, p_amount, p_reason, p_who) $function$
;

CREATE OR REPLACE FUNCTION public.host_present(p_host text, p_name text, p_present boolean)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_present(p_host, p_name, p_present) $function$
;

CREATE OR REPLACE FUNCTION public.host_prize(p_host text, p_prize text, p_action text, p_winners jsonb DEFAULT NULL::jsonb, p_detail text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_prize(p_host, p_prize, p_action, p_winners, p_detail) $function$
;

CREATE OR REPLACE FUNCTION public.host_propose(p_host text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.host_propose(p_host) $function$
;

CREATE OR REPLACE FUNCTION public.host_round(p_host text, p_round integer, p_action text, p_minutes numeric DEFAULT 22)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_round(p_host, p_round, p_action, p_minutes) $function$
;

CREATE OR REPLACE FUNCTION public.host_seed(p_host text, p jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_seed(p_host, p) $function$
;

CREATE OR REPLACE FUNCTION public.host_stage(p_host text, p_scene text, p_round integer DEFAULT NULL::integer)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_stage(p_host, p_scene, p_round) $function$
;

CREATE OR REPLACE FUNCTION public.host_state(p_host text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.host_state(p_host) $function$
;

CREATE OR REPLACE FUNCTION public.host_thumb(p_host text, p_code text, p_path text, p_url text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_thumb(p_host, p_code, p_path, p_url) $function$
;

CREATE OR REPLACE FUNCTION public.host_totals(p_host text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.host_totals(p_host) $function$
;

CREATE OR REPLACE FUNCTION public.host_wipe(p_host text, p_what text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app.host_wipe(p_host, p_what) $function$
;

CREATE OR REPLACE FUNCTION public.invest(p_token text, p_venture integer, p_amount bigint, p_reason text DEFAULT ''::text, p_followup boolean DEFAULT false, p_contact text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select case when app.feedback_only(p_venture)
              then jsonb_build_object('ok', false, 'code', 'feedback_only', 'message', 'This venture takes feedback, not money. Leave its builder a note.')
              else app.invest(p_token, p_venture, p_amount, p_reason, p_followup, p_contact) end
$function$
;

CREATE OR REPLACE FUNCTION public."join"(p_key text, p_name text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select app."join"(p_key, p_name) $function$
;

CREATE OR REPLACE FUNCTION public.me(p_token text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.me(p_token) $function$
;

CREATE OR REPLACE FUNCTION public.note(p_token text, p_venture integer, p_body text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select case when app.feedback_only(p_venture) then app.feedback(p_token, p_venture, p_body) else app.note(p_token, p_venture, p_body) end
$function$
;

CREATE OR REPLACE FUNCTION public.roster(p_key text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select app.roster(p_key) $function$
;

-- primary keys, unique and check constraints
alter table app.blocked add constraint blocked_pkey PRIMARY KEY (person_id, venture_n);
alter table app.cx_votes add constraint cx_votes_pkey PRIMARY KEY (person_id);
alter table app.investment_log add constraint investment_log_pkey PRIMARY KEY (id);
alter table app.investments add constraint investments_amount_check CHECK ((amount > 0));
alter table app.investments add constraint investments_pkey PRIMARY KEY (id);
alter table app.investments add constraint investments_person_id_venture_n_key UNIQUE (person_id, venture_n);
alter table app.notes add constraint notes_pkey PRIMARY KEY (id);
alter table app.notes add constraint notes_person_id_venture_n_key UNIQUE (person_id, venture_n);
alter table app.people add constraint people_role_check CHECK ((role = ANY (ARRAY['student'::text, 'guest'::text, 'judge'::text])));
alter table app.people add constraint people_walk_round_check CHECK ((walk_round = ANY (ARRAY[1, 2])));
alter table app.people add constraint people_pkey PRIMARY KEY (id);
alter table app.people add constraint people_name_key_unique UNIQUE (name_key);
alter table app.people add constraint people_token_key UNIQUE (token);
alter table app.rounds add constraint rounds_round_check CHECK ((round = ANY (ARRAY[1, 2, 3])));
alter table app.rounds add constraint rounds_pkey PRIMARY KEY (round);
alter table app.settings add constraint settings_pkey PRIMARY KEY (key);
alter table app.ventures add constraint ventures_round_check CHECK ((round = ANY (ARRAY[1, 2])));
alter table app.ventures add constraint ventures_pkey PRIMARY KEY (n);
alter table app.ventures add constraint ventures_code_key UNIQUE (code);

-- foreign keys
alter table app.blocked add constraint blocked_person_id_fkey FOREIGN KEY (person_id) REFERENCES app.people(id) ON DELETE CASCADE;
alter table app.blocked add constraint blocked_venture_n_fkey FOREIGN KEY (venture_n) REFERENCES app.ventures(n) ON UPDATE CASCADE ON DELETE CASCADE;
alter table app.cx_votes add constraint cx_votes_person_id_fkey FOREIGN KEY (person_id) REFERENCES app.people(id) ON DELETE CASCADE;
alter table app.cx_votes add constraint cx_votes_venture_n_fkey FOREIGN KEY (venture_n) REFERENCES app.ventures(n) ON UPDATE CASCADE ON DELETE CASCADE;
alter table app.investments add constraint investments_person_id_fkey FOREIGN KEY (person_id) REFERENCES app.people(id) ON DELETE CASCADE;
alter table app.investments add constraint investments_round_fkey FOREIGN KEY (round) REFERENCES app.rounds(round);
alter table app.investments add constraint investments_venture_n_fkey FOREIGN KEY (venture_n) REFERENCES app.ventures(n) ON UPDATE CASCADE;
alter table app.notes add constraint notes_person_id_fkey FOREIGN KEY (person_id) REFERENCES app.people(id) ON DELETE CASCADE;
alter table app.notes add constraint notes_venture_n_fkey FOREIGN KEY (venture_n) REFERENCES app.ventures(n) ON UPDATE CASCADE;
alter table app.people add constraint people_venture_n_fkey FOREIGN KEY (venture_n) REFERENCES app.ventures(n) ON UPDATE CASCADE ON DELETE SET NULL;

-- other indexes
CREATE INDEX blocked_venture ON app.blocked USING btree (venture_n);
CREATE INDEX cx_votes_venture ON app.cx_votes USING btree (venture_n);
CREATE INDEX investments_round ON app.investments USING btree (round);
CREATE INDEX investments_venture ON app.investments USING btree (venture_n);
CREATE INDEX notes_venture ON app.notes USING btree (venture_n);
CREATE INDEX people_venture ON app.people USING btree (venture_n);

-- row level security
alter table app.blocked enable row level security;
alter table app.cx_votes enable row level security;
alter table app.investment_log enable row level security;
alter table app.investments enable row level security;
alter table app.notes enable row level security;
alter table app.people enable row level security;
alter table app.rounds enable row level security;
alter table app.settings enable row level security;
alter table app.ventures enable row level security;

-- policies
create policy "no direct access" on app.blocked as permissive for all to anon, authenticated using (false) with check (false);
create policy "no direct access" on app.cx_votes as permissive for all to public using (false) with check (false);
create policy "no direct access" on app.investment_log as permissive for all to anon, authenticated using (false) with check (false);
create policy "no direct access" on app.investments as permissive for all to anon, authenticated using (false) with check (false);
create policy "no direct access" on app.notes as permissive for all to anon, authenticated using (false) with check (false);
create policy "no direct access" on app.people as permissive for all to anon, authenticated using (false) with check (false);
create policy "no direct access" on app.rounds as permissive for all to anon, authenticated using (false) with check (false);
create policy "no direct access" on app.settings as permissive for all to anon, authenticated using (false) with check (false);
create policy "no direct access" on app.ventures as permissive for all to anon, authenticated using (false) with check (false);

-- table grants
revoke all on table app.blocked from public, anon, authenticated, service_role;
revoke all on table app.cx_votes from public, anon, authenticated, service_role;
revoke all on table app.investment_log from public, anon, authenticated, service_role;
revoke all on table app.investments from public, anon, authenticated, service_role;
revoke all on table app.notes from public, anon, authenticated, service_role;
revoke all on table app.people from public, anon, authenticated, service_role;
revoke all on table app.rounds from public, anon, authenticated, service_role;
revoke all on table app.settings from public, anon, authenticated, service_role;
revoke all on table app.ventures from public, anon, authenticated, service_role;

-- column grants
-- none

-- function grants
revoke all on function app.access(p_key text) from public, anon, authenticated, service_role;
revoke all on function app.account(p_id uuid) from public, anon, authenticated, service_role;
revoke all on function app.board(p_key text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.board(p_key text) to anon;
grant EXECUTE on function app.board(p_key text) to service_role;
revoke all on function app.c(r jsonb) from public, anon, authenticated, service_role;
revoke all on function app.card(p_n integer) from public, anon, authenticated, service_role;
revoke all on function app.claim(p_key text, p_person uuid) from public, anon, authenticated, service_role;
grant EXECUTE on function app.claim(p_key text, p_person uuid) to anon;
grant EXECUTE on function app.claim(p_key text, p_person uuid) to service_role;
revoke all on function app.classmates_json() from public, anon, authenticated, service_role;
revoke all on function app.cx_json(p_id uuid) from public, anon, authenticated, service_role;
revoke all on function app.cx_leaders() from public, anon, authenticated, service_role;
revoke all on function app.cx_state() from public, anon, authenticated, service_role;
revoke all on function app.cx_vote(p_token text, p_venture integer) from public, anon, authenticated, service_role;
grant EXECUTE on function app.cx_vote(p_token text, p_venture integer) to anon;
grant EXECUTE on function app.cx_vote(p_token text, p_venture integer) to service_role;
revoke all on function app.enter(p_key text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.enter(p_key text) to anon;
grant EXECUTE on function app.enter(p_key text) to service_role;
revoke all on function app.err(p_code text, p_message text) from public, anon, authenticated, service_role;
revoke all on function app.feedback(p_token text, p_venture integer, p_body text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.feedback(p_token text, p_venture integer, p_body text) to anon;
grant EXECUTE on function app.feedback(p_token text, p_venture integer, p_body text) to service_role;
revoke all on function app.feedback_only(p_n integer) from public, anon, authenticated, service_role;
grant EXECUTE on function app.feedback_only(p_n integer) to anon;
grant EXECUTE on function app.feedback_only(p_n integer) to service_role;
revoke all on function app.guide(p_key text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.guide(p_key text) to anon;
grant EXECUTE on function app.guide(p_key text) to service_role;
revoke all on function app.host_away(p_host text, p_n integer, p_on boolean) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_away(p_host text, p_n integer, p_on boolean) to anon;
grant EXECUTE on function app.host_away(p_host text, p_n integer, p_on boolean) to service_role;
revoke all on function app.host_feedback_only(p_host text, p_n integer, p_on boolean) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_feedback_only(p_host text, p_n integer, p_on boolean) to anon;
grant EXECUTE on function app.host_feedback_only(p_host text, p_n integer, p_on boolean) to service_role;
revoke all on function app.host_guide(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_guide(p_host text) to anon;
grant EXECUTE on function app.host_guide(p_host text) to service_role;
revoke all on function app.host_judge(p_host text, p_name text, p_new_name text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_judge(p_host text, p_name text, p_new_name text) to anon;
grant EXECUTE on function app.host_judge(p_host text, p_name text, p_new_name text) to service_role;
revoke all on function app.host_ledger(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_ledger(p_host text) to anon;
grant EXECUTE on function app.host_ledger(p_host text) to service_role;
revoke all on function app.host_link_only(p_host text, p_on boolean) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_link_only(p_host text, p_on boolean) to anon;
grant EXECUTE on function app.host_link_only(p_host text, p_on boolean) to service_role;
revoke all on function app.host_mark_sim(p_host text, p_tokens text[]) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_mark_sim(p_host text, p_tokens text[]) to anon;
grant EXECUTE on function app.host_mark_sim(p_host text, p_tokens text[]) to service_role;
revoke all on function app.host_ok(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_ok(p_host text) to anon;
grant EXECUTE on function app.host_ok(p_host text) to service_role;
revoke all on function app.host_people(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_people(p_host text) to anon;
grant EXECUTE on function app.host_people(p_host text) to service_role;
revoke all on function app.host_person_photo(p_host text, p_token text, p_path text, p_url text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_person_photo(p_host text, p_token text, p_path text, p_url text) to anon;
grant EXECUTE on function app.host_person_photo(p_host text, p_token text, p_path text, p_url text) to service_role;
revoke all on function app.host_photo(p_host text, p_code text, p_path text, p_url text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_photo(p_host text, p_code text, p_path text, p_url text) to anon;
grant EXECUTE on function app.host_photo(p_host text, p_code text, p_path text, p_url text) to service_role;
revoke all on function app.host_picks(p_host text, p_ns integer[]) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_picks(p_host text, p_ns integer[]) to anon;
grant EXECUTE on function app.host_picks(p_host text, p_ns integer[]) to service_role;
revoke all on function app.host_pitch(p_host text, p_n integer, p_phase text, p_minutes numeric) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_pitch(p_host text, p_n integer, p_phase text, p_minutes numeric) to anon;
grant EXECUTE on function app.host_pitch(p_host text, p_n integer, p_phase text, p_minutes numeric) to service_role;
revoke all on function app.host_pitching(p_host text, p_ns integer[]) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_pitching(p_host text, p_ns integer[]) to anon;
grant EXECUTE on function app.host_pitching(p_host text, p_ns integer[]) to service_role;
revoke all on function app.host_practice(p_host text, p_action text, p_venture integer, p_amount bigint, p_reason text, p_who text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_practice(p_host text, p_action text, p_venture integer, p_amount bigint, p_reason text, p_who text) to anon;
grant EXECUTE on function app.host_practice(p_host text, p_action text, p_venture integer, p_amount bigint, p_reason text, p_who text) to service_role;
revoke all on function app.host_present(p_host text, p_name text, p_present boolean) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_present(p_host text, p_name text, p_present boolean) to anon;
grant EXECUTE on function app.host_present(p_host text, p_name text, p_present boolean) to service_role;
revoke all on function app.host_prize(p_host text, p_prize text, p_action text, p_winners jsonb, p_detail text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_prize(p_host text, p_prize text, p_action text, p_winners jsonb, p_detail text) to anon;
grant EXECUTE on function app.host_prize(p_host text, p_prize text, p_action text, p_winners jsonb, p_detail text) to service_role;
revoke all on function app.host_propose(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_propose(p_host text) to anon;
grant EXECUTE on function app.host_propose(p_host text) to service_role;
revoke all on function app.host_round(p_host text, p_round integer, p_action text, p_minutes numeric) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_round(p_host text, p_round integer, p_action text, p_minutes numeric) to anon;
grant EXECUTE on function app.host_round(p_host text, p_round integer, p_action text, p_minutes numeric) to service_role;
revoke all on function app.host_seed(p_host text, p jsonb) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_seed(p_host text, p jsonb) to anon;
grant EXECUTE on function app.host_seed(p_host text, p jsonb) to service_role;
revoke all on function app.host_stage(p_host text, p_scene text, p_round integer) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_stage(p_host text, p_scene text, p_round integer) to anon;
grant EXECUTE on function app.host_stage(p_host text, p_scene text, p_round integer) to service_role;
revoke all on function app.host_state(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_state(p_host text) to anon;
grant EXECUTE on function app.host_state(p_host text) to service_role;
revoke all on function app.host_thumb(p_host text, p_code text, p_path text, p_url text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_thumb(p_host text, p_code text, p_path text, p_url text) to anon;
grant EXECUTE on function app.host_thumb(p_host text, p_code text, p_path text, p_url text) to service_role;
revoke all on function app.host_totals(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_totals(p_host text) to anon;
grant EXECUTE on function app.host_totals(p_host text) to service_role;
revoke all on function app.host_wipe(p_host text, p_what text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.host_wipe(p_host text, p_what text) to anon;
grant EXECUTE on function app.host_wipe(p_host text, p_what text) to service_role;
revoke all on function app.invest(p_token text, p_venture integer, p_amount bigint, p_reason text, p_followup boolean, p_contact text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.invest(p_token text, p_venture integer, p_amount bigint, p_reason text, p_followup boolean, p_contact text) to anon;
grant EXECUTE on function app.invest(p_token text, p_venture integer, p_amount bigint, p_reason text, p_followup boolean, p_contact text) to service_role;
revoke all on function app.is_host(p text) from public, anon, authenticated, service_role;
revoke all on function app.is_open(p_round integer) from public, anon, authenticated, service_role;
revoke all on function app."join"(p_key text, p_name text) from public, anon, authenticated, service_role;
grant EXECUTE on function app."join"(p_key text, p_name text) to anon;
grant EXECUTE on function app."join"(p_key text, p_name text) to service_role;
revoke all on function app.lineup() from public, anon, authenticated, service_role;
revoke all on function app.link_only() from public, anon, authenticated, service_role;
revoke all on function app.me(p_token text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.me(p_token text) to anon;
grant EXECUTE on function app.me(p_token text) to service_role;
revoke all on function app.money_held(r jsonb, p_round integer) from public, anon, authenticated, service_role;
revoke all on function app.money_left(r jsonb, p_round integer) from public, anon, authenticated, service_role;
revoke all on function app.norm(p text) from public, anon, authenticated, service_role;
revoke all on function app.note(p_token text, p_venture integer, p_body text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.note(p_token text, p_venture integer, p_body text) to anon;
grant EXECUTE on function app.note(p_token text, p_venture integer, p_body text) to service_role;
revoke all on function app.person_json(me app.people) from public, anon, authenticated, service_role;
revoke all on function app.picks() from public, anon, authenticated, service_role;
revoke all on function app.practice_json() from public, anon, authenticated, service_role;
revoke all on function app.prizes_json(p_all boolean) from public, anon, authenticated, service_role;
revoke all on function app.roster(p_key text) from public, anon, authenticated, service_role;
grant EXECUTE on function app.roster(p_key text) to anon;
grant EXECUTE on function app.roster(p_key text) to service_role;
revoke all on function app.round_money(p_role text, p_walk_round integer, p_present boolean, p_round integer) from public, anon, authenticated, service_role;
revoke all on function app.rounds_json() from public, anon, authenticated, service_role;
revoke all on function app.run_tests() from public, anon, authenticated, service_role;
revoke all on function app.run_tests_away() from public, anon, authenticated, service_role;
revoke all on function app.run_tests_classmates() from public, anon, authenticated, service_role;
revoke all on function app.run_tests_core() from public, anon, authenticated, service_role;
revoke all on function app.run_tests_cx_vote() from public, anon, authenticated, service_role;
revoke all on function app.run_tests_feedback_only() from public, anon, authenticated, service_role;
revoke all on function app.run_tests_fewer_taps() from public, anon, authenticated, service_role;
revoke all on function app.run_tests_host_board() from public, anon, authenticated, service_role;
revoke all on function app.run_tests_judge_share() from public, anon, authenticated, service_role;
revoke all on function app.run_tests_link_only() from public, anon, authenticated, service_role;
revoke all on function app.run_tests_profile_extras() from public, anon, authenticated, service_role;
revoke all on function app.run_tests_spark_class() from public, anon, authenticated, service_role;
revoke all on function app.run_tests_story() from public, anon, authenticated, service_role;
revoke all on function app.set_json(p_key text, p jsonb) from public, anon, authenticated, service_role;
revoke all on function app.setting_json(p_key text) from public, anon, authenticated, service_role;
revoke all on function app.stage_set(p jsonb) from public, anon, authenticated, service_role;
revoke all on function app.t(res jsonb, p_name text, p_got text, p_want text) from public, anon, authenticated, service_role;
revoke all on function app.winners_json(p jsonb) from public, anon, authenticated, service_role;
revoke all on function public.board(p_key text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.board(p_key text) to anon;
grant EXECUTE on function public.board(p_key text) to service_role;
revoke all on function public.claim(p_key text, p_person uuid) from public, anon, authenticated, service_role;
grant EXECUTE on function public.claim(p_key text, p_person uuid) to anon;
grant EXECUTE on function public.claim(p_key text, p_person uuid) to service_role;
revoke all on function public.cx_vote(p_token text, p_venture integer) from public, anon, authenticated, service_role;
grant EXECUTE on function public.cx_vote(p_token text, p_venture integer) to anon;
grant EXECUTE on function public.cx_vote(p_token text, p_venture integer) to service_role;
revoke all on function public.enter(p_key text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.enter(p_key text) to anon;
grant EXECUTE on function public.enter(p_key text) to service_role;
revoke all on function public.guide(p_key text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.guide(p_key text) to anon;
grant EXECUTE on function public.guide(p_key text) to service_role;
revoke all on function public.host_away(p_host text, p_n integer, p_on boolean) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_away(p_host text, p_n integer, p_on boolean) to anon;
grant EXECUTE on function public.host_away(p_host text, p_n integer, p_on boolean) to service_role;
revoke all on function public.host_feedback_only(p_host text, p_n integer, p_on boolean) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_feedback_only(p_host text, p_n integer, p_on boolean) to anon;
grant EXECUTE on function public.host_feedback_only(p_host text, p_n integer, p_on boolean) to service_role;
revoke all on function public.host_guide(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_guide(p_host text) to anon;
grant EXECUTE on function public.host_guide(p_host text) to service_role;
revoke all on function public.host_judge(p_host text, p_name text, p_new_name text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_judge(p_host text, p_name text, p_new_name text) to anon;
grant EXECUTE on function public.host_judge(p_host text, p_name text, p_new_name text) to service_role;
revoke all on function public.host_ledger(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_ledger(p_host text) to anon;
grant EXECUTE on function public.host_ledger(p_host text) to service_role;
revoke all on function public.host_link_only(p_host text, p_on boolean) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_link_only(p_host text, p_on boolean) to anon;
grant EXECUTE on function public.host_link_only(p_host text, p_on boolean) to service_role;
revoke all on function public.host_mark_sim(p_host text, p_tokens text[]) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_mark_sim(p_host text, p_tokens text[]) to anon;
grant EXECUTE on function public.host_mark_sim(p_host text, p_tokens text[]) to service_role;
revoke all on function public.host_ok(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_ok(p_host text) to anon;
grant EXECUTE on function public.host_ok(p_host text) to service_role;
revoke all on function public.host_people(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_people(p_host text) to anon;
grant EXECUTE on function public.host_people(p_host text) to service_role;
revoke all on function public.host_person_photo(p_host text, p_token text, p_path text, p_url text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_person_photo(p_host text, p_token text, p_path text, p_url text) to anon;
grant EXECUTE on function public.host_person_photo(p_host text, p_token text, p_path text, p_url text) to service_role;
revoke all on function public.host_photo(p_host text, p_code text, p_path text, p_url text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_photo(p_host text, p_code text, p_path text, p_url text) to anon;
grant EXECUTE on function public.host_photo(p_host text, p_code text, p_path text, p_url text) to service_role;
revoke all on function public.host_picks(p_host text, p_ns integer[]) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_picks(p_host text, p_ns integer[]) to anon;
grant EXECUTE on function public.host_picks(p_host text, p_ns integer[]) to service_role;
revoke all on function public.host_pitch(p_host text, p_n integer, p_phase text, p_minutes numeric) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_pitch(p_host text, p_n integer, p_phase text, p_minutes numeric) to anon;
grant EXECUTE on function public.host_pitch(p_host text, p_n integer, p_phase text, p_minutes numeric) to service_role;
revoke all on function public.host_pitching(p_host text, p_ns integer[]) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_pitching(p_host text, p_ns integer[]) to anon;
grant EXECUTE on function public.host_pitching(p_host text, p_ns integer[]) to service_role;
revoke all on function public.host_practice(p_host text, p_action text, p_venture integer, p_amount bigint, p_reason text, p_who text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_practice(p_host text, p_action text, p_venture integer, p_amount bigint, p_reason text, p_who text) to anon;
grant EXECUTE on function public.host_practice(p_host text, p_action text, p_venture integer, p_amount bigint, p_reason text, p_who text) to service_role;
revoke all on function public.host_present(p_host text, p_name text, p_present boolean) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_present(p_host text, p_name text, p_present boolean) to anon;
grant EXECUTE on function public.host_present(p_host text, p_name text, p_present boolean) to service_role;
revoke all on function public.host_prize(p_host text, p_prize text, p_action text, p_winners jsonb, p_detail text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_prize(p_host text, p_prize text, p_action text, p_winners jsonb, p_detail text) to anon;
grant EXECUTE on function public.host_prize(p_host text, p_prize text, p_action text, p_winners jsonb, p_detail text) to service_role;
revoke all on function public.host_propose(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_propose(p_host text) to anon;
grant EXECUTE on function public.host_propose(p_host text) to service_role;
revoke all on function public.host_round(p_host text, p_round integer, p_action text, p_minutes numeric) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_round(p_host text, p_round integer, p_action text, p_minutes numeric) to anon;
grant EXECUTE on function public.host_round(p_host text, p_round integer, p_action text, p_minutes numeric) to service_role;
revoke all on function public.host_seed(p_host text, p jsonb) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_seed(p_host text, p jsonb) to anon;
grant EXECUTE on function public.host_seed(p_host text, p jsonb) to service_role;
revoke all on function public.host_stage(p_host text, p_scene text, p_round integer) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_stage(p_host text, p_scene text, p_round integer) to anon;
grant EXECUTE on function public.host_stage(p_host text, p_scene text, p_round integer) to service_role;
revoke all on function public.host_state(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_state(p_host text) to anon;
grant EXECUTE on function public.host_state(p_host text) to service_role;
revoke all on function public.host_thumb(p_host text, p_code text, p_path text, p_url text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_thumb(p_host text, p_code text, p_path text, p_url text) to anon;
grant EXECUTE on function public.host_thumb(p_host text, p_code text, p_path text, p_url text) to service_role;
revoke all on function public.host_totals(p_host text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_totals(p_host text) to anon;
grant EXECUTE on function public.host_totals(p_host text) to service_role;
revoke all on function public.host_wipe(p_host text, p_what text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.host_wipe(p_host text, p_what text) to anon;
grant EXECUTE on function public.host_wipe(p_host text, p_what text) to service_role;
revoke all on function public.invest(p_token text, p_venture integer, p_amount bigint, p_reason text, p_followup boolean, p_contact text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.invest(p_token text, p_venture integer, p_amount bigint, p_reason text, p_followup boolean, p_contact text) to anon;
grant EXECUTE on function public.invest(p_token text, p_venture integer, p_amount bigint, p_reason text, p_followup boolean, p_contact text) to service_role;
revoke all on function public."join"(p_key text, p_name text) from public, anon, authenticated, service_role;
grant EXECUTE on function public."join"(p_key text, p_name text) to anon;
grant EXECUTE on function public."join"(p_key text, p_name text) to service_role;
revoke all on function public.me(p_token text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.me(p_token text) to anon;
grant EXECUTE on function public.me(p_token text) to service_role;
revoke all on function public.note(p_token text, p_venture integer, p_body text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.note(p_token text, p_venture integer, p_body text) to anon;
grant EXECUTE on function public.note(p_token text, p_venture integer, p_body text) to service_role;
revoke all on function public.roster(p_key text) from public, anon, authenticated, service_role;
grant EXECUTE on function public.roster(p_key text) to anon;
grant EXECUTE on function public.roster(p_key text) to service_role;

-- comments
-- none

-- storage buckets
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('faces', 'faces', 'f', null, NULL) on conflict (id) do nothing;

-- storage policies
-- none

-- default privileges in this database, for reference (a fresh Supabase project sets its own)
-- default privileges: role postgres, schema public, on r: {postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
-- default privileges: role postgres, schema public, on f: {postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
-- default privileges: role postgres, schema public, on S: {postgres=rwU/postgres,anon=rwU/postgres,authenticated=rwU/postgres,service_role=rwU/postgres}
-- default privileges: role supabase_admin, schema public, on S: {postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}
-- default privileges: role supabase_admin, schema public, on r: {postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}
-- default privileges: role supabase_admin, schema public, on f: {postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}
-- default privileges: role postgres, schema storage, on r: {postgres=arwdDxtm/postgres,anon=arwdDxtm/postgres,authenticated=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
-- default privileges: role postgres, schema storage, on f: {postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}
-- default privileges: role postgres, schema storage, on S: {postgres=rwU/postgres,anon=rwU/postgres,authenticated=rwU/postgres,service_role=rwU/postgres}
-- default privileges: role supabase_auth_admin, schema auth, on r: {postgres=arwdDxtm/supabase_auth_admin,dashboard_user=arwdDxtm/supabase_auth_admin}
-- default privileges: role supabase_auth_admin, schema auth, on S: {postgres=rwU/supabase_auth_admin,dashboard_user=rwU/supabase_auth_admin}
-- default privileges: role supabase_auth_admin, schema auth, on f: {postgres=X/supabase_auth_admin,dashboard_user=X/supabase_auth_admin}
-- default privileges: role supabase_admin, schema graphql_public, on S: {postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}
-- default privileges: role supabase_admin, schema graphql_public, on r: {postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}
-- default privileges: role supabase_admin, schema graphql_public, on f: {postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}
-- default privileges: role supabase_admin, schema extensions, on r: {postgres=a*r*w*d*D*x*t*m*/supabase_admin}
-- default privileges: role supabase_admin, schema extensions, on f: {postgres=X*/supabase_admin}
-- default privileges: role supabase_admin, schema extensions, on S: {postgres=r*w*U*/supabase_admin}
-- default privileges: role supabase_admin, schema graphql, on r: {postgres=arwdDxtm/supabase_admin,anon=arwdDxtm/supabase_admin,authenticated=arwdDxtm/supabase_admin,service_role=arwdDxtm/supabase_admin}
-- default privileges: role supabase_admin, schema graphql, on f: {postgres=X/supabase_admin,anon=X/supabase_admin,authenticated=X/supabase_admin,service_role=X/supabase_admin}
-- default privileges: role supabase_admin, schema graphql, on S: {postgres=rwU/supabase_admin,anon=rwU/supabase_admin,authenticated=rwU/supabase_admin,service_role=rwU/supabase_admin}
-- default privileges: role supabase_admin, schema realtime, on S: {postgres=rwU/supabase_admin,dashboard_user=rwU/supabase_admin}
-- default privileges: role supabase_admin, schema realtime, on f: {postgres=X/supabase_admin,dashboard_user=X/supabase_admin}
-- default privileges: role supabase_admin, schema realtime, on r: {postgres=a*r*wdDxtm/supabase_admin,dashboard_user=arwdDxtm/supabase_admin}

reset check_function_bodies;