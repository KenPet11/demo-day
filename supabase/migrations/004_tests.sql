-- Demo Day: the rule tests. select * from app.run_tests();
-- Everything the tests do happens inside one block that is always rolled back, so they are safe to run
-- on the live database, even on the day: real ventures, people and bets come back exactly as they were.
create or replace function app.t(res jsonb, p_name text, p_got text, p_want text) returns jsonb
language sql immutable set search_path = '' as $$
  select res || jsonb_build_array(jsonb_build_object('test', p_name, 'ok', p_got is not distinct from p_want,
                                                      'detail', case when p_got is distinct from p_want
                                                                     then 'got ' || coalesce(p_got, 'null') || ', wanted ' || coalesce(p_want, 'null') else '' end))
$$;
create or replace function app.c(r jsonb) returns text
language sql immutable set search_path = '' as $$ select case when (r->>'ok')::boolean then 'ok' else r->>'code' end $$;
create or replace function app.money_left(r jsonb, p_round int) returns text
language sql immutable set search_path = '' as $$
  select x->>'left' from jsonb_array_elements(r->'rounds') x where (x->>'round')::int = p_round $$;
create or replace function app.money_held(r jsonb, p_round int) returns text
language sql immutable set search_path = '' as $$
  select x->>'money' from jsonb_array_elements(r->'rounds') x where (x->>'round')::int = p_round $$;

create or replace function app.run_tests() returns table (test text, ok boolean, detail text)
language plpgsql security definer set search_path = '' as $$
declare res jsonb := '[]'::jsonb; r jsonb; t1 text; t2 text; ida uuid; idj uuid; h text := 'test-host-key';
        why text := 'clear cost story';
