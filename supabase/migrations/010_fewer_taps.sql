-- Demo Day 010: the day runs on fewer taps (Kendyl's words, 2026-11-30: "as simple as possible since it's going to be so chaotic").
--   picks          one more setting (app.settings, JSON kept as text): up to four ventures she chose ahead from the
--                  pitch videos, e.g. [4, 12, 19, 27]. Private to the host: no function a guest can call returns it.
--   host_picks     set them; an empty list clears them. A fresh day (host_stage 'reset') leaves them alone.
--   host_propose   the pitch list builds itself: her picks, then the four ventures the room put the most money into
--                  (rounds one and two only, never the judges'), never a venture that takes feedback only, never one
--                  already picked. It returns the list in a shuffled order and CHANGES NOTHING: the host screen shows
--                  it, she can still change it, and nothing reaches the room until she announces (host_pitching).
--   host_pitch     the judges' money opens by itself the first time a pitch clock starts. Once it has been opened
--                  (and perhaps locked) a later pitch never reopens it: locking stays the host's decision.

create or replace function app.picks() returns int[]
language sql stable security definer set search_path = '' as $$
  select coalesce((select array_agg(x.v::int order by x.ord)
                   from app.settings s, jsonb_array_elements_text(s.value::jsonb) with ordinality as x (v, ord)
                   where s.key = 'picks'), '{}'::int[])
$$;

create or replace function app.host_picks(p_host text, p_ns int[]) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare ns int[] := coalesce(p_ns, '{}'); bad text;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if coalesce(array_length(ns, 1), 0) > 4 then return app.err('picks', 'Up to four picks.'); end if;
  if (select count(distinct u.x) from unnest(ns) as u (x)) <> coalesce(array_length(ns, 1), 0) then return app.err('picks', 'That venture is already picked.'); end if;
  -- the alias is u (x), never n: an unqualified n inside would be the venture's own column, and every number would pass
  if exists (select 1 from unnest(ns) as u (x) where not exists (select 1 from app.ventures v where v.n = u.x and v.name is not null)) then
    return app.err('no_venture', 'That venture isn''t on the floor.');
  end if;
  select string_agg(v.name, ', ' order by v.n) into bad from app.ventures v where v.feedback_only and v.n = any (ns);
  if bad is not null then return app.err('not_eligible', bad || ' takes feedback, not money, and is not in the final pitches.'); end if;
  if coalesce(array_length(ns, 1), 0) = 0 then
    delete from app.settings where key = 'picks';
  else
    perform app.set_json('picks', to_jsonb(ns));
  end if;
  return jsonb_build_object('ok', true, 'picks', to_jsonb(app.picks()));
end $$;

create or replace function app.host_propose(p_host text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare pk int[]; top jsonb; top_ns int[]; cut bigint; tied jsonb; r2 app.rounds;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  -- a pick that was switched to feedback only since it was picked is passed over
  select coalesce(array_agg(p.n order by p.ord), '{}'::int[]) into pk
    from unnest(app.picks()) with ordinality as p (n, ord)
    join app.ventures v on v.n = p.n and v.name is not null and not v.feedback_only;
  with room as (
    select v.n, sum(i.amount)::bigint as room, count(*)::int as backers
      from app.ventures v join app.investments i on i.venture_n = v.n and i.round in (1, 2)
     where v.name is not null and not v.feedback_only and not (v.n = any (pk))
     group by v.n having sum(i.amount) > 0
  ), ranked as (
    select r.*, row_number() over (order by r.room desc, r.backers desc, r.n) as place from room r
  )
  select coalesce(jsonb_agg(jsonb_build_object('n', n, 'room', room, 'backers', backers) order by place) filter (where place <= 4), '[]'::jsonb),
         coalesce(array_agg(n order by place) filter (where place <= 4), '{}'::int[]),
         min(room) filter (where place <= 4)
    into top, top_ns, cut from ranked;
  -- ventures left off that hold exactly as much room money as the last one on: she is told, and decides
  select coalesce(jsonb_agg(t.n order by t.n), '[]'::jsonb) into tied
    from (select v.n from app.ventures v join app.investments i on i.venture_n = v.n and i.round in (1, 2)
           where v.name is not null and not v.feedback_only and not (v.n = any (pk)) and not (v.n = any (top_ns))
           group by v.n having sum(i.amount) = cut) t;
  select * into r2 from app.rounds where round = 2;
  return jsonb_build_object('ok', true, 'now', now(),
    'picks', to_jsonb(pk), 'top', top, 'tied', tied,
    'list', (select coalesce(jsonb_agg(x.n order by random()), '[]'::jsonb) from unnest(pk || top_ns) as x (n)),
    'round_two_locked', (r2.opens_at is not null and r2.closes_at is not null and r2.closes_at <= now()));
end $$;

-- a pitcher's card and clock (as 008). New: the first pitch clock to start opens the judges' money.
create or replace function app.host_pitch(p_host text, p_n int, p_phase text, p_minutes numeric default 3) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare st jsonb; opened boolean := false;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_phase = 'off' then
    st := app.setting_json('stage') - 'pitch';
    if st->>'scene' = 'pitch' then st := st || jsonb_build_object('scene', 'lineup'); end if;
    perform app.set_json('stage', st);
    return jsonb_build_object('ok', true, 'now', now(), 'stage', st);
  end if;
  if p_phase not in ('up', 'pitch', 'questions') then return app.err('phase', 'up, pitch, questions or off.'); end if;
  if not exists (select 1 from app.ventures v where v.n = p_n and v.pitching and v.name is not null) then
    return app.err('not_pitching', 'That venture is not on the pitch list.');
  end if;
  if p_phase <> 'up' and (p_minutes is null or p_minutes <= 0 or p_minutes > 30) then return app.err('minutes', 'Up to 30 minutes.'); end if;
  st := app.stage_set(jsonb_build_object('scene', 'pitch', 'pitch',
          jsonb_build_object('n', p_n, 'phase', p_phase)
          || case when p_phase = 'up' then '{}'::jsonb
                  else jsonb_build_object('ends_at', now() + make_interval(secs => (p_minutes * 60)::double precision), 'minutes', p_minutes) end));
  if p_phase = 'pitch' then
    update app.rounds set opens_at = now(), closes_at = null where round = 3 and opens_at is null;
    opened := found;
  end if;
  return jsonb_build_object('ok', true, 'now', now(), 'stage', st, 'judges_opened', opened);
end $$;

-- the host screen (as 009). New: her picks.
create or replace function app.host_state(p_host text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true, 'now', now(), 'rounds', app.rounds_json(),
    'stage', app.setting_json('stage'),
    'practice', app.practice_json(),
    'prizes', app.prizes_json(true),
    'picks', to_jsonb(app.picks()),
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
      'bets', (select count(*) from app.investments),
      'placed', (select coalesce(sum(amount), 0)::bigint from app.investments)),
    'students_by_link', app.link_only());
end $$;

-- what the API exposes: thin wrappers, caller's rights
create or replace function public.host_picks(p_host text, p_ns int[]) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_picks(p_host, p_ns) $$;
create or replace function public.host_propose(p_host text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select app.host_propose(p_host) $$;

-- ------------------------------------------------------------------ the tests for this file, always rolled back
create or replace function app.run_tests_fewer_taps() returns table (test text, ok boolean, detail text)
language plpgsql security definer set search_path = '' as $$
declare res jsonb := '[]'::jsonb; r jsonb; h text := 'test-host-key'; why text := 'they proved the cost'; before text;
begin
  begin
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.people; delete from app.ventures;
    delete from app.investment_log where true;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    insert into app.ventures (n, code, round, name, builder, is_spare) values
      (1, 'v0001', 1, 'One', 'A', false), (2, 'v0002', 2, 'Two', 'B', false), (3, 'v0003', 1, 'Three', 'C', false),
      (4, 'v0004', 2, 'Four', 'D', false), (5, 'v0005', 1, 'Five', 'E', false), (6, 'v0006', 2, 'Six', 'F', false),
      (7, 'v0007', 1, 'Seven', 'G', false), (8, 'v0008', 2, 'Eight', 'H', false), (9, 'v0009', 1, 'Nine', 'I', false),
      (10, 'vspare', 1, null, null, true);
    insert into app.people (token, role, name, email, venture_n, walk_round) values
      ('tok-g1', 'guest', 'Guest One', null, null, null), ('tok-g2', 'guest', 'Guest Two', null, null, null),
      ('tok-g3', 'guest', 'Guest Three', null, null, null), ('tok-j1', 'judge', 'Judge One', null, null, null);
    perform public.host_feedback_only(h, 7, true);

    -- her picks, set ahead
    res := app.t(res, 'picks: a wrong host key is refused', app.c(public.host_picks('wrong', array[2])), 'host');
    res := app.t(res, 'picks: the guide password is refused', app.c(public.host_picks('testpass', array[2])), 'host');
    res := app.t(res, 'picks: at most four', app.c(public.host_picks(h, array[1, 2, 3, 4, 5])), 'picks');
    res := app.t(res, 'picks: the same venture twice is refused', app.c(public.host_picks(h, array[2, 2])), 'picks');
    res := app.t(res, 'picks: a venture that is not on the floor is refused', app.c(public.host_picks(h, array[2, 99])), 'no_venture');
    res := app.t(res, 'picks: a spare card with no venture is refused', app.c(public.host_picks(h, array[10])), 'no_venture');
    res := app.t(res, 'picks: a venture that takes feedback only is refused', app.c(public.host_picks(h, array[7])), 'not_eligible');
    res := app.t(res, 'picks: a refused list leaves the picks as they were', (public.host_state(h)->'picks')::text, '[]');
    perform public.host_picks(h, array[6, 2]);
    res := app.t(res, 'picks: the host screen shows them, in her order', (public.host_state(h)->'picks')::text, '[6, 2]');
    res := app.t(res, 'picks: nobody but the host is told (not the board, not the guide, not an account)',
      ((public.board('testpass')::text || public.guide('testpass')::text || public.me('tok-g1')::text) ~ 'picks')::text, 'false');
    res := app.t(res, 'picks: setting them announces nobody', (select count(*)::text from app.ventures where pitching), '0');

    -- the list that builds itself
    res := app.t(res, 'propose: a wrong host key is refused', app.c(public.host_propose('wrong')), 'host');
    res := app.t(res, 'propose: the guide password is refused', app.c(public.host_propose('testpass')), 'host');
    r := public.host_propose(h);
    res := app.t(res, 'propose: with no money placed the list is her picks and nobody else',
      (select string_agg(x, ',' order by x::int) from jsonb_array_elements_text(r->'list') x) || '/' || (r->'top')::text || '/' || (r->>'round_two_locked'), '2,6/[]/false');
    perform public.host_round(h, 1, 'start', 22);
    perform public.invest('tok-g1', 3, 200000, why);
    perform public.invest('tok-g1', 5, 100000, why);
    perform public.invest('tok-g1', 1, 50000, why);
    perform public.invest('tok-g2', 9, 30000, why);
    perform public.host_round(h, 1, 'stop');
    perform public.host_round(h, 2, 'start', 22);
    perform public.invest('tok-g1', 4, 250000, why);
    perform public.invest('tok-g1', 6, 125000, why);
    perform public.invest('tok-g2', 8, 50000, why);
    res := app.t(res, 'propose: while round two runs it says so', public.host_propose(h)->>'round_two_locked', 'false');
    perform public.host_round(h, 2, 'stop');
    r := public.host_propose(h);
    res := app.t(res, 'propose: once round two has locked it says so', r->>'round_two_locked', 'true');
    res := app.t(res, 'propose: the top four by the room''s money, most first, never one she already picked',
      (select string_agg(x->>'n', ',' order by ord) from jsonb_array_elements(r->'top') with ordinality as t (x, ord)), '4,3,5,1');
    res := app.t(res, 'propose: each of the four comes with its room money', (r->'top'->0->>'room') || '/' || (r->'top'->3->>'room'), '250000/50000');
    res := app.t(res, 'propose: the list is her picks and those four, each once',
      (select string_agg(x, ',' order by x::int) from jsonb_array_elements_text(r->'list') x), '1,2,3,4,5,6');
    res := app.t(res, 'propose: a venture left off with the same money as the last one on is named as tied', (r->'tied')::text, '[8]');
    res := app.t(res, 'propose: it announces nobody and writes nothing',
      (select count(*)::text from app.ventures where pitching) || '/' || (select count(*)::text from app.settings where key = 'stage' and value like '%lineup%'), '0/0');
    -- the judges' money never moves who is proposed
    perform public.host_pitching(h, array[9]);
    perform public.host_round(h, 3, 'start', null);
    perform public.invest('tok-j1', 9, 5000000, why);
    perform public.host_round(h, 3, 'reset');
    perform public.host_pitching(h, array[]::int[]);
    res := app.t(res, 'propose: the judges'' money does not count toward the four',
      (select string_agg(x->>'n', ',' order by ord) from jsonb_array_elements(public.host_propose(h)->'top') with ordinality as t (x, ord)), '4,3,5,1');
    perform public.host_picks(h, array[6, 2, 4]);
    res := app.t(res, 'propose: picking one of the four moves the next venture up',
      (select string_agg(x->>'n', ',' order by ord) from jsonb_array_elements(public.host_propose(h)->'top') with ordinality as t (x, ord)), '3,5,1,8');
    perform public.host_picks(h, array[6, 2]);

    -- the judges' money opens with the first pitch
    perform public.host_pitching(h, array[4, 3, 6]);
    perform public.host_pitch(h, 4, 'up');
    res := app.t(res, 'a pitcher''s card going up does not open the judges'' money', app.is_open(3)::text, 'false');
    r := public.host_pitch(h, 4, 'pitch');
    res := app.t(res, 'the first pitch clock to start opens the judges'' money, and says so', app.is_open(3)::text || '/' || (r->>'judges_opened'), 'true/true');
    res := app.t(res, 'a judge can then back a venture that pitches', app.c(public.invest('tok-j1', 4, 1000000, why)), 'ok');
    r := public.host_pitch(h, 3, 'pitch');
    res := app.t(res, 'the next pitch leaves the judges'' money open and does not start it again', app.is_open(3)::text || '/' || (r->>'judges_opened'), 'true/false');
    perform public.host_round(h, 3, 'stop');
    r := public.host_pitch(h, 6, 'pitch');
    res := app.t(res, 'once the host has locked the judges'' money, a later pitch does not reopen it', app.is_open(3)::text || '/' || (r->>'judges_opened'), 'false/false');
    r := public.host_round(h, 3, 'extend', 5);   -- its own statement: a check in the same one would read the rounds as they were before it
    res := app.t(res, 'the host can still open it by hand', app.c(r) || '/' || app.is_open(3)::text, 'ok/true');

    -- a fresh day keeps her picks; clearing them is her tap
    perform public.host_stage(h, 'reset');
    res := app.t(res, 'a fresh day leaves her picks alone', (public.host_state(h)->'picks')::text, '[6, 2]');
    perform public.host_picks(h, array[]::int[]);
    res := app.t(res, 'an empty list clears the picks', (public.host_state(h)->'picks')::text || '/' || (select count(*)::text from app.settings where key = 'picks'), '[]/0');
    res := app.t(res, 'the host screen is told how much is placed in all', public.host_state(h)->'counts'->>'placed', '6805000');

    -- the wrappers run with the caller's rights: the API role must hold what they name
    res := app.t(res, 'the API role holds the functions behind the picks and the proposal',
      (select string_agg(f, ',' order by f) from unnest(array['app.host_picks(text,integer[])', 'app.host_propose(text)', 'app.host_pitch(text,integer,text,numeric)']) f
        where not has_function_privilege('anon', f, 'execute')), null);

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the fewer-taps test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $$;

create or replace function app.run_tests() returns table (test text, ok boolean, detail text)
language sql security definer set search_path = '' as $$
  select * from app.run_tests_core() union all select * from app.run_tests_link_only()
  union all select * from app.run_tests_host_board() union all select * from app.run_tests_feedback_only()
  union all select * from app.run_tests_fewer_taps()
$$;

-- ------------------------------------------------------------------ who may call what
revoke execute on function app.picks(), app.run_tests_fewer_taps(), app.run_tests() from public, anon, authenticated;
revoke execute on function app.host_picks(text, int[]), app.host_propose(text), app.host_pitch(text, int, text, numeric), app.host_state(text) from public, authenticated;
revoke execute on function public.host_picks(text, int[]), public.host_propose(text) from public, authenticated;
grant execute on function app.host_picks(text, int[]), app.host_propose(text), app.host_pitch(text, int, text, numeric), app.host_state(text) to anon, service_role;
grant execute on function public.host_picks(text, int[]), public.host_propose(text) to anon, service_role;
