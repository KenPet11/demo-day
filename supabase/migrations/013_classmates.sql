-- Demo Day: the awards put the whole class's faces on the board. A student who is enrolled but has no venture of
-- their own has no venture card, so the guide now names them too: `classmates`, each a name and a picture's address
-- (null until a picture is loaded: the board then shows initials). They sit behind the same key as the rest of the
-- guide. A rehearsal's people are never among them.

create or replace function app.classmates_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'photo', null) order by p.name), '[]'::jsonb)
    from app.people p
   where p.role = 'student' and p.venture_n is null and coalesce(p.source, '') <> 'sim'
$$;

create or replace function app.guide(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if app.access(p_key) is null then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  return jsonb_build_object('ok', true, 'now', now(),
    'updated_at', (select max(updated_at) from app.ventures),
    'rounds', app.rounds_json(),
    'students_by_link', app.link_only(),
    'classmates', app.classmates_json(),
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'code', v.code, 'round', v.round, 'name', v.name,
        'builder', v.builder, 'partners', v.partner_names, 'objective', v.objective, 'job', v.job, 'job_time', v.job_time,
        'video', v.pitch_video, 'cx_url', v.cx_url, 'cx_text', v.cx_text, 'photo', v.photo_url,
        'pitching', v.pitching, 'pitch_order', v.pitch_order, 'feedback_only', v.feedback_only,
        'linkedin', v.linkedin, 'canvas', v.canvas, 'thumb', v.thumb_url) order by v.n), '[]'::jsonb)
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
    'classmates', app.classmates_json(),
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'code', v.code, 'round', v.round, 'name', v.name,
        'builder', v.builder, 'partners', v.partner_names, 'objective', v.objective, 'job', v.job, 'job_time', v.job_time,
        'video', v.pitch_video, 'cx_url', v.cx_url, 'cx_text', v.cx_text, 'photo', v.photo_url,
        'pitching', v.pitching, 'pitch_order', v.pitch_order, 'feedback_only', v.feedback_only,
        'linkedin', v.linkedin, 'canvas', v.canvas, 'thumb', v.thumb_url) order by v.n), '[]'::jsonb)
      from app.ventures v where not (v.is_spare and v.name is null)));
end $$;

-- ------------------------------------------------------------------ rule tests (always rolled back)
create or replace function app.run_tests_classmates() returns table (test text, ok boolean, detail text)
language plpgsql security definer set search_path = '' as $$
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

    g := public.guide('testpass');
    res := app.t(res, 'classmates: the guide names the student with no venture, and only them', (g->'classmates')::text, '[{"name": "No Venture", "photo": null}]');
    res := app.t(res, 'classmates: not a student who has a venture, not a guest, not a judge, not a rehearsal''s student',
      ((g->'classmates')::text ~ 'Stu A|Stu B|Guest One|Judge One|sim-')::text, 'false');
    res := app.t(res, 'classmates: a classmate carries a name and a picture, nothing else (no email, no link)',
      (select string_agg(k, ',' order by k) from jsonb_object_keys(g->'classmates'->0) k), 'name,photo');
    res := app.t(res, 'classmates: the host''s guide gives the same', ((public.host_guide(h)->'classmates') = (g->'classmates'))::text, 'true');
    res := app.t(res, 'classmates: without the key, nobody is named',
      app.c(public.guide('')) || '/' || app.c(public.guide('wrong')) || '/' || (public.guide('wrong')::text ~ 'No Venture')::text, 'no_entry/no_entry/false');
    res := app.t(res, 'classmates: the ventures are as they were', jsonb_array_length(g->'ventures')::text, '3');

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

    res := app.t(res, 'the API role holds the guide, and not the list behind it',
      coalesce((select string_agg(f, ',' order by f) from unnest(array['app.guide(text)', 'app.host_guide(text)']) f where not has_function_privilege('anon', f, 'execute')), 'held')
        || '/' || has_function_privilege('anon', 'app.classmates_json()', 'execute')::text, 'held/false');

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the classmates test run crashed', 'ok', false, 'detail', sqlerrm));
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
$$;

-- ------------------------------------------------------------------ who may call what
revoke execute on function app.classmates_json(), app.run_tests_classmates(), app.run_tests() from public, anon, authenticated;
revoke execute on function app.guide(text), app.host_guide(text) from public, authenticated;
grant execute on function app.guide(text), app.host_guide(text) to anon, service_role;
