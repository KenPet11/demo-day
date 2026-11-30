-- Demo Day: keep every function that runs with the owner's rights OUT of the schema the API exposes.
-- The rules move to schema "app" unchanged. What the API exposes in "public" is a thin wrapper that runs with the
-- CALLER's rights and can do one thing: call its function in "app". The app has no sign-in, so the signed-in role
-- gets nothing at all.
grant usage on schema app to anon, service_role;

alter function public.enter(text) set schema app;
alter function public.guide(text) set schema app;
alter function public.roster(text) set schema app;
alter function public.claim(text, uuid) set schema app;
alter function public."join"(text, text) set schema app;
alter function public.me(text) set schema app;
alter function public.invest(text, int, bigint, text, boolean, text) set schema app;
alter function public.note(text, int, text) set schema app;
alter function public.host_ok(text) set schema app;
alter function public.host_round(text, int, text, numeric) set schema app;
alter function public.host_pitching(text, int[]) set schema app;
alter function public.host_present(text, text, boolean) set schema app;
alter function public.host_totals(text) set schema app;
alter function public.host_ledger(text) set schema app;
alter function public.host_seed(text, jsonb) set schema app;
alter function public.host_photo(text, text, text, text) set schema app;
alter function public.host_people(text) set schema app;
alter function public.host_wipe(text, text) set schema app;
create function public.enter(p_key text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select app.enter(p_key) $$;
create function public.guide(p_key text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select app.guide(p_key) $$;
create function public.roster(p_key text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select app.roster(p_key) $$;
create function public.claim(p_key text, p_person uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$ select app.claim(p_key, p_person) $$;
create function public."join"(p_key text, p_name text) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app."join"(p_key, p_name) $$;
create function public.me(p_token text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select app.me(p_token) $$;
create function public.invest(p_token text, p_venture int, p_amount bigint, p_reason text default '', p_followup boolean default false, p_contact text default null) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.invest(p_token, p_venture, p_amount, p_reason, p_followup, p_contact) $$;
create function public.note(p_token text, p_venture int, p_body text) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.note(p_token, p_venture, p_body) $$;
create function public.host_ok(p_host text) returns boolean
language sql stable security invoker set search_path = '' as $$ select app.host_ok(p_host) $$;
create function public.host_round(p_host text, p_round int, p_action text, p_minutes numeric default 22) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_round(p_host, p_round, p_action, p_minutes) $$;
create function public.host_pitching(p_host text, p_ns int[]) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_pitching(p_host, p_ns) $$;
create function public.host_present(p_host text, p_name text, p_present boolean) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_present(p_host, p_name, p_present) $$;
create function public.host_totals(p_host text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select app.host_totals(p_host) $$;
create function public.host_ledger(p_host text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select app.host_ledger(p_host) $$;
create function public.host_seed(p_host text, p jsonb) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_seed(p_host, p) $$;
create function public.host_photo(p_host text, p_code text, p_path text, p_url text) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_photo(p_host, p_code, p_path, p_url) $$;
create function public.host_people(p_host text) returns jsonb
language sql stable security invoker set search_path = '' as $$ select app.host_people(p_host) $$;
create function public.host_wipe(p_host text, p_what text) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_wipe(p_host, p_what) $$;

revoke execute on all functions in schema app from public, anon, authenticated;
revoke execute on all functions in schema public from public, authenticated;
grant execute on function app.enter(text) to anon, service_role;
grant execute on function public.enter(text) to anon, service_role;
grant execute on function app.guide(text) to anon, service_role;
grant execute on function public.guide(text) to anon, service_role;
grant execute on function app.roster(text) to anon, service_role;
grant execute on function public.roster(text) to anon, service_role;
grant execute on function app.claim(text, uuid) to anon, service_role;
grant execute on function public.claim(text, uuid) to anon, service_role;
grant execute on function app."join"(text, text) to anon, service_role;
grant execute on function public."join"(text, text) to anon, service_role;
grant execute on function app.me(text) to anon, service_role;
grant execute on function public.me(text) to anon, service_role;
grant execute on function app.invest(text, int, bigint, text, boolean, text) to anon, service_role;
grant execute on function public.invest(text, int, bigint, text, boolean, text) to anon, service_role;
grant execute on function app.note(text, int, text) to anon, service_role;
grant execute on function public.note(text, int, text) to anon, service_role;
grant execute on function app.host_ok(text) to anon, service_role;
grant execute on function public.host_ok(text) to anon, service_role;
grant execute on function app.host_round(text, int, text, numeric) to anon, service_role;
grant execute on function public.host_round(text, int, text, numeric) to anon, service_role;
grant execute on function app.host_pitching(text, int[]) to anon, service_role;
grant execute on function public.host_pitching(text, int[]) to anon, service_role;
grant execute on function app.host_present(text, text, boolean) to anon, service_role;
grant execute on function public.host_present(text, text, boolean) to anon, service_role;
grant execute on function app.host_totals(text) to anon, service_role;
grant execute on function public.host_totals(text) to anon, service_role;
grant execute on function app.host_ledger(text) to anon, service_role;
grant execute on function public.host_ledger(text) to anon, service_role;
grant execute on function app.host_seed(text, jsonb) to anon, service_role;
grant execute on function public.host_seed(text, jsonb) to anon, service_role;
grant execute on function app.host_photo(text, text, text, text) to anon, service_role;
grant execute on function public.host_photo(text, text, text, text) to anon, service_role;
grant execute on function app.host_people(text) to anon, service_role;
grant execute on function public.host_people(text) to anon, service_role;
grant execute on function app.host_wipe(text, text) to anon, service_role;
grant execute on function public.host_wipe(text, text) to anon, service_role;

-- Say out loud what row-level security already does: no API role reads or writes a table directly.
do $$ declare t text; begin
  foreach t in array array['settings','ventures','people','blocked','rounds','investments','investment_log','notes'] loop
    execute format('create policy "no direct access" on app.%I for all to anon, authenticated using (false) with check (false)', t);
  end loop;
end $$;

-- indexes the advisor asked for; the plain name index is replaced by the unique one
create index blocked_venture on app.blocked (venture_n);
create index notes_venture on app.notes (venture_n);
create index people_venture on app.people (venture_n);
create index investments_round on app.investments (round);
drop index if exists app.people_name_key;
