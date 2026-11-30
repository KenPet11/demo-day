-- Demo Day 008: the host's stage, the room's board, the kickoff practice bet and the reveal.
-- Three settings hold it (app.settings, JSON kept as text):
--   stage     what the board shows: {"scene": welcome|round|lineup|pitch|practice|awards, "round": 1|2,
--             "pitch": {"n", "phase": up|pitch|questions, "ends_at", "minutes"}}
--   practice  the kickoff demo: {"on": true, "bet": {"n", "amount", "reason", "who", "at"}}.
--             It is never a row in app.investments or app.investment_log, so clearing it touches no real money.
--   prizes    the reveal: {"current": cx|spark|judgment|all, "<prize>": {"status": hidden|named|revealed, "winners": [...], "detail": ""}}
-- THE RULE: app.board is the only new function a non-host can call. It returns a winner or a total only for a
-- prize whose status is "revealed". The count itself stays in host_totals, behind the host key.

create or replace function app.setting_json(p_key text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.value::jsonb from app.settings s where s.key = p_key), '{}'::jsonb)
$$;

create or replace function app.set_json(p_key text, p jsonb) returns void
language sql volatile security definer set search_path = '' as $$
  insert into app.settings (key, value) values (p_key, p::text)
  on conflict (key) do update set value = excluded.value
$$;

-- merge keys into the stage; a key set to null is removed
create or replace function app.stage_set(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare st jsonb := jsonb_strip_nulls(app.setting_json('stage') || p);
begin
  perform app.set_json('stage', st);
  return st;
end $$;

-- what the board shows of a venture: never more than the guide shows
create or replace function app.card(p_n int) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('n', v.n, 'name', v.name, 'builder', v.builder, 'photo', v.photo_url, 'round', v.round)
  from app.ventures v where v.n = p_n and v.name is not null
$$;

create or replace function app.lineup() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(app.card(v.n) || jsonb_build_object('order', v.pitch_order) order by v.pitch_order), '[]'::jsonb)
  from app.ventures v where v.pitching and v.name is not null
$$;

-- null while practice is off
create or replace function app.practice_json() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('on', true, 'bet',
           case when s.value::jsonb ? 'bet'
                then app.card((s.value::jsonb->'bet'->>'n')::int) || ((s.value::jsonb->'bet') - 'n') end)
  from app.settings s where s.key = 'practice'
$$;

-- stored winners ({"n": 12} or {"name": "typed"}) as the board draws them
create or replace function app.winners_json(p jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(case when x.e ? 'n'
                                 then coalesce((select jsonb_build_object('n', v.n, 'name', v.name, 'builder', v.builder, 'photo', v.photo_url)
                                                from app.ventures v where v.n = (x.e->>'n')::int), '{}'::jsonb) || (x.e - 'n')
                                 else x.e end order by x.ord), '[]'::jsonb)
  from jsonb_array_elements(coalesce(p, '[]'::jsonb)) with ordinality as x (e, ord)
$$;

-- the three prizes, always in the order they are given. p_all false (the board): winners and detail only once revealed.
create or replace function app.prizes_json(p_all boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('current', j.j->'current', 'prizes',
    (select jsonb_agg(
       jsonb_build_object('key', k.key, 'status', coalesce(j.j->k.key->>'status', 'hidden'))
       || case when p_all or j.j->k.key->>'status' = 'revealed'
               then jsonb_build_object('winners', app.winners_json(j.j->k.key->'winners'), 'detail', coalesce(j.j->k.key->>'detail', ''))
               else '{}'::jsonb end
       order by k.ord)
     from (values ('cx', 1), ('spark', 2), ('judgment', 3)) k (key, ord)))
  from (select app.setting_json('prizes') as j) j
$$;

-- ------------------------------------------------------------------ the room's board
-- Opens with anything that opens the guide (the password, the room code, a card, a personal link) or the host key.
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

-- ------------------------------------------------------------------ the host screen
-- everything the host screen draws, in one call. The count is not in here: it is host_totals, asked for on its own.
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
                 'photo', v.photo_url, 'pitching', v.pitching, 'pitch_order', v.pitch_order) order by v.n), '[]'::jsonb)
               from app.ventures v where v.name is not null),
    'counts', jsonb_build_object(
      'students', (select count(*) from app.people where role = 'student'),
      'guests', (select count(*) from app.people where role = 'guest'),
      'backers', (select count(distinct person_id) from app.investments),
      'bets', (select count(*) from app.investments)),
    'students_by_link', app.link_only());
end $$;

