-- Demo Day 012: Best customer experience gets a vote in the app (Kendyl's word, 2026-11-30: "Can we actually add
-- the best UX to the app as well? I think it's just going to be easier"). The printed cards still take a token; the
-- app never says the vote is only one or the other.
--   cx_votes       one row a person: their one vote. Never for their own or their partner's venture, never for a
--                  venture that takes feedback only. Open from the moment the first round starts until round two
--                  locks; changeable and take-back-able until then.
--   cx_vote        the only way in: (personal token, venture number or null to take it back). Returns the account.
--   the count      private, like the money: host_totals carries each venture's votes; the board and the guide never
--                  do. A person's own account says only where their own vote is.
--   the prize      revealing Best customer experience with no winner entered by hand takes the winner from the
--                  count (a tie is two winners). A winner the host enters by hand always wins over the count.
-- Also here: the board's pitch card carries the one sentence written for guests about the venture (canvas.lead).
create table if not exists app.cx_votes (
  person_id uuid primary key references app.people (id) on delete cascade,
  venture_n int not null references app.ventures (n) on update cascade on delete cascade,
  updated_at timestamptz not null default now()
);
create index if not exists cx_votes_venture on app.cx_votes (venture_n);
alter table app.cx_votes enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'app' and tablename = 'cx_votes') then
    create policy "no direct access" on app.cx_votes for all using (false) with check (false);
  end if;
end $$;
revoke all on app.cx_votes from public, anon, authenticated;

-- not_open | open | closed
create or replace function app.cx_state() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when (select closes_at is not null and closes_at <= now() from app.rounds where round = 2) then 'closed'
    when exists (select 1 from app.rounds where round in (1, 2) and opens_at is not null and opens_at <= now()) then 'open'
    else 'not_open' end
$$;

-- what a person is told about the vote: the window, and where their own vote is. Nobody else's, and no count.
create or replace function app.cx_json(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('state', app.cx_state(), 'vote', (select c.venture_n from app.cx_votes c where c.person_id = p_id))
$$;

create or replace function app.cx_vote(p_token text, p_venture int) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare me app.people; st text := app.cx_state();
begin
  select * into me from app.people where token = app.norm(p_token);
  if not found then return app.err('who', 'We don''t recognise this link.'); end if;
  if st = 'not_open' then return app.err('not_open', 'Voting opens when round one starts.'); end if;
  if st = 'closed' then return app.err('locked', 'Voting closed when round two locked.'); end if;
  if p_venture is null then
    delete from app.cx_votes where person_id = me.id;
    return app.account(me.id);
  end if;
  if not exists (select 1 from app.ventures v where v.n = p_venture and v.name is not null) then
    return app.err('no_venture', 'That venture isn''t on the floor.');
  end if;
  if app.feedback_only(p_venture) then return app.err('not_eligible', 'This venture takes feedback, not votes.'); end if;
  if exists (select 1 from app.blocked b where b.person_id = me.id and b.venture_n = p_venture) then
    return app.err('own', 'Not your own venture, and not your partner''s.');
  end if;
  insert into app.cx_votes (person_id, venture_n) values (me.id, p_venture)
    on conflict (person_id) do update set venture_n = excluded.venture_n, updated_at = now();
  return app.account(me.id);
end $$;
create or replace function public.cx_vote(p_token text, p_venture int) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.cx_vote(p_token, p_venture) $$;

-- a person's account also says where their one vote is. The function is patched where it stands (as 011 did the seed).
do $$ declare d text; a text := '''rounds'', rs, ''investments'', inv, ''blocked'', bl,'; b text := '''rounds'', rs, ''investments'', inv, ''blocked'', bl, ''cx'', app.cx_json(p_id),';
begin
  select pg_get_functiondef('app.account(uuid)'::regprocedure) into d;
  if position(b in d) = 0 then
    if position(a in d) = 0 then raise exception 'account is not as expected'; end if;
    execute replace(d, a, b);
  end if;
  -- wiping every bet for a fresh start also clears every vote
  select pg_get_functiondef('app.host_wipe(text, text)'::regprocedure) into d;
  a := 'else delete from app.investments; delete from app.notes;'; b := 'else delete from app.investments; delete from app.notes; delete from app.cx_votes where true;';
  if position(b in d) = 0 then
    if position(a in d) = 0 then raise exception 'host_wipe is not as expected'; end if;
    execute replace(d, a, b);
  end if;
end $$;

-- the leaders of the vote, most first; a tie at the top is every venture on that count (up to four)
create or replace function app.cx_leaders() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('n', t.n, 'votes', t.votes) order by t.n), '[]'::jsonb)
  from (select c.venture_n as n, count(*)::int as votes from app.cx_votes c group by c.venture_n) t
  where t.votes = (select max(q.k) from (select count(*) as k from app.cx_votes group by venture_n) q)