begin
  begin
    -- a clean floor (rolled back at the end, with everything else)
    delete from app.investments; delete from app.notes; delete from app.blocked; delete from app.people; delete from app.ventures;
    update app.rounds set opens_at = null, closes_at = null;
    delete from app.settings;
    insert into app.settings (key, value) values ('host_hash', extensions.crypt(h, extensions.gen_salt('bf', 4))),
      ('password_hash', extensions.crypt('testpass', extensions.gen_salt('bf', 4))), ('door_code', 'testdoor');
    insert into app.ventures (n, code, round, name, builder, is_spare) values
      (1, 'v0001', 1, 'One', 'Stu A', false), (2, 'v0002', 2, 'Two', 'Stu B', false), (3, 'v0003', 1, 'Three', 'C', false),
      (4, 'v0004', 2, 'Four', 'D', false), (5, 'v0005', 1, 'Five', 'E', false), (6, 'v0006', 2, 'Six', 'F', false),
      (7, 'v0007', 1, 'Seven', 'G', false), (8, 'v0008', 2, 'Eight', 'H', false), (9, 'vspare', 1, null, null, true);
    insert into app.people (token, role, name, email, venture_n, walk_round) values
      ('tok-sa', 'student', 'Stu A', 'a@example.edu', 1, 2), ('tok-sb', 'student', 'Stu B', 'b@example.edu', 2, 1),
      ('tok-sc', 'student', 'Stu C', 'c@example.edu', null, null), ('tok-g', 'guest', 'Guest One', null, null, null),
      ('tok-j1', 'judge', 'Judge One', null, null, null), ('tok-j2', 'judge', 'Judge Two', null, null, null),
      ('tok-j3', 'judge', 'Judge Three', null, null, null), ('tok-j4', 'judge', 'Judge Four', null, null, null);
    insert into app.blocked (person_id, venture_n)
      select p.id, x.n from app.people p join (values ('tok-sa', 1), ('tok-sa', 2), ('tok-sb', 2), ('tok-sb', 1)) x (tok, n) on x.tok = p.token;
    select id into ida from app.people where token = 'tok-sa';
    select id into idj from app.people where token = 'tok-j1';

    -- getting in
    res := app.t(res, 'guide refuses a wrong key', app.c(public.guide('nope')), 'no_entry');
    res := app.t(res, 'guide refuses an empty key', app.c(public.guide('')), 'no_entry');
    res := app.t(res, 'guide opens with the password, in any case', app.c(public.guide('  TestPass ')), 'ok');
    res := app.t(res, 'guide opens with the door code, in capitals', app.c(public.guide('TESTDOOR')), 'ok');
    res := app.t(res, 'guide opens with a table card code', app.c(public.guide('v0003')), 'ok');
    res := app.t(res, 'guide opens with a personal link', app.c(public.guide('tok-sa')), 'ok');
    res := app.t(res, 'guide hides a spare card with no venture', jsonb_array_length(public.guide('testpass')->'ventures')::text, '8');
    res := app.t(res, 'guide carries no email and no personal link', (public.guide('testpass')::text ~ '(example\.edu|tok-)')::text, 'false');
    res := app.t(res, 'enter says who a personal link is', public.enter('TOK-SA')->'person'->>'name', 'Stu A');
    res := app.t(res, 'enter says which venture a card code is', public.enter('v0003')->>'venture', '3');
    res := app.t(res, 'account refuses an unknown link', app.c(public.me('nobody')), 'who');
    res := app.t(res, 'a bet with an unknown link is refused', app.c(public.invest('nobody', 4, 1000, why)), 'who');

    -- what each person holds
    res := app.t(res, 'student holds $1,000,000 in the round they walk', app.money_held(public.me('tok-sa'), 2), '1000000');
    res := app.t(res, 'student holds nothing in the round they demo', app.money_held(public.me('tok-sa'), 1), '0');
    res := app.t(res, 'guest holds $500,000 in round one', app.money_held(public.me('tok-g'), 1), '500000');
    res := app.t(res, 'guest holds $500,000 in round two', app.money_held(public.me('tok-g'), 2), '500000');
    res := app.t(res, 'student who does not demo holds $500,000 a round', app.money_held(public.me('tok-sc'), 1) || '+' || app.money_held(public.me('tok-sc'), 2), '500000+500000');
    res := app.t(res, 'four judges hold $5,000,000 each for the pitches', app.money_held(public.me('tok-j1'), 3), '5000000');
    res := app.t(res, 'judge holds nothing at the fair', app.money_held(public.me('tok-j1'), 1) || '+' || app.money_held(public.me('tok-j1'), 2), '0+0');

    -- the clock
    res := app.t(res, 'no bet before the round starts', app.c(public.invest('tok-sa', 4, 100000, why)), 'not_open');
    res := app.t(res, 'the clock refuses a wrong host key', app.c(public.host_round('wrong', 2, 'start', 22)), 'host');
    perform public.host_round(h, 2, 'start', 22);
    res := app.t(res, 'a started round closes 22 minutes later', (select (extract(epoch from closes_at - opens_at) / 60)::int::text from app.rounds where round = 2), '22');

    -- a student in the round they walk
    res := app.t(res, 'own venture refused', app.c(public.invest('tok-sa', 1, 1000, why)), 'own');
    res := app.t(res, 'partner''s venture refused', app.c(public.invest('tok-sa', 2, 1000, why)), 'own');
    res := app.t(res, 'a venture demoing in the round you demo refused', app.c(public.invest('tok-sa', 3, 1000, why)), 'no_money');
    res := app.t(res, 'a spare card with no venture refused', app.c(public.invest('tok-sb', 9, 1000, why)), 'no_venture');
    res := app.t(res, 'a venture that does not exist refused', app.c(public.invest('tok-sa', 99, 1000, why)), 'no_venture');
    res := app.t(res, 'reason of two words refused', app.c(public.invest('tok-sa', 4, 1000, 'nice demo')), 'reason');
    res := app.t(res, 'reason of punctuation refused', app.c(public.invest('tok-sa', 4, 1000, '... !!! ???')), 'reason');
    res := app.t(res, 'empty reason refused', app.c(public.invest('tok-sa', 4, 1000, '   ')), 'reason');
    res := app.t(res, 'negative amount refused', app.c(public.invest('tok-sa', 4, -5, why)), 'amount');
    res := app.t(res, 'a dollar more than half the round refused', app.c(public.invest('tok-sa', 4, 500001, why)), 'cap_half');
    res := app.t(res, 'exactly half the round allowed', app.c(public.invest('tok-sa', 4, 500000, 'they proved the cost')), 'ok');
    res := app.t(res, 'second bet a dollar above a quarter refused', app.c(public.invest('tok-sa', 6, 250001, why)), 'cap_quarter');
    res := app.t(res, 'second bet at a quarter allowed', app.c(public.invest('tok-sa', 6, 250000, why)), 'ok');
    res := app.t(res, 'a bet over what is left refused', app.c(public.invest('tok-sa', 8, 250001, why)), 'over');
    res := app.t(res, 'third bet spends the last quarter', app.c(public.invest('tok-sa', 8, 250000, why)), 'ok');
    res := app.t(res, 'three bets leave nothing', app.money_left(public.me('tok-sa'), 2), '0');
    res := app.t(res, 'a new amount replaces the bet, it does not add', app.money_left(public.invest('tok-sa', 8, 100000, why), 2), '150000');
    perform public.invest('tok-sa', 6, 100000, why);
    res := app.t(res, 'raising a small bet above a quarter while the big one stands refused', app.c(public.invest('tok-sa', 8, 250001, why)), 'cap_quarter');
    res := app.t(res, 'zero takes a bet back', app.money_left(public.invest('tok-sa', 8, 0), 2), '400000');
    res := app.t(res, 'taking a bet back removes it', (select count(*)::text from app.investments where person_id = ida), '2');
    res := app.t(res, 'lowering the big bet lets another one rise', app.c(public.invest('tok-sa', 4, 250000, why)) || '/' || app.c(public.invest('tok-sa', 6, 500000, why)), 'ok/ok');
    res := app.t(res, 'every change is kept in the log', (select count(*)::text from app.investment_log where person_id = ida), '8');

    -- a guest, round by round
    res := app.t(res, 'guest: round one not open yet', app.c(public.invest('tok-g', 3, 1000, why)), 'not_open');
    perform public.host_round(h, 1, 'start', 22);
    res := app.t(res, 'guest: a dollar more than $250,000 on one venture refused', app.c(public.invest('tok-g', 3, 250001, why)), 'cap_half');
    res := app.t(res, 'guest: $250,000 on one venture allowed', app.c(public.invest('tok-g', 3, 250000, why)), 'ok');
    res := app.t(res, 'guest: second bet a dollar above $125,000 refused', app.c(public.invest('tok-g', 5, 125001, why)), 'cap_quarter');
    res := app.t(res, 'guest: two more bets of $125,000 allowed', app.c(public.invest('tok-g', 5, 125000, why)) || '/' || app.c(public.invest('tok-g', 7, 125000, why)), 'ok/ok');
    res := app.t(res, 'guest: round one is spent', app.c(public.invest('tok-g', 1, 1, why)), 'over');
    res := app.t(res, 'guest: round two money is separate', app.money_left(public.invest('tok-g', 4, 250000, why), 2), '250000');
    res := app.t(res, 'follow-up with no way to reach a guest refused', app.c(public.invest('tok-g', 6, 1000, why, true, null)), 'contact');
    res := app.t(res, 'follow-up with a phone number allowed', app.c(public.invest('tok-g', 6, 1000, why, true, '617 555 0100')), 'ok');
    res := app.t(res, 'a student''s follow-up uses the email on file', app.c(public.invest('tok-sb', 3, 1000, why, true, null)), 'ok');

    -- each person sees only their own account
    res := app.t(res, 'my account lists only my bets', jsonb_array_length(public.me('tok-g')->'investments')::text, '5');
    res := app.t(res, 'my account never carries another person''s reason', (public.me('tok-sb')::text like '%they proved the cost%')::text, 'false');
    res := app.t(res, 'the count refuses a wrong host key', app.c(public.host_totals('wrong')), 'host');
    res := app.t(res, 'the ledger refuses a wrong host key', app.c(public.host_ledger('wrong')), 'host');
    res := app.t(res, 'the list of links refuses a wrong host key', app.c(public.host_people('wrong')), 'host');
    res := app.t(res, 'the count adds up for the host',
      (select sum((x->>'total')::bigint)::text from jsonb_array_elements(public.host_totals(h)->'ventures') x),
      (select sum(amount)::text from app.investments));

    -- the countdown ends
    perform public.host_round(h, 2, 'stop');
    res := app.t(res, 'after the countdown a new bet is refused', app.c(public.invest('tok-sa', 8, 1000, why)), 'locked');
    res := app.t(res, 'after the countdown a bet cannot be changed', app.c(public.invest('tok-sa', 4, 1, why)), 'locked');
    res := app.t(res, 'after the countdown a bet cannot be taken back', app.c(public.invest('tok-sa', 4, 0)), 'locked');
    update app.rounds set closes_at = now() - interval '1 second' where round = 1;
    res := app.t(res, 'the round locks at zero with no tap from the host', app.c(public.invest('tok-sb', 5, 1000, why)), 'locked');
    perform public.host_round(h, 1, 'extend', 5);
    res := app.t(res, 'an extended round takes bets again', app.c(public.invest('tok-sb', 5, 1000, why)), 'ok');

    -- judges and the pitches
    res := app.t(res, 'judge: a venture that is not pitching refused', app.c(public.invest('tok-j1', 3, 1000, why)), 'not_pitching');
    perform public.host_pitching(h, array[3, 4]);
    res := app.t(res, 'judge: no bet before the pitches open', app.c(public.invest('tok-j1', 3, 1000, why)), 'not_open');
    perform public.host_round(h, 3, 'start', null);
    res := app.t(res, 'judge: the whole share on one venture allowed', app.c(public.invest('tok-j1', 3, 5000000, why)), 'ok');
    res := app.t(res, 'judge: a dollar more than the share refused', app.c(public.invest('tok-j1', 4, 1, why)), 'over');
    res := app.t(res, 'judge: a venture outside the pitches refused', app.c(public.invest('tok-j2', 5, 1000, why)), 'not_pitching');
    res := app.t(res, 'a judge''s bet does not close a student''s round', app.c(public.invest('tok-sb', 7, 1000, why)), 'ok');
    perform public.host_present(h, 'Judge Four', false);
    res := app.t(res, 'three judges hold $6,666,666 each', app.money_held(public.me('tok-j2'), 3), '6666666');
    res := app.t(res, 'a judge who is not there holds nothing', app.c(public.invest('tok-j4', 3, 1000, why)), 'no_money');
    res := app.t(res, 'judge note saved', app.c(public.note('tok-j1', 3, 'Sharp on what a run costs.')), 'ok');
    res := app.t(res, 'a guest cannot leave a judge note', app.c(public.note('tok-g', 3, 'hello there')), 'judges_only');
    res := app.t(res, 'the count splits the room''s money from the judges''',
      (select (x->>'room') || '+' || (x->>'judges') from jsonb_array_elements(public.host_totals(h)->'ventures') x where (x->>'n')::int = 3), '251000+5000000');

    -- the door and the name list
    res := app.t(res, 'door: a wrong code is refused', app.c(public."join"('wrongdoor', 'Ada Lovelace')), 'no_entry');
    res := app.t(res, 'door: an empty name is refused', app.c(public."join"('testdoor', ' ')), 'name');
    r := public."join"('TESTDOOR', 'Ada  Lovelace'); t1 := r->>'token';
    res := app.t(res, 'door: a name makes a guest with $500,000 a round', app.money_held(public.me(t1), 1), '500000');
    t2 := public."join"('v0003', 'ada lovelace')->>'token';
    res := app.t(res, 'door: the same name on another browser is the same account', (t1 = t2)::text, 'true');
    res := app.t(res, 'door: a judge''s name is refused', app.c(public."join"('testdoor', 'judge one')), 'judge_link');
    res := app.t(res, 'name list: a student gets their own link back', public.claim('testdoor', ida)->>'token', 'tok-sa');
    res := app.t(res, 'name list: a judge cannot be picked', app.c(public.claim('testdoor', idj)), 'who');
    res := app.t(res, 'name list: holds students only', jsonb_array_length(public.roster('testpass')->'people')::text, '3');

    -- refreshing from the spine
    res := app.t(res, 'a refresh refuses a wrong host key', app.c(public.host_seed('wrong', '{}'::jsonb)), 'host');
    perform public.host_seed(h, '{"ventures":[{"n":40,"code":"v0004","round":2,"name":"Four","builder":"D"}]}'::jsonb);
    res := app.t(res, 'a refresh moves a table number and keeps its bets', (select count(*)::text from app.investments where venture_n = 40), '2');
    perform public.host_seed(h, '{"password":"NewPass","people":[{"token":"tok-new","role":"student","name":"Stu New","venture_code":"v0005","walk_round":2,"blocked_codes":["v0005","v0006"]}]}'::jsonb);
    res := app.t(res, 'a refresh adds a person with their blocked ventures', (select count(*)::text from app.blocked b join app.people p on p.id = b.person_id where p.token = 'tok-new'), '2');
    res := app.t(res, 'a refresh changes the password', app.c(public.guide('newpass')) || '/' || app.c(public.guide('testpass')), 'ok/no_entry');
    res := app.t(res, 'clearing simulated people leaves real bets', (public.host_wipe(h, 'sim')->>'removed'), '0');

    raise exception 'DEMO_DAY_TESTS_ROLL_BACK';
  exception when others then
    if sqlerrm <> 'DEMO_DAY_TESTS_ROLL_BACK' then
      res := res || jsonb_build_array(jsonb_build_object('test', 'the test run crashed', 'ok', false, 'detail', sqlerrm));
    end if;
  end;
  return query select x->>'test', (x->>'ok')::boolean, x->>'detail' from jsonb_array_elements(res) x;
end $$;
revoke execute on all functions in schema app from public, anon, authenticated;