-- the guide, for the host's own phone in practice (the same profiles a guest sees)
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
        'pitching', v.pitching, 'pitch_order', v.pitch_order) order by v.n), '[]'::jsonb)
      from app.ventures v where not (v.is_spare and v.name is null)));
end $$;

-- start, stop, extend or reset a round (as 003). New: starting round one or two puts its countdown on the board.
create or replace function app.host_round(p_host text, p_round int, p_action text, p_minutes numeric default 22) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_round not in (1, 2, 3) then return app.err('round', 'No such round.'); end if;
  if p_action = 'start' then
    update app.rounds set opens_at = now(),
           closes_at = case when p_minutes is null then null else now() + make_interval(secs => (p_minutes * 60)::double precision) end
     where round = p_round;
    if p_round in (1, 2) then perform app.stage_set(jsonb_build_object('scene', 'round', 'round', p_round)); end if;
  elsif p_action = 'stop' then
    update app.rounds set closes_at = now() where round = p_round and opens_at is not null;
  elsif p_action = 'extend' then
    update app.rounds set closes_at = greatest(coalesce(closes_at, now()), now()) + make_interval(secs => (coalesce(p_minutes, 1) * 60)::double precision)
     where round = p_round and opens_at is not null;
  elsif p_action = 'reset' then
    update app.rounds set opens_at = null, closes_at = null where round = p_round;
  else
    return app.err('action', 'start, stop, extend or reset.');
  end if;
  return jsonb_build_object('ok', true, 'now', now(), 'rounds', app.rounds_json());
end $$;

