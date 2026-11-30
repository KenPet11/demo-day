-- Demo Day: what only the host can do. Every function checks the host key (kept hashed in app.settings).
create or replace function app.is_host(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.settings s
                 where s.key = 'host_hash' and s.value = extensions.crypt(coalesce(p, ''), s.value))
$$;

create or replace function public.host_ok(p_host text) returns boolean
language sql stable security definer set search_path = '' as $$ select app.is_host(p_host) $$;

-- start, stop, extend or reset a round. Round 3 (the pitches) can start with no end: p_minutes null.
create or replace function public.host_round(p_host text, p_round int, p_action text, p_minutes numeric default 22) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_round not in (1, 2, 3) then return app.err('round', 'No such round.'); end if;
  if p_action = 'start' then
    update app.rounds set opens_at = now(),
           closes_at = case when p_minutes is null then null else now() + make_interval(secs => (p_minutes * 60)::double precision) end
     where round = p_round;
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

-- who pitches, in order
create or replace function public.host_pitching(p_host text, p_ns int[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  update app.ventures set pitching = false, pitch_order = null where pitching;
  update app.ventures v set pitching = true, pitch_order = o.ord
    from unnest(coalesce(p_ns, '{}')) with ordinality as o (n, ord) where v.n = o.n and v.name is not null;
  return jsonb_build_object('ok', true, 'pitching',
    (select coalesce(jsonb_agg(n order by pitch_order), '[]'::jsonb) from app.ventures where pitching));
end $$;

-- a judge who does not come is taken out of the split
create or replace function public.host_present(p_host text, p_name text, p_present boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  update app.people set present = p_present where role = 'judge' and name_key = lower(btrim(p_name));
  if not found then return app.err('who', 'No judge by that name.'); end if;
  return jsonb_build_object('ok', true, 'judges',
    (select jsonb_agg(jsonb_build_object('name', name, 'present', present,
              'share', app.round_money(role, walk_round, present, 3)) order by name) from app.people where role = 'judge'));
end $$;

-- the count: hers alone until she reveals it
create or replace function public.host_totals(p_host text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true, 'now', now(), 'rounds', app.rounds_json(),
    'ventures', (select coalesce(jsonb_agg(jsonb_build_object('n', v.n, 'name', v.name, 'builder', v.builder, 'round', v.round,
          'pitching', v.pitching, 'room', t.room, 'judges', t.judges, 'total', t.room + t.judges, 'backers', t.backers)
          order by t.room + t.judges desc, v.n), '[]'::jsonb)
      from app.ventures v
      cross join lateral (select coalesce(sum(i.amount) filter (where i.round in (1, 2)), 0)::bigint as room,
                                 coalesce(sum(i.amount) filter (where i.round = 3), 0)::bigint as judges,
                                 count(*)::int as backers
                          from app.investments i where i.venture_n = v.n) t
      where v.name is not null),
    'people', (select jsonb_build_object('students', count(*) filter (where role = 'student'),
                 'guests', count(*) filter (where role = 'guest'), 'judges', count(*) filter (where role = 'judge'),
                 'invested', (select count(distinct person_id) from app.investments)) from app.people));
end $$;

-- every bet with its reason, every guest who came, every judge's note: the source of each student's report
create or replace function public.host_ledger(p_host text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true,
    'bets', (select coalesce(jsonb_agg(jsonb_build_object('venture', i.venture_n, 'venture_name', v.name, 'round', i.round,
          'amount', i.amount, 'reason', i.reason, 'followup', i.followup, 'contact', coalesce(i.contact, p.email),
          'who', p.name, 'role', p.role, 'at', i.updated_at) order by i.venture_n, i.updated_at), '[]'::jsonb)
      from app.investments i join app.people p on p.id = i.person_id join app.ventures v on v.n = i.venture_n),
    'guests', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'at', created_at) order by created_at), '[]'::jsonb)
      from app.people where role = 'guest'),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('venture', n.venture_n, 'who', p.name, 'body', n.body)), '[]'::jsonb)
      from app.notes n join app.people p on p.id = n.person_id));
end $$;

