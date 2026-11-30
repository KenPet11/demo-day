-- Demo Day: the class's Spark range (lowest, highest, middle), so a venture's page can set one builder's Spark against
-- the class if she asks for that. One optional setting, loaded by the seed, sent by the guide behind its key. Three
-- numbers and nothing else; no page draws it today.

do $$
declare
  edits text[] := array[
    'app.host_seed(text,jsonb)', $a$  update app.ventures v set n = -1000 - v.n$a$,
      $b$  if p ? 'spark_class' then
    if jsonb_typeof(p->'spark_class') = 'object' and jsonb_typeof(p->'spark_class'->'low') = 'number'
       and jsonb_typeof(p->'spark_class'->'high') = 'number' and jsonb_typeof(p->'spark_class'->'median') = 'number' then
      perform app.set_json('spark_class', jsonb_build_object('low', p->'spark_class'->'low', 'high', p->'spark_class'->'high', 'median', p->'spark_class'->'median'));
    else
      delete from app.settings where key = 'spark_class';
    end if;
  end if;
  update app.ventures v set n = -1000 - v.n$b$,
    'app.guide(text)', $a$'classmates', app.classmates_json(),$a$, $b$'classmates', app.classmates_json(),
    'spark_class', nullif(app.setting_json('spark_class'), '{}'::jsonb),$b$,
    'app.host_guide(text)', $a$'classmates', app.classmates_json(),$a$, $b$'classmates', app.classmates_json(),
    'spark_class', nullif(app.setting_json('spark_class'), '{}'::jsonb),$b$
  ];
  def text; i int;
begin
  for i in 1 .. array_length(edits, 1) / 3 loop
    def := pg_get_functiondef(edits[i * 3 - 2]::regprocedure);
    if position('spark_class' in def) > 0 then continue; end if;   -- already changed
    if position(edits[i * 3 - 1] in def) = 0 then raise exception 'not found in %: %', edits[i * 3 - 2], edits[i * 3 - 1]; end if;
    execute replace(def, edits[i * 3 - 1], edits[i * 3]);
  end loop;
end $$;

-- ------------------------------------------------------------------ rule tests (always rolled back)
create or replace function app.run_tests_spark_class() returns table (test text, ok boolean, detail text)
language plpgsql security definer set search_path = '' as $$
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
end $$;

create or replace function app.run_tests() returns table (test text, ok boolean, detail text)
language sql security definer set search_path = '' as $$
  select * from app.run_tests_core() union all select * from app.run_tests_link_only()
  union all select * from app.run_tests_host_board() union all select * from app.run_tests_feedback_only()
  union all select * from app.run_tests_fewer_taps() union all select * from app.run_tests_profile_extras()
  union all select * from app.run_tests_cx_vote() union all select * from app.run_tests_classmates()
  union all select * from app.run_tests_judge_share() union all select * from app.run_tests_story()
  union all select * from app.run_tests_spark_class()
$$;

-- ------------------------------------------------------------------ who may call what
revoke execute on function app.run_tests_spark_class(), app.run_tests() from public, anon, authenticated;
revoke execute on function app.guide(text), app.host_guide(text), app.host_seed(text, jsonb) from public, authenticated;
grant execute on function app.guide(text), app.host_guide(text), app.host_seed(text, jsonb) to anon, service_role;