-- put a scene on the board by hand. 'reset' clears the stage, the practice bet and every prize: a fresh day.
create or replace function app.host_stage(p_host text, p_scene text, p_round int default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare rnd int := coalesce(p_round, (app.setting_json('stage')->>'round')::int);
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_scene = 'reset' then
    delete from app.settings where key in ('stage', 'practice', 'prizes');
    return jsonb_build_object('ok', true, 'stage', '{}'::jsonb);
  end if;
  if p_scene not in ('welcome', 'round', 'lineup', 'awards') then return app.err('scene', 'welcome, round, lineup or awards.'); end if;
  if p_scene = 'round' and (rnd is null or rnd not in (1, 2)) then return app.err('round', 'Round one or round two.'); end if;
  return jsonb_build_object('ok', true, 'stage',
    app.stage_set(jsonb_build_object('scene', p_scene) || case when p_scene = 'round' then jsonb_build_object('round', rnd) else '{}'::jsonb end));
end $$;

-- a pitcher's card and clock. up: the card, clock waiting. pitch | questions: the clock runs p_minutes from now. off: card down.
create or replace function app.host_pitch(p_host text, p_n int, p_phase text, p_minutes numeric default 3) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare st jsonb;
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
  return jsonb_build_object('ok', true, 'now', now(), 'stage', st);
end $$;

-- the kickoff practice bet. on | bet | clear | off. The bet follows a guest's rules (at most $250,000, a reason of
-- three words) and lives only in the 'practice' setting.
create or replace function app.host_practice(p_host text, p_action text, p_venture int default null, p_amount bigint default null,
                                             p_reason text default null, p_who text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare reason text := btrim(regexp_replace(coalesce(p_reason, ''), '\s+', ' ', 'g')); words int;
        who text := left(btrim(regexp_replace(coalesce(p_who, ''), '\s+', ' ', 'g')), 40);
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_action = 'on' then
    if not exists (select 1 from app.settings where key = 'practice') then perform app.set_json('practice', '{"on": true}'::jsonb); end if;
    perform app.stage_set(jsonb_build_object('scene', 'practice'));
  elsif p_action = 'off' then
    delete from app.settings where key = 'practice';
    if app.setting_json('stage')->>'scene' = 'practice' then perform app.stage_set(jsonb_build_object('scene', 'welcome')); end if;
  elsif p_action = 'clear' then
    update app.settings set value = '{"on": true}' where key = 'practice';
  elsif p_action = 'bet' then
    if not exists (select 1 from app.settings where key = 'practice') then
      return app.err('practice_off', 'Practice is off. Start it on the host screen first.');
    end if;
    if not exists (select 1 from app.ventures v where v.n = p_venture and v.name is not null) then
      return app.err('no_venture', 'That venture isn''t on the floor.');
    end if;
    if p_amount is null or p_amount <= 0 then return app.err('amount', 'Type an amount.'); end if;
    if p_amount > 250000 then
      return app.err('cap_half', 'One venture can take at most half of your round.') || jsonb_build_object('cap', 250000);
    end if;
    select count(*) into words from regexp_split_to_table(reason, ' ') w where w ~ '[[:alnum:]]';
    if words < 3 then return app.err('reason', 'Say why, in at least three words. It''s the feedback the builder gets.'); end if;
    perform app.set_json('practice', jsonb_build_object('on', true, 'bet', jsonb_build_object('n', p_venture, 'amount', p_amount,
      'reason', left(reason, 600), 'who', coalesce(nullif(who, ''), 'Kendyl'), 'at', now())));
    perform app.stage_set(jsonb_build_object('scene', 'practice'));
  else
    return app.err('action', 'on, bet, clear or off.');
  end if;
  return jsonb_build_object('ok', true, 'now', now(), 'practice', app.practice_json());
end $$;

-- the reveal. Prizes: cx (Best customer experience), spark (Most Spark points), judgment (Best AI Native Judgment).
--   set     enter who won cx or spark: p_winners [{"n": 12}] or [{"name": "typed"}], p_detail a short count ("14 tokens")
--   name    the board names the prize and holds the winner back
--   reveal  the board shows the winner. judgment is counted here, at this tap, from every bet: the most money, the
--           room's and the judges' together; a tie is two winners. Refused while any round is still open.
--   hide    take it back
--   all     every revealed prize on one board       title   the awards title card
create or replace function app.host_prize(p_host text, p_prize text, p_action text, p_winners jsonb default null, p_detail text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pz jsonb := app.setting_json('prizes'); me jsonb; w jsonb := '[]'::jsonb; e jsonb; nm text;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_action = 'title' then
    pz := pz - 'current';
  elsif p_action = 'all' then
    pz := pz || jsonb_build_object('current', 'all');
  else
    if p_prize is null or p_prize not in ('cx', 'spark', 'judgment') then return app.err('prize', 'cx, spark or judgment.'); end if;
    me := coalesce(pz->p_prize, '{}'::jsonb);
    if p_action = 'set' then
      if p_prize = 'judgment' then return app.err('prize', 'The app counts this one. Nobody enters it.'); end if;
      if jsonb_typeof(coalesce(p_winners, '[]'::jsonb)) <> 'array' then return app.err('winners', 'Up to four winners.'); end if;
      if jsonb_array_length(coalesce(p_winners, '[]'::jsonb)) > 4 then return app.err('winners', 'Up to four winners.'); end if;
      for e in select * from jsonb_array_elements(coalesce(p_winners, '[]'::jsonb)) loop
        if e ? 'n' then
          if not exists (select 1 from app.ventures v where v.n = (e->>'n')::int and v.name is not null) then
            return app.err('no_venture', 'That venture isn''t on the floor.');
          end if;
          w := w || jsonb_build_array(jsonb_build_object('n', (e->>'n')::int));
        else
          nm := left(btrim(regexp_replace(coalesce(e->>'name', ''), '\s+', ' ', 'g')), 80);
          if length(nm) < 2 then return app.err('winners', 'Type the winner''s name.'); end if;
          w := w || jsonb_build_array(jsonb_build_object('name', nm));
        end if;
      end loop;
      me := me || jsonb_build_object('winners', w, 'detail', left(btrim(coalesce(p_detail, '')), 60));
    elsif p_action = 'name' then
      me := me || jsonb_build_object('status', 'named');
      if p_prize = 'judgment' then me := me - 'winners'; end if;
      pz := pz || jsonb_build_object('current', p_prize);
    elsif p_action = 'reveal' then
      if p_prize = 'judgment' then
        if exists (select 1 from app.rounds r where app.is_open(r.round)) then
          return app.err('still_open', 'A round is still open. Lock it first: the count is not final.');
        end if;
        select coalesce(jsonb_agg(jsonb_build_object('n', t.n, 'total', t.total, 'room', t.room, 'judges', t.judges, 'backers', t.backers) order by t.n), '[]'::jsonb)
          into w
          from (select v.n, sum(i.amount)::bigint as total,
                       coalesce(sum(i.amount) filter (where i.round in (1, 2)), 0)::bigint as room,
                       coalesce(sum(i.amount) filter (where i.round = 3), 0)::bigint as judges,
                       count(*)::int as backers
                  from app.ventures v join app.investments i on i.venture_n = v.n
                 where v.name is not null group by v.n) t
         where t.total = (select max(q.s) from (select sum(i2.amount) as s from app.investments i2 group by i2.venture_n) q);
        if jsonb_array_length(w) = 0 then return app.err('no_money', 'No money has been placed.'); end if;
        me := me || jsonb_build_object('winners', w, 'detail', '');
      elsif jsonb_array_length(coalesce(me->'winners', '[]'::jsonb)) = 0 then
        return app.err('no_winner', 'Enter the winner first.');
      end if;
      me := me || jsonb_build_object('status', 'revealed');
      pz := pz || jsonb_build_object('current', p_prize);
    elsif p_action = 'hide' then
      me := me || jsonb_build_object('status', 'hidden');
      if p_prize = 'judgment' then me := me - 'winners'; end if;
      if pz->>'current' = p_prize then pz := pz - 'current'; end if;
    else
      return app.err('action', 'set, name, reveal, hide, all or title.');
    end if;
    pz := pz || jsonb_build_object(p_prize, me);
  end if;
  perform app.set_json('prizes', pz);
  if p_action in ('name', 'reveal', 'all', 'title') then perform app.stage_set(jsonb_build_object('scene', 'awards')); end if;
  return jsonb_build_object('ok', true, 'prizes', app.prizes_json(true));
end $$;

-- a judge's seat taken by someone else (a colleague sent in their place): the same link, the new name
create or replace function app.host_judge(p_host text, p_name text, p_new_name text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare nm text := btrim(regexp_replace(coalesce(p_new_name, ''), '\s+', ' ', 'g'));
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if length(nm) < 2 or length(nm) > 80 or nm !~ '[[:alpha:]]' then return app.err('name', 'Type the judge''s name.'); end if;
  begin
    update app.people set name = nm where role = 'judge' and name_key = lower(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')));
    if not found then return app.err('who', 'No judge by that name.'); end if;
  exception when unique_violation then
    return app.err('taken', 'Someone in the room already has that name.');
  end;
  return jsonb_build_object('ok', true, 'name', nm);
end $$;

-- ------------------------------------------------------------------ what the API exposes: thin wrappers, caller's rights
create or replace function public.board(p_key text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select app.board(p_key) $$;
create or replace function public.host_state(p_host text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select app.host_state(p_host) $$;
create or replace function public.host_guide(p_host text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select app.host_guide(p_host) $$;
create or replace function public.host_stage(p_host text, p_scene text, p_round int default null) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_stage(p_host, p_scene, p_round) $$;
create or replace function public.host_pitch(p_host text, p_n int, p_phase text, p_minutes numeric default 3) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_pitch(p_host, p_n, p_phase, p_minutes) $$;
create or replace function public.host_practice(p_host text, p_action text, p_venture int default null, p_amount bigint default null,
                                                p_reason text default null, p_who text default null) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_practice(p_host, p_action, p_venture, p_amount, p_reason, p_who) $$;
create or replace function public.host_prize(p_host text, p_prize text, p_action text, p_winners jsonb default null, p_detail text default null) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_prize(p_host, p_prize, p_action, p_winners, p_detail) $$;
create or replace function public.host_judge(p_host text, p_name text, p_new_name text) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_judge(p_host, p_name, p_new_name) $$;

-- ------------------------------------------------------------------ the tests for this file, always rolled back
create or replace function app.run_tests_host_board() returns table (test text, ok boolean, detail text)
language plpgsql security definer set search_path = '' as $$
declare res jsonb := '[]'::jsonb; r jsonb; b jsonb; h text := 'test-host-key'; why text := 'they proved the cost';
        n1 bigint; n2 bigint; hidden text := '"(winners|detail|total|room|judges|backers)"';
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
      (4, 'v0004', 2, 'Four', 'D', false), (5, 'v0005', 1, 'Five', 'E', false), (6, 'v0006', 2, 'Six', 'F', false),
      (9, 'vspare', 1, null, null, true);
    insert into app.people (token, role, name, email, venture_n, walk_round) values
      ('tok-sa', 'student', 'Stu A', 'a@example.edu', 1, 2), ('tok-sb', 'student', 'Stu B', 'b@example.edu', 2, 1),
      ('tok-g', 'guest', 'Guest One', null, null, null),
      ('tok-j1', 'judge', 'Judge One', null, null, null), ('tok-j2', 'judge', 'Judge Two', null, null, null);
    insert into app.blocked (person_id, venture_n)
      select p.id, x.n from app.people p join (values ('tok-sa', 1), ('tok-sa', 2), ('tok-sb', 2), ('tok-sb', 1)) x (tok, n) on x.tok = p.token;

    -- who the board opens for
    res := app.t(res, 'board refuses a wrong key', app.c(public.board('nope')), 'no_entry');
    res := app.t(res, 'board refuses an empty key', app.c(public.board('')), 'no_entry');
    res := app.t(res, 'board opens with the password, the room code, a card, a personal link and the host key',
      app.c(public.board('testpass')) || app.c(public.board('TESTDOOR')) || app.c(public.board('v0003')) || app.c(public.board('tok-g')) || app.c(public.board(h)), 'okokokokok');
    res := app.t(res, 'the host screen refuses a wrong key', app.c(public.host_state('wrong')), 'host');
    res := app.t(res, 'the host screen refuses a key that only opens the guide', app.c(public.host_state('testpass')), 'host');
    res := app.t(res, 'the host screen opens with the host key', app.c(public.host_state(h)), 'ok');
    b := public.board('testpass');
    res := app.t(res, 'a fresh board says welcome, with no pitcher, no practice and three prizes hidden',
      (b->>'scene') || '/' || (b->'pitch')::text || '/' || (b->'practice')::text || '/' ||
      (select string_agg(x->>'status', ',') from jsonb_array_elements(b->'awards'->'prizes') x), 'welcome/null/null/hidden,hidden,hidden');
    res := app.t(res, 'the board counts the ventures, not the spare card', b->>'ventures', '6');
    res := app.t(res, 'the host''s guide is the guide', ((public.host_guide(h)->'ventures') = (public.guide('testpass')->'ventures'))::text, 'true');
    res := app.t(res, 'the host''s guide refuses a wrong key', app.c(public.host_guide('testpass')), 'host');

    -- a round puts its countdown on the board
    perform public.host_round(h, 1, 'start', 22);
    b := public.board('testpass');
    res := app.t(res, 'starting round one puts its countdown on the board', (b->>'scene') || '/' || (b->>'round'), 'round/1');
    res := app.t(res, 'the stage refuses a wrong host key', app.c(public.host_stage('wrong', 'welcome')), 'host');
    res := app.t(res, 'the stage refuses a scene it does not have', app.c(public.host_stage(h, 'fireworks')), 'scene');
    perform public.host_stage(h, 'lineup');
    res := app.t(res, 'the host can put the pitch list on the board by hand', public.board('testpass')->>'scene', 'lineup');
    perform public.host_stage(h, 'round', 2);
    res := app.t(res, 'the host can put round two''s clock on the board by hand', (public.board('testpass')->>'scene') || '/' || (public.board('testpass')->>'round'), 'round/2');
    perform public.host_stage(h, 'welcome');

    -- one real bet, so "practice touches nothing real" has something to be wrong about
    perform public.invest('tok-g', 3, 123457, why);
    select count(*) into n1 from app.investments; select count(*) into n2 from app.investment_log;

    -- the kickoff practice bet
    res := app.t(res, 'practice refuses a wrong host key', app.c(public.host_practice('wrong', 'on')), 'host');
    res := app.t(res, 'a practice bet is refused while practice is off', app.c(public.host_practice(h, 'bet', 3, 100000, why)), 'practice_off');
    perform public.host_practice(h, 'on');
    b := public.board('testpass');
    res := app.t(res, 'starting practice puts the practice scene on the board, waiting for a bet',
      (b->>'scene') || '/' || (b->'practice'->>'on') || '/' || (b->'practice'->'bet')::text, 'practice/true/null');
    res := app.t(res, 'a practice bet needs a reason of three words', app.c(public.host_practice(h, 'bet', 3, 100000, 'nice demo')), 'reason');
    res := app.t(res, 'a practice bet follows a guest''s cap', app.c(public.host_practice(h, 'bet', 3, 250001, why)), 'cap_half');
    res := app.t(res, 'a practice bet needs a real venture', app.c(public.host_practice(h, 'bet', 99, 100000, why)), 'no_venture');
    res := app.t(res, 'a practice bet needs an amount', app.c(public.host_practice(h, 'bet', 3, 0, why)), 'amount');
    r := public.host_practice(h, 'bet', 5, 250000, '  they   proved the cost ', 'Kendyl');
    b := public.board('testpass');
    res := app.t(res, 'the practice bet shows on the board: who, how much, which venture, why',
      (b->'practice'->'bet'->>'who') || '/' || (b->'practice'->'bet'->>'amount') || '/' || (b->'practice'->'bet'->>'name') || '/' || (b->'practice'->'bet'->>'reason'),
      'Kendyl/250000/Five/they proved the cost');
    res := app.t(res, 'the practice bet is no bet: not in the bets, not in the record, not in the count',
      ((select count(*) from app.investments) - n1)::text || '/' || ((select count(*) from app.investment_log) - n2)::text || '/' ||
      (select string_agg((x->>'total'), ',' order by (x->>'n')::int) from jsonb_array_elements(public.host_totals(h)->'ventures') x), '0/0/0,0,123457,0,0,0');
    res := app.t(res, 'the practice bet moves nobody''s money', app.money_left(public.me('tok-g'), 1), '376543');
    perform public.host_practice(h, 'clear');
    b := public.board('testpass');
    res := app.t(res, 'clearing the practice bet takes it off the board and leaves practice on', (b->'practice'->>'on') || '/' || (b->'practice'->'bet')::text, 'true/null');
    perform public.host_practice(h, 'bet', 5, 50000, why);
    perform public.host_practice(h, 'off');
    b := public.board('testpass');
    res := app.t(res, 'ending practice clears it and puts the welcome back', (b->'practice')::text || '/' || (b->>'scene'), 'null/welcome');
    res := app.t(res, 'after practice the real bet stands exactly as it was',
      (select count(*)::text || '/' || sum(amount)::text from app.investments) || '/' || ((select count(*) from app.investment_log) - n2)::text, '1/123457/0');

    -- who pitches, the card and the clock
    perform public.host_pitching(h, array[4, 3]);
    res := app.t(res, 'the board lists who pitches, in order', (select string_agg(x->>'n', ',' order by (x->>'order')::int) from jsonb_array_elements(public.board('testpass')->'lineup') x), '4,3');
    res := app.t(res, 'the pitch clock refuses a wrong host key', app.c(public.host_pitch('wrong', 4, 'up')), 'host');
    res := app.t(res, 'a venture that is not pitching cannot go up', app.c(public.host_pitch(h, 5, 'up')), 'not_pitching');
    res := app.t(res, 'the pitch clock refuses a phase it does not have', app.c(public.host_pitch(h, 4, 'encore')), 'phase');
    perform public.host_pitch(h, 4, 'up');
    b := public.board('testpass');
    res := app.t(res, 'a pitcher''s card goes on the board with the clock waiting',
      (b->>'scene') || '/' || (b->'pitch'->>'name') || '/' || (b->'pitch'->>'phase') || '/' || (b->'pitch'->>'order') || ' of ' || (b->'pitch'->>'of') || '/' || coalesce(b->'pitch'->>'ends_at', 'no clock'),
      'pitch/Four/up/1 of 2/no clock');
    perform public.host_pitch(h, 4, 'pitch');
    b := public.board('testpass');
    res := app.t(res, 'the pitch runs three minutes',
      (b->'pitch'->>'phase') || '/' || round(extract(epoch from ((b->'pitch'->>'ends_at')::timestamptz - (b->>'now')::timestamptz)))::text, 'pitch/180');
    perform public.host_pitch(h, 4, 'questions');
    b := public.board('testpass');
    res := app.t(res, 'the judges'' questions run three minutes',
      (b->'pitch'->>'phase') || '/' || round(extract(epoch from ((b->'pitch'->>'ends_at')::timestamptz - (b->>'now')::timestamptz)))::text, 'questions/180');
    perform public.host_pitch(h, 3, 'pitch', 0.5);
    b := public.board('testpass');
    res := app.t(res, 'the next pitcher replaces the card, and the clock takes another length',
      (b->'pitch'->>'name') || '/' || round(extract(epoch from ((b->'pitch'->>'ends_at')::timestamptz - (b->>'now')::timestamptz)))::text, 'Three/30');
    perform public.host_pitch(h, 3, 'off');
    b := public.board('testpass');
    res := app.t(res, 'taking the card down returns the board to the pitch list', (b->'pitch')::text || '/' || (b->>'scene'), 'null/lineup');

    -- judges: who is here, and a seat taken by a colleague
    perform public.host_present(h, 'Judge Two', false);
    res := app.t(res, 'the host screen shows each judge''s share',
      (select string_agg((x->>'name') || ' ' || (x->>'share'), ', ' order by x->>'name') from jsonb_array_elements(public.host_state(h)->'judges') x),
      'Judge One 20000000, Judge Two 0');
    perform public.host_present(h, 'Judge Two', true);
    res := app.t(res, 'renaming a judge refuses a wrong host key', app.c(public.host_judge('wrong', 'Judge Two', 'Colleague Smith')), 'host');
    res := app.t(res, 'a judge cannot take a name someone already has', app.c(public.host_judge(h, 'Judge Two', 'guest one')), 'taken');
    res := app.t(res, 'renaming needs a judge by that name', app.c(public.host_judge(h, 'Nobody Here', 'Colleague Smith')), 'who');
    perform public.host_judge(h, ' judge  two ', 'Colleague Smith');
    res := app.t(res, 'a colleague takes a judge''s seat: the same link, the new name, the same share',
      (public.me('tok-j2')->'person'->>'name') || '/' || app.money_held(public.me('tok-j2'), 3), 'Colleague Smith/10000000');

    -- the money for the reveal: the room puts Three ahead; the judges put Four on top
    perform public.invest('tok-sb', 3, 300000, why);
    perform public.host_round(h, 2, 'start', 22);
    perform public.invest('tok-sa', 4, 200000, why);
    perform public.host_round(h, 3, 'start', null);
    perform public.invest('tok-j1', 4, 1000000, why);

    -- nothing leaks before the reveal
    res := app.t(res, 'before the reveal the board carries no winner and no total', (public.board('tok-g')::text ~ hidden)::text, 'false');
    res := app.t(res, 'before the reveal the guide carries no total either', (public.guide('tok-g')::text ~ hidden)::text, 'false');
    res := app.t(res, 'the reveal refuses a wrong host key', app.c(public.host_prize('wrong', 'cx', 'name')), 'host');
    res := app.t(res, 'the reveal refuses a key that only opens the guide', app.c(public.host_prize('testpass', 'judgment', 'reveal')), 'host');
    res := app.t(res, 'the reveal refuses a prize it does not have', app.c(public.host_prize(h, 'best hat', 'name')), 'prize');
    res := app.t(res, 'the top prize cannot be revealed while a round is open', app.c(public.host_prize(h, 'judgment', 'reveal')), 'still_open');
    perform public.host_round(h, 1, 'stop'); perform public.host_round(h, 2, 'stop'); perform public.host_round(h, 3, 'stop');

    -- a prize the host enters: Best customer experience
    res := app.t(res, 'a prize with no winner entered cannot be revealed', app.c(public.host_prize(h, 'spark', 'reveal')), 'no_winner');
    res := app.t(res, 'a winner must be a real venture', app.c(public.host_prize(h, 'cx', 'set', '[{"n": 99}]'::jsonb)), 'no_venture');
    res := app.t(res, 'nobody enters the top prize by hand', app.c(public.host_prize(h, 'judgment', 'set', '[{"n": 3}]'::jsonb)), 'prize');
    perform public.host_prize(h, 'cx', 'set', '[{"n": 5}]'::jsonb, '14 tokens');
    b := public.board('tok-g');
    res := app.t(res, 'a winner the host has entered stays off the board', (b->'awards'->'prizes'->0->>'status') || '/' || (b::text ~ hidden)::text || '/' || (b->>'scene'), 'hidden/false/round');
    res := app.t(res, 'the host sees the winner they entered', public.host_state(h)->'prizes'->'prizes'->0->'winners'->0->>'name', 'Five');
    perform public.host_prize(h, 'cx', 'name');
    b := public.board('tok-g');
    res := app.t(res, 'naming a prize puts it on the board and holds the winner back',
      (b->>'scene') || '/' || (b->'awards'->>'current') || '/' || (b->'awards'->'prizes'->0->>'status') || '/' || (b::text ~ hidden)::text, 'awards/cx/named/false');
    perform public.host_prize(h, 'cx', 'reveal');
    b := public.board('tok-g');
    res := app.t(res, 'revealing it shows the winner and the count the host typed',
      (b->'awards'->'prizes'->0->'winners'->0->>'name') || '/' || (b->'awards'->'prizes'->0->'winners'->0->>'builder') || '/' || (b->'awards'->'prizes'->0->>'detail'), 'Five/E/14 tokens');
    res := app.t(res, 'one prize revealed leaves the other two closed',
      ((b->'awards'->'prizes'->1) ? 'winners')::text || '/' || ((b->'awards'->'prizes'->2) ? 'winners')::text || '/' || (b::text ~ '"(total|room|backers)"')::text, 'false/false/false');

    -- Most Spark points: a typed name, and a tie
    perform public.host_prize(h, 'spark', 'set', '[{"name": "  Typed   Name "}, {"n": 1}]'::jsonb, '1,240 Spark');
    perform public.host_prize(h, 'spark', 'reveal');
    b := public.board('tok-g');
    res := app.t(res, 'a winner can be a typed name, and a tie is two winners',
      (b->'awards'->>'current') || '/' || (b->'awards'->'prizes'->1->'winners'->0->>'name') || '/' || (b->'awards'->'prizes'->1->'winners'->1->>'builder'), 'spark/Typed Name/Stu A');

    -- Best AI Native Judgment: counted at the tap
    perform public.host_prize(h, 'judgment', 'name');
    res := app.t(res, 'naming the top prize still shows no total', (public.board('tok-g')::text ~ '"(total|room|backers)"')::text, 'false');
    perform public.host_prize(h, 'judgment', 'reveal');
    b := public.board('tok-g');
    res := app.t(res, 'the top prize is the most money, the room''s and the judges'' together',
      jsonb_array_length(b->'awards'->'prizes'->2->'winners')::text || '/' || (b->'awards'->'prizes'->2->'winners'->0->>'name') || '/' ||
      (b->'awards'->'prizes'->2->'winners'->0->>'total') || '/' || (b->'awards'->'prizes'->2->'winners'->0->>'room') || '/' ||
      (b->'awards'->'prizes'->2->'winners'->0->>'judges') || '/' || (b->'awards'->'prizes'->2->'winners'->0->>'backers'), '1/Four/1200000/200000/1000000/2');
    res := app.t(res, 'the reveal shows the winner''s total and nobody else''s', (select count(*)::text from regexp_matches(b::text, '"total"', 'g')), '1');
    perform public.host_prize(h, 'judgment', 'hide');
    b := public.board('tok-g');
    res := app.t(res, 'taking the top prize back closes it again', (b->'awards'->'prizes'->2->>'status') || '/' || (b::text ~ '"(total|room|backers)"')::text, 'hidden/false');
    perform public.host_round(h, 3, 'extend', 5);
    perform public.invest('tok-j2', 3, 776543, why);
    perform public.host_round(h, 3, 'stop');
    perform public.host_prize(h, 'judgment', 'reveal');
    res := app.t(res, 'a tie at the top is two winners',
      (select string_agg((x->>'name') || ' ' || (x->>'total'), ', ' order by (x->>'n')::int) from jsonb_array_elements(public.board('tok-g')->'awards'->'prizes'->2->'winners') x),
      'Three 1200000, Four 1200000');
    perform public.host_prize(h, null, 'all');
    res := app.t(res, 'all three prizes can share one board', public.board('tok-g')->'awards'->>'current', 'all');
    perform public.host_prize(h, null, 'title');
    res := app.t(res, 'the awards title card names no prize', (public.board('tok-g')->'awards'->'current')::text || '/' || (public.board('tok-g')->>'scene'), 'null/awards');
    perform public.host_prize(h, 'judgment', 'hide');
    perform public.host_wipe(h, 'bets');
    res := app.t(res, 'with no money placed there is no top prize to reveal', app.c(public.host_prize(h, 'judgment', 'reveal')), 'no_money');

    -- a fresh day
    perform public.host_stage(h, 'reset');
    b := public.board('testpass');
    res := app.t(res, 'resetting the stage clears the board, the practice bet and every prize',
      (b->>'scene') || '/' || (b->'practice')::text || '/' || (select string_agg(x->>'status', ',') from jsonb_array_elements(b->'awards'->'prizes') x) || '/' ||
      (select count(*)::text from app.settings where key in ('stage', 'practice', 'prizes')), 'welcome/null/hidden,hidden,hidden/0');

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the host and board test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $$;

-- select * from app.run_tests(); runs everything: the rules (004), students by link (007), then this file
create or replace function app.run_tests() returns table (test text, ok boolean, detail text)
language sql security definer set search_path = '' as $$
  select * from app.run_tests_core() union all select * from app.run_tests_link_only() union all select * from app.run_tests_host_board()
$$;

-- ------------------------------------------------------------------ who may call what
revoke execute on function app.setting_json(text), app.set_json(text, jsonb), app.stage_set(jsonb), app.card(int), app.lineup(),
  app.practice_json(), app.winners_json(jsonb), app.prizes_json(boolean), app.run_tests_host_board(), app.run_tests()
  from public, anon, authenticated;
revoke execute on function app.board(text), app.host_state(text), app.host_guide(text), app.host_stage(text, text, int),
  app.host_pitch(text, int, text, numeric), app.host_practice(text, text, int, bigint, text, text),
  app.host_prize(text, text, text, jsonb, text), app.host_judge(text, text, text), app.host_round(text, int, text, numeric)
  from public, authenticated;
revoke execute on function public.board(text), public.host_state(text), public.host_guide(text), public.host_stage(text, text, int),
  public.host_pitch(text, int, text, numeric), public.host_practice(text, text, int, bigint, text, text),
  public.host_prize(text, text, text, jsonb, text), public.host_judge(text, text, text)
  from public, authenticated;
grant execute on function app.board(text), app.host_state(text), app.host_guide(text), app.host_stage(text, text, int),
  app.host_pitch(text, int, text, numeric), app.host_practice(text, text, int, bigint, text, text),
  app.host_prize(text, text, text, jsonb, text), app.host_judge(text, text, text), app.host_round(text, int, text, numeric)
  to anon, service_role;
grant execute on function public.board(text), public.host_state(text), public.host_guide(text), public.host_stage(text, text, int),
  public.host_pitch(text, int, text, numeric), public.host_practice(text, text, int, bigint, text, text),
  public.host_prize(text, text, text, jsonb, text), public.host_judge(text, text, text)
  to anon, service_role;
