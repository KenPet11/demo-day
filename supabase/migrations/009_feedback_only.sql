-- Demo Day 009: a venture that takes feedback, not money, and is never in the final pitches.
-- (An auditor demos at a table like everyone, but is not in the class: Kendyl's word, 2026-11-30.)
-- One column, app.ventures.feedback_only, set by the host: public.host_feedback_only(host key, table number, true | false).
-- While it is set for a venture:
--   invest          is refused for everyone, with its own code
--   note            anyone, not only a judge, may leave that builder feedback in their own name (three words or more)
--   host_pitching   refuses a pitch list that names it
--   the count       shows it marked, with no money, so it can never be the top prize
-- The money function itself (app.invest) is not touched: the guard sits in the wrapper the API exposes.
alter table app.ventures add column if not exists feedback_only boolean not null default false;

create or replace function app.feedback_only(p_n int) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select v.feedback_only from app.ventures v where v.n = p_n), false)
$$;

create or replace function app.host_feedback_only(p_host text, p_n int, p_on boolean) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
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
end $$;
create or replace function public.host_feedback_only(p_host text, p_n int, p_on boolean) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_feedback_only(p_host, p_n, p_on) $$;

-- feedback for a builder whose venture takes no money: anyone with an account, in their own name
create or replace function app.feedback(p_token text, p_venture int, p_body text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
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
end $$;

-- what the API exposes: the same two names, with the guard in front. These run with the CALLER's rights, so they may
-- name only functions the API role is granted: the refusal is built here, not with app.err (which it may not call;
-- the first cut did, every bet was refused for the API role, and the browser test caught it within minutes).
create or replace function public.invest(p_token text, p_venture int, p_amount bigint, p_reason text default '', p_followup boolean default false, p_contact text default null) returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select case when app.feedback_only(p_venture)
              then jsonb_build_object('ok', false, 'code', 'feedback_only', 'message', 'This venture takes feedback, not money. Leave its builder a note.')
              else app.invest(p_token, p_venture, p_amount, p_reason, p_followup, p_contact) end
$$;
create or replace function public.note(p_token text, p_venture int, p_body text) returns jsonb
language sql volatile security invoker set search_path = '' as $$
  select case when app.feedback_only(p_venture) then app.feedback(p_token, p_venture, p_body) else app.note(p_token, p_venture, p_body) end
$$;

-- the guide, and the host's copy of it, tell the app which venture takes feedback only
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
        'pitching', v.pitching, 'pitch_order', v.pitch_order, 'feedback_only', v.feedback_only) order by v.n), '[]'::jsonb)
      from app.ventures v where not (v.is_spare and v.name is null)));
end $$;

create or replace function app.host_guide(p_host text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true, 'now', now(),
    'updated_at', (select max(updated_at) from app.ventures),
    'rounds', app.rounds_json(),
    'students_by_link', app.link_only(),
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'code', v.code, 'round', v.round, 'name', v.name,
        'builder', v.builder, 'partners', v.partner_names, 'objective', v.objective, 'job', v.job, 'job_time', v.job_time,
        'video', v.pitch_video, 'cx_url', v.cx_url, 'cx_text', v.cx_text, 'photo', v.photo_url,
        'pitching', v.pitching, 'pitch_order', v.pitch_order, 'feedback_only', v.feedback_only) order by v.n), '[]'::jsonb)
      from app.ventures v where not (v.is_spare and v.name is null)));
end $$;

-- who pitches, in order (as 003). New: a venture that takes feedback only cannot be on the list.
create or replace function app.host_pitching(p_host text, p_ns int[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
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
end $$;

-- the count (as 003), each venture marked if it takes feedback only
create or replace function app.host_totals(p_host text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true, 'now', now(), 'rounds', app.rounds_json(),
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'name', v.name, 'builder', v.builder, 'round', v.round,
          'pitching', v.pitching, 'feedback_only', v.feedback_only, 'room', t.room, 'judges', t.judges, 'total', t.room + t.judges, 'backers', t.backers)
          order by t.room + t.judges desc, v.n), '[]'::jsonb)
      from app.ventures v
      cross join lateral (select coalesce(sum(i.amount) filter (where i.round in (1, 2)), 0)::bigint as room,
                                 coalesce(sum(i.amount) filter (where i.round = 3), 0)::bigint as judges,
                                 count(*)::int as backers
                          from app.investments i where i.venture_n = v.n) t
      where v.name is not null),
    'people', (select jsonb_build_object('students', count(*) filter (where role = 'student'),
                 'guests', count(*) filter (where role = 'guest'), 'judges', count(*) filter (where role = 'judge'),
                 'invested', (select count(distinct person_id) from app.investments)) from app.people));
