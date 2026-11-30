-- Demo Day: a classmate with no venture is on the wall of faces once they have a picture, and not before (no initials
-- among the photographs). Their picture is kept the way a builder's is: in the private store, under a signed address
-- the host records here. Nothing but the name and that address ever leaves, and only behind the guide's key.

alter table app.people add column if not exists photo_path text, add column if not exists photo_url text;

create or replace function app.host_person_photo(p_host text, p_token text, p_path text, p_url text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k int;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  -- only a student with no venture of their own: a builder's picture belongs to their venture
  update app.people set photo_path = nullif(btrim(coalesce(p_path, '')), ''), photo_url = nullif(btrim(coalesce(p_url, '')), '')
   where token = p_token and role = 'student' and venture_n is null and coalesce(source, '') <> 'sim';
  get diagnostics k = row_count;
  if k = 0 then return app.err('who', 'No classmate without a venture has that link.'); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.host_person_photo(p_host text, p_token text, p_path text, p_url text) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_person_photo(p_host, p_token, p_path, p_url) $$;

create or replace function app.classmates_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'photo', p.photo_url) order by p.name), '[]'::jsonb)
    from app.people p
   where p.role = 'student' and p.venture_n is null and coalesce(p.source, '') <> 'sim' and p.photo_url is not null
$$;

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
end $$;

-- ------------------------------------------------------------------ who may call what
revoke execute on function app.classmates_json(), app.run_tests_classmates() from public, anon, authenticated;
revoke execute on function app.host_person_photo(text, text, text, text) from public, authenticated;
revoke execute on function public.host_person_photo(text, text, text, text) from public, authenticated;
grant execute on function app.host_person_photo(text, text, text, text) to anon, service_role;
grant execute on function public.host_person_photo(text, text, text, text) to anon, service_role;
