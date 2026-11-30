-- Demo Day: a judge's share is $5,000,000, fixed (her word, rulings 186: "each judge gets $5 million in builder
-- credits. No 'split evenly among those who come'", and what her emails told the four judges). It no longer comes
-- out of a shared $20M: a judge marked Not here holds nothing and nobody else's share moves; one more judge is one
-- more $5,000,000.

create or replace function app.round_money(p_role text, p_walk_round integer, p_present boolean, p_round integer) returns bigint
language plpgsql stable security definer set search_path = '' as $$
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
end $$;

-- The rule tests written for the shared panel now say the fixed share. Each is changed where it stands, and the
-- change stops if a test is not found as it was.
do $$
declare
  edits text[] := array[
    'app.run_tests_core()', $a$'three judges hold $6,666,666 each', app.money_held(public.me('tok-j2'), 3), '6666666'$a$,
                            $b$'with one judge away the others still hold $5,000,000 each', app.money_held(public.me('tok-j2'), 3), '5000000'$b$,
    'app.run_tests_host_board()', $a$'Judge One 20000000, Judge Two 0'$a$, $b$'Judge One 5000000, Judge Two 0'$b$,
    'app.run_tests_host_board()', $a$'Colleague Smith/10000000'$a$, $b$'Colleague Smith/5000000'$b$,
    'app.run_tests_fewer_taps()', $a$public.invest('tok-j1', 9, 5000000, why)$a$, $b$public.invest('tok-j1', 9, 4000000, why)$b$,
    'app.run_tests_fewer_taps()', $a$'counts'->>'placed', '6805000'$a$, $b$'counts'->>'placed', '5805000'$b$
  ];
  def text; i int;
begin
  for i in 1 .. array_length(edits, 1) / 3 loop
    def := pg_get_functiondef(edits[i * 3 - 2]::regprocedure);
    if position(edits[i * 3 - 1] in def) = 0 then
      if position(edits[i * 3] in def) > 0 then continue; end if;   -- already changed
      raise exception 'rule test not found in %: %', edits[i * 3 - 2], edits[i * 3 - 1];
    end if;
    execute replace(def, edits[i * 3 - 1], edits[i * 3]);
  end loop;
end $$;

-- ------------------------------------------------------------------ rule tests (always rolled back)
create or replace function app.run_tests_judge_share() returns table (test text, ok boolean, detail text)
language plpgsql security definer set search_path = '' as $$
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
end $$;

create or replace function app.run_tests() returns table (test text, ok boolean, detail text)
language sql security definer set search_path = '' as $$
  select * from app.run_tests_core() union all select * from app.run_tests_link_only()
  union all select * from app.run_tests_host_board() union all select * from app.run_tests_feedback_only()
  union all select * from app.run_tests_fewer_taps() union all select * from app.run_tests_profile_extras()
  union all select * from app.run_tests_cx_vote() union all select * from app.run_tests_classmates()
  union all select * from app.run_tests_judge_share()
$$;

-- ------------------------------------------------------------------ who may call what
revoke execute on function app.round_money(text, integer, boolean, integer), app.run_tests_judge_share(), app.run_tests() from public, anon, authenticated;
revoke execute on function app.run_tests_core(), app.run_tests_host_board(), app.run_tests_fewer_taps() from public, anon, authenticated;
