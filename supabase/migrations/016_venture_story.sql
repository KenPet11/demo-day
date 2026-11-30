-- Demo Day: a venture's page is told as a story written for a guest (her words, rulings 196 and 205), and shows the
-- builder's Spark. Two fields on a venture: `story` (free-form: the page decides how to draw it) and `spark` (one
-- number, or none). Both are loaded by the host's seed, sent only by the guide behind its key, and the board's
-- pitcher card takes its one sentence from the story. The proof behind a story (`src`), the builder's GitHub name and
-- the commit it was read at never go in.

alter table app.ventures add column if not exists story jsonb, add column if not exists spark numeric;

-- The four functions that carry a venture's fields gain the two new ones, each changed where it stands; the change
-- stops if a function is not found as it was.
do $$
declare
  edits text[] := array[
    'app.host_seed(text,jsonb)', $a$cx_text, is_spare, linkedin, canvas)$a$, $b$cx_text, is_spare, linkedin, canvas, story, spark)$b$,
    'app.host_seed(text,jsonb)', $a$case when jsonb_typeof(x->'canvas') = 'object' then x->'canvas' end)$a$,
      $b$case when jsonb_typeof(x->'canvas') = 'object' then x->'canvas' end,
            case when jsonb_typeof(x->'story') = 'object' then (x->'story') - 'src' - 'github' - 'source_commit' end,
            case when jsonb_typeof(x->'spark') = 'number' then (x->>'spark')::numeric end)$b$,
    'app.host_seed(text,jsonb)', $a$canvas = excluded.canvas, updated_at = now()$a$, $b$canvas = excluded.canvas, story = excluded.story, spark = excluded.spark, updated_at = now()$b$,
    'app.host_seed(text,jsonb)', $a$v.is_spare, v.linkedin, v.canvas)$a$, $b$v.is_spare, v.linkedin, v.canvas, v.story, v.spark)$b$,
    'app.host_seed(text,jsonb)', $a$excluded.is_spare, excluded.linkedin, excluded.canvas);$a$, $b$excluded.is_spare, excluded.linkedin, excluded.canvas, excluded.story, excluded.spark);$b$,
    'app.guide(text)', $a$'canvas', v.canvas, 'thumb', v.thumb_url)$a$, $b$'canvas', v.canvas, 'thumb', v.thumb_url, 'story', v.story, 'spark', v.spark)$b$,
    'app.host_guide(text)', $a$'canvas', v.canvas, 'thumb', v.thumb_url)$a$, $b$'canvas', v.canvas, 'thumb', v.thumb_url, 'story', v.story, 'spark', v.spark)$b$,
    'app.board(text)', $a$(select v.canvas->'lead'->>'text' from app.ventures v where v.n = pn)$a$, $b$(select coalesce(v.story->>'line', v.canvas->'lead'->>'text') from app.ventures v where v.n = pn)$b$
  ];
  def text; i int;
begin
  for i in 1 .. array_length(edits, 1) / 3 loop
    def := pg_get_functiondef(edits[i * 3 - 2]::regprocedure);
    if position(edits[i * 3 - 1] in def) = 0 then
      if position(edits[i * 3] in def) > 0 then continue; end if;   -- already changed
      raise exception 'not found in %: %', edits[i * 3 - 2], edits[i * 3 - 1];
    end if;
    execute replace(def, edits[i * 3 - 1], edits[i * 3]);
  end loop;
end $$;

-- ------------------------------------------------------------------ rule tests (always rolled back)
create or replace function app.run_tests_story() returns table (test text, ok boolean, detail text)
language plpgsql security definer set search_path = '' as $$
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
end $$;

create or replace function app.run_tests() returns table (test text, ok boolean, detail text)
language sql security definer set search_path = '' as $$
  select * from app.run_tests_core() union all select * from app.run_tests_link_only()
  union all select * from app.run_tests_host_board() union all select * from app.run_tests_feedback_only()
  union all select * from app.run_tests_fewer_taps() union all select * from app.run_tests_profile_extras()
  union all select * from app.run_tests_cx_vote() union all select * from app.run_tests_classmates()
  union all select * from app.run_tests_judge_share() union all select * from app.run_tests_story()
$$;

-- ------------------------------------------------------------------ who may call what
revoke execute on function app.run_tests_story(), app.run_tests() from public, anon, authenticated;
revoke execute on function app.guide(text), app.host_guide(text), app.board(text), app.host_seed(text, jsonb) from public, authenticated;
grant execute on function app.guide(text), app.host_guide(text), app.board(text), app.host_seed(text, jsonb) to anon, service_role;
