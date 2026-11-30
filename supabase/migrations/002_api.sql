-- Demo Day: the API anyone in the room calls. Every function runs with the owner's rights and checks its own key.
create extension if not exists pgcrypto with schema extensions;

create or replace function app.err(p_code text, p_message text) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok', false, 'code', p_code, 'message', p_message)
$$;

create or replace function app.norm(p text) returns text
language sql immutable set search_path = '' as $$ select lower(btrim(coalesce(p, ''))) $$;

-- what a key opens: person | venture | door | password, or null
create or replace function app.access(p_key text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare k text := app.norm(p_key);
begin
  if k = '' or length(k) > 80 then return null; end if;
  if exists (select 1 from app.people where token = k) then return 'person'; end if;
  if exists (select 1 from app.ventures where code = k) then return 'venture'; end if;
  if exists (select 1 from app.settings where key = 'door_code' and value = k) then return 'door'; end if;
  if exists (select 1 from app.settings s where s.key = 'password_hash' and s.value = extensions.crypt(k, s.value)) then return 'password'; end if;
  return null;
end $$;

-- THE MONEY: what a person holds in a round.
--   student: $1,000,000 in the one round they walk (a student who does not demo walks both: $500,000 a round)
--   mentor or guest: $500,000 a round
--   judge: an even share of $20,000,000 among the judges who come, for the pitches only
create or replace function app.round_money(p_role text, p_walk_round int, p_present boolean, p_round int) returns bigint
language plpgsql stable security definer set search_path = '' as $$
declare judges int;
begin
  if p_role = 'judge' then
    if p_round <> 3 or not p_present then return 0; end if;
    select count(*) into judges from app.people where role = 'judge' and present;
    return floor(20000000::numeric / greatest(judges, 1));
  end if;
  if p_round = 3 then return 0; end if;
  if p_role = 'student' and p_walk_round is not null then
    return case when p_walk_round = p_round then 1000000 else 0 end;
  end if;
  return 500000;
end $$;

create or replace function app.is_open(p_round int) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select opens_at is not null and now() >= opens_at and (closes_at is null or now() < closes_at)
                   from app.rounds where round = p_round), false)
$$;

create or replace function app.rounds_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('round', round, 'label', label, 'opens_at', opens_at, 'closes_at', closes_at,
                                      'open', app.is_open(round)) order by round)
  from app.rounds
$$;

-- one person's own account: never anyone else's, never a total
create or replace function app.account(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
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
    'rounds', rs, 'investments', inv, 'blocked', bl,
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('venture', n.venture_n, 'body', n.body)), '[]'::jsonb)
              from app.notes n where n.person_id = p_id));
end $$;

create or replace function app.person_json(me app.people) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('name', (me).name, 'role', (me).role, 'venture', (me).venture_n, 'walk_round', (me).walk_round)
$$;

-- ------------------------------------------------------------------ public: getting in
create or replace function public.enter(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare k text := app.norm(p_key); kind text; me app.people; vn int;
begin
  kind := app.access(k);
  if kind is null then return app.err('no_entry', 'That doesn''t open Demo Day. Check the password or scan a code in the room.'); end if;
  if kind = 'person' then
    select * into me from app.people where token = k;
    return jsonb_build_object('ok', true, 'kind', kind, 'person', app.person_json(me));
  elsif kind = 'venture' then
    select n into vn from app.ventures where code = k;
    return jsonb_build_object('ok', true, 'kind', kind, 'venture', vn);
  end if;
  return jsonb_build_object('ok', true, 'kind', kind);
end $$;

-- the venture guide: profiles and pictures, only with a key
create or replace function public.guide(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if app.access(p_key) is null then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  return jsonb_build_object('ok', true, 'now', now(),
    'updated_at', (select max(updated_at) from app.ventures),
    'rounds', app.rounds_json(),
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'code', v.code, 'round', v.round, 'name', v.name,
        'builder', v.builder, 'partners', v.partner_names, 'objective', v.objective, 'job', v.job, 'job_time', v.job_time,
        'video', v.pitch_video, 'cx_url', v.cx_url, 'cx_text', v.cx_text, 'photo', v.photo_url,
        'pitching', v.pitching, 'pitch_order', v.pitch_order) order by v.n), '[]'::jsonb)
      from app.ventures v where not (v.is_spare and v.name is null)));
end $$;

-- the list a student picks their name from, when the app does not recognise the phone
create or replace function public.roster(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if app.access(p_key) is null then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  return jsonb_build_object('ok', true, 'people',
    (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]'::jsonb)
     from app.people p where p.role = 'student'));
end $$;

create or replace function public.claim(p_key text, p_person uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me app.people;
begin
  if app.access(p_key) is null then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  select * into me from app.people where id = p_person and role = 'student';
  if not found then return app.err('who', 'We couldn''t find that name. Type it instead.'); end if;
  return jsonb_build_object('ok', true, 'token', me.token, 'person', app.person_json(me));
end $$;

alter table app.people add constraint people_name_key_unique unique (name_key);

-- a mentor or guest types their name once; the same name on another browser is the same account
create or replace function public.join(p_key text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); me app.people; src text := 'door';
begin
  if app.access(p_key) is null then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  if length(nm) < 2 or length(nm) > 80 or nm !~ '[[:alpha:]]' then
    return app.err('name', 'Type your name so builders know who backed them.');
  end if;
  if nm like 'sim-%' and app.norm(p_key) = (select value from app.settings where key = 'door_code') then src := 'sim'; end if;
  select * into me from app.people where name_key = lower(nm);
  if not found then
    insert into app.people (token, role, name, source)
      values ('g' || encode(extensions.gen_random_bytes(9), 'hex'), 'guest', nm, src)
      on conflict (name_key) do nothing;
    select * into me from app.people where name_key = lower(nm);
  end if;
  if me.role = 'judge' then return app.err('judge_link', 'Judges come in through their personal link. Ask Kendyl for yours.'); end if;
  return jsonb_build_object('ok', true, 'token', me.token, 'person', app.person_json(me));
end $$;

create or replace function public.me(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare pid uuid;
begin
  select id into pid from app.people where token = app.norm(p_token);
  if pid is null then return app.err('who', 'We don''t recognise this link.'); end if;
  return app.account(pid);
end $$;

-- ------------------------------------------------------------------ public: THE RULES
-- One bet per venture: sending a new amount replaces the old one; 0 takes it back. Checked in order:
--   who you are; the venture exists; not your own or your partner's; you hold money in its round;
--   the round is open; a reason of at least three words; a way to reach you if you ask to follow up;
--   no more than you have left; (not judges) the biggest bet at most half of the round's money
--   and every other bet at most a quarter.
create or replace function public.invest(p_token text, p_venture int, p_amount bigint, p_reason text default '',
                                         p_followup boolean default false, p_contact text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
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
end $$;

-- a judge's note on a venture, in their own name; an empty note removes it
create or replace function public.note(p_token text, p_venture int, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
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
end $$;

revoke execute on all functions in schema app from public, anon, authenticated;
revoke execute on all functions in schema public from public;
grant execute on function public.enter(text), public.guide(text), public.roster(text), public.claim(text, uuid),
  public.join(text, text), public.me(text), public.invest(text, int, bigint, text, boolean, text),
  public.note(text, int, text) to anon, authenticated;