-- load or refresh ventures and people from the private spine. The printed code is a venture's identity
-- (its table number can move); the personal token is a person's.
create or replace function public.host_seed(p_host text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare x jsonb; pid uuid; vn int; nv int := 0; np int := 0;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p ? 'password' then
    insert into app.settings (key, value) values ('password_hash', extensions.crypt(lower(btrim(p->>'password')), extensions.gen_salt('bf', 6)))
      on conflict (key) do update set value = excluded.value;
  end if;
  if p ? 'door_code' then
    insert into app.settings (key, value) values ('door_code', lower(btrim(p->>'door_code')))
      on conflict (key) do update set value = excluded.value;
  end if;
  update app.ventures v set n = -1000 - v.n
    from jsonb_array_elements(coalesce(p->'ventures', '[]'::jsonb)) e
   where v.code = lower(e->>'code') and v.n <> (e->>'n')::int;
  for x in select * from jsonb_array_elements(coalesce(p->'ventures', '[]'::jsonb)) loop
    insert into app.ventures as v (n, code, round, name, builder, partner_names, objective, job, job_time, pitch_video, cx_url, cx_text, is_spare)
    values ((x->>'n')::int, lower(x->>'code'), (x->>'round')::int, x->>'name', x->>'builder', x->>'partner_names', x->>'objective',
            x->>'job', x->>'job_time', x->>'pitch_video', x->>'cx_url', x->>'cx_text', coalesce((x->>'is_spare')::boolean, false))
    on conflict (code) do update
      set n = excluded.n, round = excluded.round, name = excluded.name, builder = excluded.builder,
          partner_names = excluded.partner_names, objective = excluded.objective, job = excluded.job,
          job_time = excluded.job_time, pitch_video = excluded.pitch_video, cx_url = excluded.cx_url,
          cx_text = excluded.cx_text, is_spare = excluded.is_spare, updated_at = now()
      where (v.n, v.round, v.name, v.builder, v.partner_names, v.objective, v.job, v.job_time, v.pitch_video, v.cx_url, v.cx_text, v.is_spare)
            is distinct from
            (excluded.n, excluded.round, excluded.name, excluded.builder, excluded.partner_names, excluded.objective, excluded.job,
             excluded.job_time, excluded.pitch_video, excluded.cx_url, excluded.cx_text, excluded.is_spare);
    nv := nv + 1;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p->'people', '[]'::jsonb)) loop
    select n into vn from app.ventures where code = lower(x->>'venture_code');
    insert into app.people (token, role, name, email, venture_n, walk_round, source)
    values (lower(x->>'token'), x->>'role', x->>'name', nullif(x->>'email', ''), vn, (x->>'walk_round')::int, 'roster')
    on conflict (token) do update
      set role = excluded.role, name = excluded.name, email = excluded.email,
          venture_n = excluded.venture_n, walk_round = excluded.walk_round
    returning id into pid;
    delete from app.blocked where person_id = pid;
    insert into app.blocked (person_id, venture_n)
      select pid, v.n from app.ventures v
       where v.code in (select lower(c) from jsonb_array_elements_text(coalesce(x->'blocked_codes', '[]'::jsonb)) c);
    np := np + 1;
  end loop;
  return jsonb_build_object('ok', true, 'ventures', nv, 'people', np);
end $$;

-- a picture's place in storage and its signed address (set by the photos function after an upload)
create or replace function public.host_photo(p_host text, p_code text, p_path text, p_url text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  update app.ventures set photo_path = p_path, photo_url = p_url where code = lower(p_code);
  if not found then return app.err('no_venture', 'No venture with that code.'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- every personal link, for the host to hand one back to someone who lost theirs
create or replace function public.host_people(p_host text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  return jsonb_build_object('ok', true, 'people',
    (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'role', p.role, 'token', p.token, 'venture', p.venture_n,
        'walk_round', p.walk_round, 'present', p.present, 'source', p.source,
        'bets', (select count(*) from app.investments i where i.person_id = p.id)) order by p.role, p.name), '[]'::jsonb)
     from app.people p));
end $$;

-- clear rehearsal data. 'sim': simulated people. 'door': everyone who came in by name. 'bets': every bet and note
-- (each is copied to the log first, so nothing is lost for good).
create or replace function public.host_wipe(p_host text, p_what text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k int;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_what not in ('sim', 'door', 'bets') then return app.err('what', 'sim, door or bets.'); end if;
  insert into app.investment_log (action, person_id, venture_n, round, amount, reason, followup, contact)
    select 'wiped:' || p_what, i.person_id, i.venture_n, i.round, i.amount, i.reason, i.followup, i.contact
      from app.investments i join app.people p on p.id = i.person_id
     where p_what = 'bets' or (p_what = 'sim' and p.source = 'sim') or (p_what = 'door' and p.source in ('door', 'sim'));
  if p_what = 'sim' then delete from app.people where source = 'sim';
  elsif p_what = 'door' then delete from app.people where source in ('door', 'sim');
  else delete from app.investments; delete from app.notes;
  end if;
  get diagnostics k = row_count;
  return jsonb_build_object('ok', true, 'removed', k);
end $$;

revoke execute on all functions in schema app from public, anon, authenticated;
revoke execute on all functions in schema public from public;
grant execute on function public.host_ok(text), public.host_round(text, int, text, numeric), public.host_pitching(text, int[]),
  public.host_present(text, text, boolean), public.host_totals(text), public.host_ledger(text), public.host_seed(text, jsonb),
  public.host_photo(text, text, text, text), public.host_people(text), public.host_wipe(text, text) to anon, authenticated;
