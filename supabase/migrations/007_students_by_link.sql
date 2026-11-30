-- Demo Day 007: students come in only by their own link, when the host says so. And the record of rehearsals can be emptied.
-- ONE setting: app.settings key 'students_by_link' = 'on'. Absent (the default): every function answers exactly as before this file.
-- On:  the name list holds no students; picking a student is refused; a typed name that is a student's opens a guest
--      of its own, "<the student's name> (guest)", with a guest's money, the student's blocked ventures, and none of
--      the student's money or bets. A student's account then opens only from that student's personal link.
-- The host flips it: public.host_link_only(host key, true | false). With no second value it only reports.

create or replace function app.link_only() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.settings s where s.key = 'students_by_link' and s.value = 'on')
$$;

-- the guide also tells the app whether students come in only by link (so it can leave the name list out)
create or replace function app.guide(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if app.access(p_key) is null then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  return jsonb_build_object('ok', true, 'now', now(),
    'updated_at', (select max(updated_at) from app.ventures),
    'rounds', app.rounds_json(),
    'students_by_link', app.link_only(),
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'code', v.code, 'round', v.round, 'name', v.name,
        'builder', v.builder, 'partners', v.partner_names, 'objective', v.objective, 'job', v.job, 'job_time', v.job_time,
        'video', v.pitch_video, 'cx_url', v.cx_url, 'cx_text', v.cx_text, 'photo', v.photo_url,
        'pitching', v.pitching, 'pitch_order', v.pitch_order) order by v.n), '[]'::jsonb)
      from app.ventures v where not (v.is_spare and v.name is null)));
end $$;

create or replace function app.roster(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if app.access(p_key) is null then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  if app.link_only() then return jsonb_build_object('ok', true, 'people', '[]'::jsonb); end if;
  return jsonb_build_object('ok', true, 'people',
    (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]'::jsonb)
     from app.people p where p.role = 'student'));
end $$;

create or replace function app.claim(p_key text, p_person uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me app.people;
begin
  if app.access(p_key) is null then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  if app.link_only() then return app.err('link_only', 'Students come in through their own link. Ask Kendyl for yours.'); end if;
  select * into me from app.people where id = p_person and role = 'student';
  if not found then return app.err('who', 'We couldn''t find that name. Type it instead.'); end if;
  return jsonb_build_object('ok', true, 'token', me.token, 'person', app.person_json(me));
end $$;

create or replace function app."join"(p_key text, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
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
end $$;

-- the switch
create or replace function app.host_link_only(p_host text, p_on boolean default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_on is true then
    insert into app.settings (key, value) values ('students_by_link', 'on') on conflict (key) do update set value = 'on';
  elsif p_on is false then
    delete from app.settings where key = 'students_by_link';
  end if;
  return jsonb_build_object('ok', true, 'students_by_link', app.link_only());
end $$;
create or replace function public.host_link_only(p_host text, p_on boolean default null) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_link_only(p_host, p_on) $$;

-- clear rehearsal data. 'log' is new: the record of every change, emptied only while no bet stands, so it can
-- never take a real bet's history with it.
create or replace function app.host_wipe(p_host text, p_what text) returns jsonb
language plpgsql security definer set search_path = '' as $$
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
  else delete from app.investments; delete from app.notes;
  end if;
  get diagnostics k = row_count;
  return jsonb_build_object('ok', true, 'removed', k);
end $$;

-- the tests for this file, in their own block that is always rolled back
create or replace function app.run_tests_link_only() returns table (test text, ok boolean, detail text)
language plpgsql security definer set search_path = '' as $$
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
end $$;

-- select * from app.run_tests(); still runs everything: the tests of 004, untouched, then the tests of this file
do $$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'app' and p.proname = 'run_tests_core') then
    alter function app.run_tests() rename to run_tests_core;
  end if;
end $$;
create or replace function app.run_tests() returns table (test text, ok boolean, detail text)
language sql security definer set search_path = '' as $$
  select * from app.run_tests_core() union all select * from app.run_tests_link_only()
$$;

revoke execute on function app.link_only(), app.run_tests(), app.run_tests_core(), app.run_tests_link_only(), app.host_link_only(text, boolean) from public, anon, authenticated;
revoke execute on function public.host_link_only(text, boolean) from public, authenticated;
grant execute on function app.host_link_only(text, boolean) to anon, service_role;
grant execute on function public.host_link_only(text, boolean) to anon, service_role;
