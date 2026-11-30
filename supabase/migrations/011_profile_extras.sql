-- Demo Day 011: what a venture's page gained on 2026-11-30 (Kendyl's words, course rulings 194).
--   linkedin    the builder's LinkedIn profile, from the class roster: their name links to it
--   canvas      {"customer", "job", "pays"}: whole sentences copied from the builder's final canvas, each one optional
--   thumb_url   a frame of their pitch video, kept in the private bucket like the faces and served as a signed address
-- All three leave the database only through guide, host_guide and board, which answer only to a key that opens the
-- guide (the password, a card, a personal link) or the host key. Nothing here is readable signed out.
alter table app.ventures add column if not exists linkedin text;
alter table app.ventures add column if not exists canvas jsonb;
alter table app.ventures add column if not exists thumb_path text;
alter table app.ventures add column if not exists thumb_url text;

-- the seed takes the two new text fields. The function is patched where it stands, so everything else in it stays
-- exactly as it runs today; if any of its four places is not found, the migration stops rather than half-apply.
do $$ declare d text; n int := 0; a text; b text; pair text[];
begin
  select pg_get_functiondef('app.host_seed(text, jsonb)'::regprocedure) into d;
  foreach pair slice 1 in array array[
    array['cx_url, cx_text, is_spare)', 'cx_url, cx_text, is_spare, linkedin, canvas)'],
    array['coalesce((x->>''is_spare'')::boolean, false))', 'coalesce((x->>''is_spare'')::boolean, false), nullif(btrim(x->>''linkedin''), ''''), case when jsonb_typeof(x->''canvas'') = ''object'' then x->''canvas'' end)'],
    array['is_spare = excluded.is_spare, updated_at = now()', 'is_spare = excluded.is_spare, linkedin = excluded.linkedin, canvas = excluded.canvas, updated_at = now()'],
    array['v.cx_url, v.cx_text, v.is_spare)', 'v.cx_url, v.cx_text, v.is_spare, v.linkedin, v.canvas)'],
    array['excluded.cx_url, excluded.cx_text, excluded.is_spare);', 'excluded.cx_url, excluded.cx_text, excluded.is_spare, excluded.linkedin, excluded.canvas);']
  ] loop
    a := pair[1]; b := pair[2];
    if position(b in d) > 0 then n := n + 1; continue; end if;   -- already applied
    if position(a in d) = 0 then raise exception 'host_seed is not as expected: could not find "%"', a; end if;
    d := replace(d, a, b); n := n + 1;
  end loop;
  if n <> 5 then raise exception 'host_seed: % of 5 places patched', n; end if;
  execute d;
end $$;

-- a pitch picture's place in storage and its signed address (set by the photos function after an upload)
create or replace function app.host_thumb(p_host text, p_code text, p_path text, p_url text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  update app.ventures set thumb_path = nullif(p_path, ''), thumb_url = nullif(p_url, '') where code = lower(p_code);
  if not found then return app.err('no_venture', 'No venture with that code.'); end if;
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.host_thumb(p_host text, p_code text, p_path text, p_url text) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_thumb(p_host, p_code, p_path, p_url) $$;

-- the guide and the host's copy of it (as 009), with the three new fields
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
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'code', v.code, 'round', v.round, 'name', v.name,
        'builder', v.builder, 'partners', v.partner_names, 'objective', v.objective, 'job', v.job, 'job_time', v.job_time,
        'video', v.pitch_video, 'cx_url', v.cx_url, 'cx_text', v.cx_text, 'photo', v.photo_url,
        'pitching', v.pitching, 'pitch_order', v.pitch_order, 'feedback_only', v.feedback_only,
        'linkedin', v.linkedin, 'canvas', v.canvas, 'thumb', v.thumb_url) order by v.n), '[]'::jsonb)
      from app.ventures v where not (v.is_spare and v.name is null)));
end $$;

-- the room's board (as 008): the pitcher's card also carries the picture of their pitch video
create or replace function app.board(p_key text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare st jsonb; pn int; pitch jsonb;
begin
  if app.access(p_key) is null and not app.is_host(p_key) then return app.err('no_entry', 'That doesn''t open Demo Day.'); end if;
  st := app.setting_json('stage');
  if st ? 'pitch' then
    pn := (st->'pitch'->>'n')::int;
    pitch := app.card(pn) || (st->'pitch') || jsonb_build_object(
      'objective', (select v.objective from app.ventures v where v.n = pn),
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
end $$;

-- ------------------------------------------------------------------ the tests for this file, always rolled back
create or replace function app.run_tests_profile_extras() returns table (test text, ok boolean, detail text)
language plpgsql security definer set search_path = '' as $$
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
    -- seeding the same rows again changes nothing, so "Last changed" does not move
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

    -- the picture of the pitch video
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
end $$;

create or replace function app.run_tests() returns table (test text, ok boolean, detail text)
language sql security definer set search_path = '' as $$
  select * from app.run_tests_core() union all select * from app.run_tests_link_only()
  union all select * from app.run_tests_host_board() union all select * from app.run_tests_feedback_only()
  union all select * from app.run_tests_fewer_taps() union all select * from app.run_tests_profile_extras()
$$;

-- ------------------------------------------------------------------ who may call what
revoke execute on function app.run_tests_profile_extras(), app.run_tests() from public, anon, authenticated;
revoke execute on function app.host_thumb(text, text, text, text), app.guide(text), app.host_guide(text), app.board(text), app.host_seed(text, jsonb) from public, authenticated;
revoke execute on function public.host_thumb(text, text, text, text) from public, authenticated;
grant execute on function app.host_thumb(text, text, text, text), app.guide(text), app.host_guide(text), app.board(text), app.host_seed(text, jsonb) to anon, service_role;
grant execute on function public.host_thumb(text, text, text, text) to anon, service_role;