end $$;

-- the host screen (as 008). New: each venture's feedback_only, and the students who have no venture of their own,
-- so a list of the class on the host screen leaves nobody in the class out.
create or replace function app.host_state(p_host text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true, 'now', now(), 'rounds', app.rounds_json(),
    'stage', app.setting_json('stage'),
    'practice', app.practice_json(),
    'prizes', app.prizes_json(true),
    'judges', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'present', p.present,
                 'share', app.round_money(p.role, p.walk_round, p.present, 3),
                 'placed', (select coalesce(sum(i.amount), 0)::bigint from app.investments i where i.person_id = p.id)) order by p.name), '[]'::jsonb)
               from app.people p where p.role = 'judge'),
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'name', v.name, 'builder', v.builder, 'round', v.round,
                 'photo', v.photo_url, 'pitching', v.pitching, 'pitch_order', v.pitch_order, 'feedback_only', v.feedback_only) order by v.n), '[]'::jsonb)
               from app.ventures v where v.name is not null),
    'classmates', (select coalesce(jsonb_agg(p.name order by p.name), '[]'::jsonb)
                   from app.people p where p.role = 'student' and p.venture_n is null and p.source = 'roster'),
    'counts', jsonb_build_object(
      'students', (select count(*) from app.people where role = 'student'),
      'guests', (select count(*) from app.people where role = 'guest'),
      'backers', (select count(distinct person_id) from app.investments),
      'bets', (select count(*) from app.investments)),
    'students_by_link', app.link_only());
end $$;

-- two messages reworded: no "in the room", and nothing that sends a person looking for a second code
do $$ declare d text; begin
  select pg_get_functiondef('app.enter(text)'::regprocedure) into d;
  execute replace(d, 'Check the password or scan a code in the room.', 'Check the password, or scan a table card.');
  select pg_get_functiondef('app.host_judge(text, text, text)'::regprocedure) into d;
  execute replace(d, 'Someone in the room already has that name.', 'Someone else already has that name.');
end $$;

-- ------------------------------------------------------------------ the tests for this file, always rolled back
create or replace function app.run_tests_feedback_only() returns table (test text, ok boolean, detail text)
language plpgsql security definer set search_path = '' as $$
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

    -- no money
    res := app.t(res, 'feedback only: a guest''s money is refused, with its own reason', app.c(public.invest('tok-g', 1, 100000, why)), 'feedback_only');
    res := app.t(res, 'feedback only: a student''s money is refused too', app.c(public.invest('tok-sb', 1, 100000, why)), 'feedback_only');
    res := app.t(res, 'feedback only: a refused bet leaves no bet and no record',
      (select count(*)::text from app.investments) || '/' || (select count(*)::text from app.investment_log), '0/0');
    res := app.t(res, 'feedback only: every other venture still takes money', app.c(public.invest('tok-g', 3, 100000, why)), 'ok');

    -- feedback, from anyone, in their own name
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

    -- never in the final pitches, never in the money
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
end $$;

create or replace function app.run_tests() returns table (test text, ok boolean, detail text)
language sql security definer set search_path = '' as $$
  select * from app.run_tests_core() union all select * from app.run_tests_link_only()
  union all select * from app.run_tests_host_board() union all select * from app.run_tests_feedback_only()
$$;

revoke execute on function app.run_tests_feedback_only(), app.run_tests() from public, anon, authenticated;
revoke execute on function app.feedback_only(int), app.feedback(text, int, text), app.host_feedback_only(text, int, boolean) from public, authenticated;
revoke execute on function public.host_feedback_only(text, int, boolean) from public, authenticated;
grant execute on function app.feedback_only(int), app.feedback(text, int, text), app.host_feedback_only(text, int, boolean) to anon, service_role;
grant execute on function public.host_feedback_only(text, int, boolean) to anon, service_role;
