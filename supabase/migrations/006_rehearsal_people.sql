-- Demo Day: rehearsal students and judges. A rehearsal loads people whose token AND name start with "sim-",
-- marks them here, and host_wipe('sim') removes them with their bets. A real person can never be marked.
create or replace function app.host_mark_sim(p_host text, p_tokens text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k int;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  update app.people set source = 'sim' where token = any (p_tokens) and token like 'sim-%' and name like 'sim-%';
  get diagnostics k = row_count;
  return jsonb_build_object('ok', true, 'marked', k);
end $$;
create function public.host_mark_sim(p_host text, p_tokens text[]) returns jsonb
language sql volatile security invoker set search_path = '' as $$ select app.host_mark_sim(p_host, p_tokens) $$;
revoke execute on function app.host_mark_sim(text, text[]) from public, anon, authenticated;
revoke execute on function public.host_mark_sim(text, text[]) from public, authenticated;
grant execute on function app.host_mark_sim(text, text[]) to anon, service_role;
grant execute on function public.host_mark_sim(text, text[]) to anon, service_role;
