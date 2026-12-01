-- host.py wipe bets was refused by the database ("DELETE requires a WHERE clause", found 2026-12-01 clearing her
-- morning test): the two deletes for 'bets' had no WHERE. Nothing else in the function changes.
create or replace function app.host_wipe(p_host text, p_what text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k int;
begin
  if not app.is_host(p_host) then return app.err('host', 'Host only.'); end if;
  if p_what not in ('sim', 'door', 'bets', 'log') then return app.err('what', 'sim, door, bets or log.'); end if;
  if p_what = 'log' then
    if exists (select 1 from app.investments) then
      return app.err('bets_stand', 'The record is kept while any bet stands. Clear the rehearsal bets first.');
    end if;
    delete from app.investment_log where true;
    get diagnostics k = row_count;
    return jsonb_build_object('ok', true, 'removed', k);
  end if;
  insert into app.investment_log (action, person_id, venture_n, round, amount, reason, followup, contact)
    select 'wiped:' || p_what, i.person_id, i.venture_n, i.round, i.amount, i.reason, i.followup, i.contact
      from app.investments i join app.people p on p.id = i.person_id
     where p_what = 'bets' or (p_what = 'sim' and p.source = 'sim') or (p_what = 'door' and p.source in ('door', 'sim'));
  if p_what = 'sim' then delete from app.people where source = 'sim';
  elsif p_what = 'door' then delete from app.people where source in ('door', 'sim');
  else delete from app.investments where true; delete from app.notes where true; delete from app.cx_votes where true;
  end if;
  get diagnostics k = row_count;
  return jsonb_build_object('ok', true, 'removed', k);
end $$;
