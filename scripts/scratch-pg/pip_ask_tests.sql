-- Run by run-pip-ask.sh after pip-ask.sql, on a throwaway Postgres 16 only. t.open and t.admin stand in for nex_open() and nex_admin_ok().
create function public.want(what text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception '%: got %, wanted %', what, got, want; end if; raise notice 'ok %', what; end $$;
create function public.try_take() returns text language plpgsql as $$ begin return public.nex_pip_take(); exception when insufficient_privilege then return 'refused'; end $$;   -- 42501
grant execute on function public.want(text, text, text), public.try_take() to anon, authenticated;
create function public.as_user(n int, open boolean default true, admin boolean default false) returns void language sql as $$
  select set_config('request.jwt.claim.sub', case when n = 0 then '' else '00000000-0000-0000-0000-' || lpad(n::text, 12, '0') end, false), set_config('t.open', case when open then 'on' else 'off' end, false), set_config('t.admin', case when admin then 'on' else 'off' end, false) $$;

select public.want('starts off, 30 and 300', (select mode || per_user || per_day from public.nex_pip_config), 'off30300');
select public.as_user(1, true, true); set role authenticated;
select public.want('off: no box, even for an admin', public.nex_pip_state()::text, 'false'); select public.want('off: refused', public.try_take(), 'off');
reset role; select public.want('off: nothing counted', (select count(*) from public.nex_pip_usage)::text, '0');
update public.nex_pip_config set mode = 'admins';
set role authenticated; select public.want('admins: box for an admin', public.nex_pip_state()::text, 'true'); select public.want('admins: an admin may ask', public.try_take(), 'ok'); reset role;
select public.as_user(2); set role authenticated; select public.want('admins: no box for others', public.nex_pip_state()::text, 'false'); select public.want('admins: others are refused', public.try_take(), 'off'); reset role;
update public.nex_pip_config set mode = 'on';

-- who may ask
select public.as_user(0); set role authenticated; select public.want('no user: refused', public.try_take(), 'refused'); select public.want('no user: no box', public.nex_pip_state()::text, 'false'); reset role;
select public.as_user(2, false); set role authenticated; select public.want('locked or no second step: refused', public.try_take(), 'refused'); select public.want('locked: no box', public.nex_pip_state()::text, 'false'); reset role;
set role anon; select public.want('signed out: refused', public.try_take(), 'refused'); reset role;
select public.want('no grants on the tables', (select count(*) from unnest(array['anon', 'authenticated']) r, unnest(array['nex_pip_config', 'nex_pip_usage']) t, unnest(array['select', 'insert', 'update', 'delete']) p where has_table_privilege(r, 'public.' || t, p))::text, '0');
select public.want('row level security is on', (select count(*) from pg_class where relname in ('nex_pip_config', 'nex_pip_usage') and relrowsecurity)::text, '2');

-- 5 a minute, then a new minute
select public.as_user(3); set role authenticated;
select public.want('five in a minute', (select string_agg(public.try_take(), ',') from generate_series(1, 5)), 'ok,ok,ok,ok,ok'); select public.want('the 6th is refused', public.try_take(), 'minute'); reset role;
select public.want('a refused one is not counted', (select n || '/' || min_n from public.nex_pip_usage where user_id::text like '%3'), '5/5');
update public.nex_pip_usage set min_at = min_at - interval '61 seconds' where user_id::text like '%3';
set role authenticated; select public.want('the next minute is fine', public.try_take(), 'ok'); reset role; select public.want('and counts from 1', (select n || '/' || min_n from public.nex_pip_usage where user_id::text like '%3'), '6/1');

-- 30 a person, by the Sydney day
update public.nex_pip_usage set n = 29, min_at = null where user_id::text like '%3';
set role authenticated; select public.want('the 30th is fine', public.try_take(), 'ok'); select public.want('the 31st is refused', public.try_take(), 'user'); reset role;
select public.want('the day is the Sydney day', (select distinct day::text from public.nex_pip_usage), (now() at time zone 'Australia/Sydney')::date::text);
update public.nex_pip_usage set day = day - 1 where user_id::text like '%3'; set role authenticated; select public.want('a new day starts again', public.try_take(), 'ok'); reset role;

-- 300 in all
insert into public.nex_pip_usage (user_id, day, n) select gen_random_uuid(), (now() at time zone 'Australia/Sydney')::date, 299 - (select sum(n) from public.nex_pip_usage where day = (now() at time zone 'Australia/Sydney')::date);
select public.as_user(4); set role authenticated; select public.want('the 300th is fine', public.try_take(), 'ok'); select public.want('the 301st is refused', public.try_take(), 'all'); reset role;
truncate public.nex_pip_usage;