$$;

-- the count (as 009), with each venture's votes for Best customer experience
create or replace function app.host_totals(p_host text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true, 'now', now(), 'rounds', app.rounds_json(),
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'name', v.name, 'builder', v.builder, 'round', v.round,
          'pitching', v.pitching, 'feedback_only', v.feedback_only, 'room', t.room, 'judges', t.judges, 'total', t.room + t.judges, 'backers', t.backers,
          'votes', (select count(*)::int from app.cx_votes c where c.venture_n = v.n))
          order by t.room + t.judges desc, v.n), '[]'::jsonb)
      from app.ventures v
      cross join lateral (select coalesce(sum(i.amount) filter (where i.round in (1, 2)), 0)::bigint as room,
                                 coalesce(sum(i.amount) filter (where i.round = 3), 0)::bigint as judges,
                                 count(*)::int as backers
                          from app.investments i where i.venture_n = v.n) t
      where v.name is not null),
    'people', (select jsonb_build_object('students', count(*) filter (where role = 'student'),
                 'guests', count(*) filter (where role = 'guest'), 'judges', count(*) filter (where role = 'judge'),
                 'invested', (select count(distinct person_id) from app.investments),
                 'voted', (select count(*) from app.cx_votes)) from app.people));
end $$;

-- the host screen (as 010), with the vote: how many have voted, whether it is open, and who leads
create or replace function app.host_state(p_host text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true, 'now', now(), 'rounds', app.rounds_json(),
    'stage', app.setting_json('stage'),
    'practice', app.practice_json(),
    'prizes', app.prizes_json(true),
    'picks', to_jsonb(app.picks()),
    'cx', jsonb_build_object('state', app.cx_state(), 'voted', (select count(*) from app.cx_votes),
            'top', (select coalesce(jsonb_agg(jsonb_build_object('n', t.n, 'votes', t.votes) order by t.votes desc, t.n), '[]'::jsonb)
                    from (select c.venture_n as n, count(*)::int as votes from app.cx_votes c group by c.venture_n order by 2 desc, 1 limit 5) t)),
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

-- the reveal (as 008). New for Best customer experience: with no winner entered by hand, naming or revealing the
-- prize takes the winner from the app's count; a winner entered by hand ("by": "hand") always stands.
create or replace function app.host_prize(p_host text, p_prize text, p_action text, p_winners jsonb default null, p_detail text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare pz jsonb := app.setting_json('prizes'); me jsonb; w jsonb := '[]'::jsonb; e jsonb; nm text; k int;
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
      me := (me - 'by') || jsonb_build_object('winners', w, 'detail', left(btrim(coalesce(p_detail, '')), 60));
      if jsonb_array_length(w) > 0 then me := me || jsonb_build_object('by', 'hand'); end if;
    elsif p_action in ('name', 'reveal') then
      -- Best customer experience with nobody entered by hand: the app's own count, taken at this tap
      if p_prize = 'cx' and coalesce(me->>'by', '') <> 'hand' then
        w := app.cx_leaders();
        if jsonb_array_length(w) > 4 then w := (select jsonb_agg(s.x) from (select x from jsonb_array_elements(w) x limit 4) s); end if;
        if jsonb_array_length(w) > 0 then
          k := (w->0->>'votes')::int;
          me := me || jsonb_build_object('winners', (select jsonb_agg(jsonb_build_object('n', (x->>'n')::int)) from jsonb_array_elements(w) x),
                                         'detail', k::text || case when k = 1 then ' vote' else ' votes' end, 'by', 'count');
        elsif p_action = 'reveal' then
          return app.err('no_winner', 'Nobody has voted in the app. Enter the winner first.');
        end if;
      end if;
      if p_action = 'name' then
        me := me || jsonb_build_object('status', 'named');
        if p_prize = 'judgment' then me := me - 'winners'; end if;
      else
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
      end if;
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

-- the three prizes as the host sees them carry who entered the winner ("by": hand | count); the board's copy does not need it
create or replace function app.prizes_json(p_all boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('current', j.j->'current', 'prizes',
    (select jsonb_agg(
       jsonb_build_object('key', k.key, 'status', coalesce(j.j->k.key->>'status', 'hidden'))
       || case when p_all or j.j->k.key->>'status' = 'revealed'
               then jsonb_build_object('winners', app.winners_json(j.j->k.key->'winners'), 'detail', coalesce(j.j->k.key->>'detail', ''))
               else '{}'::jsonb end
       || case when p_all then jsonb_build_object('by', j.j->k.key->>'by') else '{}'::jsonb end
       order by k.ord)
     from (values ('cx', 1), ('spark', 2), ('judgment', 3)) k (key, ord)))
  from (select app.setting_json('prizes') as j) j
$$;

-- the room's board (as 011): the pitcher's card also carries the sentence written for guests about the venture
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
      'lead', (select v.canvas->'lead'->>'text' from app.ventures v where v.n = pn),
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
create or replace function app.run_tests_cx_vote() returns table (test text, ok boolean, detail text)
language plpgsql security definer set search_path = '' as $$
declare res jsonb := '[]'::jsonb; r jsonb; b jsonb; h text := 'test-host-key'; why text := 'they proved the cost';
begin
  begin
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.cx_votes where true; delete from app.people; delete from app.ventures;
    delete from app.investment_log where true;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    insert into app.ventures (n, code, round, name, builder, is_spare, canvas) values
      (1, 'v0001', 1, 'One', 'Stu A', false, '{"lead": {"text": "One sentence for guests."}}'), (2, 'v0002', 2, 'Two', 'Stu B', false, null),
      (3, 'v0003', 1, 'Three', 'C', false, null), (4, 'v0004', 2, 'Four', 'D', false, null), (5, 'v0005', 1, 'Five', 'E', false, null),
      (9, 'vspare', 1, null, null, true, null);
    insert into app.people (token, role, name, email, venture_n, walk_round) values
      ('tok-sa', 'student', 'Stu A', 'a@example.edu', 1, 2), ('tok-sb', 'student', 'Stu B', 'b@example.edu', 2, 1),
      ('tok-g1', 'guest', 'Guest One', null, null, null), ('tok-g2', 'guest', 'Guest Two', null, null, null), ('tok-g3', 'guest', 'Guest Three', null, null, null),
      ('tok-j1', 'judge', 'Judge One', null, null, null);
    insert into app.blocked (person_id, venture_n)
      select p.id, x.n from app.people p join (values ('tok-sa', 1), ('tok-sa', 2), ('tok-sb', 2), ('tok-sb', 1)) x (tok, n) on x.tok = p.token;
    perform public.host_feedback_only(h, 5, true);

    -- the window
    res := app.t(res, 'vote: before the first round starts there is no voting', app.c(public.cx_vote('tok-g1', 3)) || '/' || (public.me('tok-g1')->'cx'->>'state'), 'not_open/not_open');
    perform public.host_round(h, 1, 'start', 22);
    res := app.t(res, 'vote: it opens the moment round one starts', public.me('tok-g1')->'cx'->>'state', 'open');
    -- who and what
    res := app.t(res, 'vote: a link the app does not know is refused', app.c(public.cx_vote('nope', 3)), 'who');
    res := app.t(res, 'vote: a venture that is not on the floor is refused', app.c(public.cx_vote('tok-g1', 99)) || '/' || app.c(public.cx_vote('tok-g1', 9)), 'no_venture/no_venture');
    res := app.t(res, 'vote: never your own venture, never your partner''s', app.c(public.cx_vote('tok-sa', 1)) || '/' || app.c(public.cx_vote('tok-sa', 2)), 'own/own');
    res := app.t(res, 'vote: a venture that takes feedback only takes no votes', app.c(public.cx_vote('tok-g1', 5)), 'not_eligible');
    r := public.cx_vote('tok-g1', 3);
    res := app.t(res, 'vote: a guest votes, and their own account says where the vote is', app.c(r) || '/' || (r->'cx'->>'vote'), 'ok/3');
    res := app.t(res, 'vote: a student and a judge each have one too', app.c(public.cx_vote('tok-sa', 3)) || '/' || app.c(public.cx_vote('tok-j1', 4)), 'ok/ok');
    perform public.cx_vote('tok-g1', 4);
    res := app.t(res, 'vote: voting again moves the one vote; nobody ever has two',
      (public.me('tok-g1')->'cx'->>'vote') || '/' || (select count(*)::text from app.cx_votes c join app.people p on p.id = c.person_id where p.token = 'tok-g1'), '4/1');
    perform public.cx_vote('tok-g1', null);
    res := app.t(res, 'vote: it can be taken back', coalesce(public.me('tok-g1')->'cx'->>'vote', 'none') || '/' || (select count(*)::text from app.cx_votes), 'none/2');
    perform public.cx_vote('tok-g1', 4); perform public.cx_vote('tok-g2', 4); perform public.cx_vote('tok-g3', 3);
    -- private, like the money
    res := app.t(res, 'vote: the count is told to nobody but the host (not the board, not the guide, not another person''s account)',
      ((public.board('testpass')::text || public.guide('testpass')::text) ~ '"votes"|"voted"|"cx"|cx_votes')::text || '/' || (public.me('tok-g3')::text ~ '"votes"')::text, 'false/false');
    res := app.t(res, 'vote: the host''s count has each venture''s votes',
      (select string_agg((x->>'n') || ':' || (x->>'votes'), ',' order by (x->>'n')::int) from jsonb_array_elements(public.host_totals(h)->'ventures') x), '1:0,2:0,3:2,4:3,5:0');
    res := app.t(res, 'vote: the host screen says how many have voted and who leads',
      (public.host_state(h)->'cx'->>'voted') || '/' || (public.host_state(h)->'cx'->'top'->0->>'n') || '/' || (public.host_state(h)->'cx'->>'state'), '5/4/open');
    res := app.t(res, 'vote: the count refuses the guide password', app.c(public.host_totals('testpass')), 'host');
    -- it closes when round two locks
    perform public.host_round(h, 1, 'stop');
    res := app.t(res, 'vote: still open between the rounds', app.c(public.cx_vote('tok-g3', 4)), 'ok');
    perform public.cx_vote('tok-g3', 3);
    perform public.host_round(h, 2, 'start', 22);
    perform public.host_round(h, 2, 'stop');
    res := app.t(res, 'vote: when round two locks, voting closes', app.c(public.cx_vote('tok-g3', 4)) || '/' || (public.me('tok-g3')->'cx'->>'state') || '/' || (public.me('tok-g3')->'cx'->>'vote'), 'locked/closed/3');
    res := app.t(res, 'vote: and a vote can no longer be taken back', app.c(public.cx_vote('tok-g3', null)), 'locked');

    -- the prize takes its winner from the count
    res := app.t(res, 'vote: before the reveal the board says nothing of a winner', (public.board('tok-g1')::text ~ '"(winners|detail)"')::text, 'false');
    perform public.host_prize(h, 'cx', 'name');
    res := app.t(res, 'vote: naming the prize holds the winner back from the room, and shows the host who leads',
      (public.board('tok-g1')::text ~ '"(winners|detail)"')::text || '/' || (public.host_state(h)->'prizes'->'prizes'->0->'winners'->0->>'name') || '/' || (public.host_state(h)->'prizes'->'prizes'->0->>'by'), 'false/Four/count');
    perform public.host_prize(h, 'cx', 'reveal');
    b := public.board('tok-g1');
    res := app.t(res, 'vote: revealing it with no winner entered takes the winner from the app''s count',
      (b->'awards'->'prizes'->0->'winners'->0->>'name') || '/' || (b->'awards'->'prizes'->0->>'detail') || '/' || jsonb_array_length(b->'awards'->'prizes'->0->'winners')::text, 'Four/3 votes/1');
    -- a winner entered by hand always stands (tokens counted on the cards, say)
    perform public.host_prize(h, 'cx', 'set', '[{"n": 3}]'::jsonb, '19 tokens and votes');
    perform public.host_prize(h, 'cx', 'reveal');
    b := public.board('tok-g1');
    res := app.t(res, 'vote: a winner the host enters by hand wins over the count',
      (b->'awards'->'prizes'->0->'winners'->0->>'name') || '/' || (b->'awards'->'prizes'->0->>'detail') || '/' || (public.host_state(h)->'prizes'->'prizes'->0->>'by'), 'Three/19 tokens and votes/hand');
    perform public.host_prize(h, 'cx', 'set', '[]'::jsonb, '');
    perform public.host_prize(h, 'cx', 'reveal');
    res := app.t(res, 'vote: taking the hand entry away gives the prize back to the count', public.board('tok-g1')->'awards'->'prizes'->0->'winners'->0->>'name', 'Four');
    -- a tie
    perform public.host_round(h, 2, 'extend', 5);
    perform public.cx_vote('tok-sb', 3);
    perform public.host_round(h, 2, 'stop');
    perform public.host_prize(h, 'cx', 'reveal');
    b := public.board('tok-g1');
    res := app.t(res, 'vote: a tie in the count is two winners',
      (select string_agg(x->>'name', ' and ' order by (x->>'n')::int) from jsonb_array_elements(b->'awards'->'prizes'->0->'winners') x) || '/' || (b->'awards'->'prizes'->0->>'detail'), 'Three and Four/3 votes');
    -- nothing to count
    perform public.host_prize(h, 'cx', 'hide');
    perform public.host_wipe(h, 'bets');
    res := app.t(res, 'vote: wiping every bet for a fresh start clears every vote too', (select count(*)::text from app.cx_votes), '0');
    res := app.t(res, 'vote: with no votes and no winner entered there is nothing to reveal', app.c(public.host_prize(h, 'cx', 'reveal')), 'no_winner');
    res := app.t(res, 'vote: the other prize the host enters still needs its winner', app.c(public.host_prize(h, 'spark', 'reveal')), 'no_winner');

    -- the pitcher's card on the board
    perform public.host_pitching(h, array[1]);
    perform public.host_pitch(h, 1, 'up');
    res := app.t(res, 'the pitcher''s card carries the one sentence written for guests', public.board('testpass')->'pitch'->>'lead', 'One sentence for guests.');

    res := app.t(res, 'the API role holds the function behind the vote',
      (select string_agg(f, ',' order by f) from unnest(array['app.cx_vote(text,integer)', 'app.host_totals(text)', 'app.host_state(text)', 'app.host_prize(text,text,text,jsonb,text)', 'app.board(text)']) f
        where not has_function_privilege('anon', f, 'execute')), null);

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the vote test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $$;

create or replace function app.run_tests() returns table (test text, ok boolean, detail text)
language sql security definer set search_path = '' as $$
  select * from app.run_tests_core() union all select * from app.run_tests_link_only()
  union all select * from app.run_tests_host_board() union all select * from app.run_tests_feedback_only()
  union all select * from app.run_tests_fewer_taps() union all select * from app.run_tests_profile_extras()
  union all select * from app.run_tests_cx_vote()
$$;

-- ------------------------------------------------------------------ who may call what
revoke execute on function app.cx_state(), app.cx_json(uuid), app.cx_leaders(), app.prizes_json(boolean), app.run_tests_cx_vote(), app.run_tests() from public, anon, authenticated;
revoke execute on function app.cx_vote(text, int), app.host_totals(text), app.host_state(text), app.host_prize(text, text, text, jsonb, text), app.board(text), app.account(uuid), app.host_wipe(text, text) from public, authenticated;
revoke execute on function public.cx_vote(text, int) from public, authenticated;
grant execute on function app.cx_vote(text, int), app.host_totals(text), app.host_state(text), app.host_prize(text, text, text, jsonb, text), app.board(text), app.host_wipe(text, text) to anon, service_role;
grant execute on function public.cx_vote(text, int) to anon, service_role;
