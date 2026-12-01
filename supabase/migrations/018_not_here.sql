-- Demo Day 018: a builder who is not here today (Kendyl's word, 2026-11-30: a builder may not be able to come, and
-- only judges had a Here switch). The host marks a venture "not here": its page says so, it takes no money and no
-- vote, and it cannot pitch. One tap brings it back.
--   ventures.away   true while the builder is marked not here.
--   host_away       the only way in: (host key, venture number, on or off). Marking a venture away also makes it
--                   feedback_only, which is what the database already enforces everywhere (money, votes, the pitch
--                   list, her picks, the top prize); bringing it back clears both. A venture that already takes
--                   feedback only for another reason (an auditor's) is refused: nothing about it would change.
--                   A venture that already holds money or votes is refused too: mark absences before the rounds.
--   the guide       each venture carries "away", so the page and the list can say "Not here today".

alter table app.ventures add column if not exists away boolean not null default false;

create or replace function app.host_away(p_host text, p_n integer, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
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
end $$;

create or replace function public.host_away(p_host text, p_n integer, p_on boolean) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_away(p_host, p_n, p_on) $$;

-- the guide, the host's guide and the host screen's own state each say which ventures are away
do $$
declare
  edits text[] := array[
    'app.guide(text)', $a$'feedback_only', v.feedback_only,$a$, $b$'feedback_only', v.feedback_only, 'away', v.away,$b$,
    'app.host_guide(text)', $a$'feedback_only', v.feedback_only,$a$, $b$'feedback_only', v.feedback_only, 'away', v.away,$b$,
    'app.host_state(text)', $a$'feedback_only', v.feedback_only) order by v.n)$a$, $b$'feedback_only', v.feedback_only, 'away', v.away) order by v.n)$b$
  ];
  def text; i int;
begin
  for i in 1 .. array_length(edits, 1) / 3 loop
    def := pg_get_functiondef(edits[i * 3 - 2]::regprocedure);
    if position('''away''' in def) > 0 then continue; end if;   -- already changed
    if position(edits[i * 3 - 1] in def) = 0 then raise exception 'not found in %: %', edits[i * 3 - 2], edits[i * 3 - 1]; end if;
    execute replace(def, edits[i * 3 - 1], edits[i * 3]);
  end loop;
end $$;

-- ------------------------------------------------------------------ rule tests (always rolled back)
create or replace function app.run_tests_away() returns table (test text, ok boolean, detail text)
language plpgsql security definer set search_path = '' as $$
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
end $$;

create or replace function app.run_tests() returns table (test text, ok boolean, detail text)
language sql security definer set search_path = '' as $$
  select * from app.run_tests_core() union all select * from app.run_tests_link_only()
  union all select * from app.run_tests_host_board() union all select * from app.run_tests_feedback_only()
  union all select * from app.run_tests_fewer_taps() union all select * from app.run_tests_profile_extras()
  union all select * from app.run_tests_cx_vote() union all select * from app.run_tests_classmates()
  union all select * from app.run_tests_judge_share() union all select * from app.run_tests_story()
  union all select * from app.run_tests_spark_class() union all select * from app.run_tests_away()
$$;

-- ------------------------------------------------------------------ who may call what
revoke execute on function app.run_tests_away(), app.run_tests() from public, anon, authenticated;
revoke execute on function app.host_away(text, integer, boolean) from public, anon, authenticated;
revoke execute on function public.host_away(text, integer, boolean) from public, authenticated;
grant execute on function app.host_away(text, integer, boolean) to anon, service_role;
grant execute on function public.host_away(text, integer, boolean) to anon, service_role;
revoke execute on function app.guide(text), app.host_guide(text), app.host_state(text) from public, authenticated;
grant execute on function app.guide(text), app.host_guide(text), app.host_state(text) to anon, service_role;
