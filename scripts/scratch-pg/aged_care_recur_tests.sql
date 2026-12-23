-- stand-ins and tests for scripts/sql/aged-care-recur.sql (run-aged-care-recur.sh). Only the columns it reads. Fake names only.
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;   -- as Supabase does
create schema auth; grant usage on schema auth to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create table public.staff_credentials (id serial primary key, staff_name text, auth_uid uuid);
revoke all on public.staff_credentials from anon, authenticated;
insert into public.staff_credentials (staff_name, auth_uid) values ('Test A', '00000000-0000-0000-0000-00000000000a'), ('Test B', '00000000-0000-0000-0000-00000000000b'), ('Twin', gen_random_uuid()), ('Twin', gen_random_uuid());
create function public.current_staff_name() returns text language sql stable security definer as $$ select staff_name from public.staff_credentials where auth_uid = auth.uid() $$;
create function public.nex_open() returns boolean language sql stable as $$ select auth.uid() is not null and coalesce(current_setting('t.open', true), '') <> 'off' $$;
create function public.nex_view_only() returns boolean language sql stable as $$ select coalesce(current_setting('t.vo', true), '') = 'on' $$;
create function public.nex_guard_row() returns trigger language plpgsql as $$ begin if tg_op = 'INSERT' then new.created_by := coalesce(public.current_staff_name(), new.created_by); end if; return new; end $$;
create table public.nex_facilities (id uuid primary key, name text, active boolean default true);
create table public.nex_batches (id uuid primary key default gen_random_uuid(), starts_on date not null, name text, note text);
create table public.nex_batch_facilities (id uuid primary key default gen_random_uuid(), batch_id uuid not null references public.nex_batches, facility_id uuid references public.nex_facilities, is_others boolean not null default false,
  quota_am int not null default 0, quota_pm int not null default 0, quota_night int not null default 0, starts_on date, start_time time, orientation_on date, orientation_time time, orientation_note text, shift_note text,
  docs_sent_on date, info_sent_on date, logbook text, note text, created_by text, unique (batch_id, facility_id));
create table public.nex_placements (id uuid primary key default gen_random_uuid(), batch_facility_id uuid references public.nex_batch_facilities);
create trigger nex_guard before insert or update on public.nex_batch_facilities for each row execute function public.nex_guard_row();
alter table public.nex_batch_facilities enable row level security;
create policy a on public.nex_batch_facilities for all to authenticated using ((select public.nex_open())) with check ((select public.nex_open()));

create function public.day(n int) returns date language sql stable as $$ select (now() at time zone 'Australia/Sydney')::date + n $$;
create function public.ok(name text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', name, got, want; end if; raise notice 'ok %', name; end $$;
create function public.who(u text) returns void language sql as $$ select set_config('request.jwt.claim.sub', case when u = '' then '' else '00000000-0000-0000-0000-00000000000' || u end, false) $$;
create function public.due() returns text language plpgsql as $$ begin return (select coalesce(string_agg(right(id::text, 2), ',' order by start, id), '') from public.nex_recur_due); end $$;
create function public.try(card text, d date) returns text language plpgsql as $$ begin return 'made ' || (public.nex_aged_care_rollover(('c0000000-0000-0000-0000-0000000000' || card)::uuid, d) is not null)::text; exception when others then return sqlerrm; end $$;

insert into public.nex_facilities select ('f0000000-0000-0000-0000-00000000000' || n)::uuid, 'Test Lodge ' || n from generate_series(1, 5) n;
insert into public.nex_batches (id, starts_on) select ('b0000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, public.day(-n) from generate_series(0, 30) n;
-- a card from before the change
insert into public.nex_batch_facilities (id, batch_id, facility_id, created_by) values ('c0000000-0000-0000-0000-0000000000d1', 'b0000000-0000-0000-0000-000000000020', 'f0000000-0000-0000-0000-000000000003', 'Test A'),
  ('c0000000-0000-0000-0000-0000000000d2', 'b0000000-0000-0000-0000-000000000020', 'f0000000-0000-0000-0000-000000000004', 'Twin');
\i :rule
\i :rule
select public.ok('old cards are No and nothing was changed', (select string_agg(recur_aged_care::text || coalesce(created_by_uid::text, '-'), ',') from public.nex_batch_facilities), 'false-,false-');

set role authenticated;
select public.who('a');
insert into public.nex_batch_facilities (id, batch_id, facility_id, recur_aged_care, created_by_uid, quota_am, quota_pm, shift_note, orientation_time, orientation_note, start_time, docs_sent_on, info_sent_on, logbook, note)
  values ('c0000000-0000-0000-0000-0000000000f1', 'b0000000-0000-0000-0000-000000000014', 'f0000000-0000-0000-0000-000000000001', true, '00000000-0000-0000-0000-00000000000b', 3, 2, 'AM 7-3', '09:30', 'Bring ID', '09:30', public.day(-15), public.day(-15), 'sent', 'Old note');
insert into public.nex_batch_facilities (id, batch_id, facility_id, recur_aged_care, start_time) values ('c0000000-0000-0000-0000-0000000000f2', 'b0000000-0000-0000-0000-000000000013', 'f0000000-0000-0000-0000-000000000002', true, '07:00');
insert into public.nex_batch_facilities (id, batch_id, is_others, recur_aged_care) values ('c0000000-0000-0000-0000-0000000000f9', 'b0000000-0000-0000-0000-000000000020', true, true);
insert into public.nex_placements (batch_facility_id) values ('c0000000-0000-0000-0000-0000000000f1');
select public.ok('a forged creator is ignored on add', (select created_by_uid::text from public.nex_batch_facilities where id::text like '%f1'), '00000000-0000-0000-0000-00000000000a');
update public.nex_batch_facilities set created_by_uid = '00000000-0000-0000-0000-00000000000b' where id::text like '%f1';
select public.ok('and on save', (select created_by_uid::text from public.nex_batch_facilities where id::text like '%f1'), '00000000-0000-0000-0000-00000000000a');
select public.ok('due on day 14, not day 13, never Others', public.due(), 'f1');
update public.nex_batch_facilities set starts_on = public.day(-14) where id::text like '%f2';
select public.ok('moving the start moves it', public.due(), 'f1,f2');
update public.nex_batch_facilities set starts_on = public.day(-13) where id::text like '%f1';
select public.ok('and moves it away', public.due(), 'f2');
update public.nex_batch_facilities set starts_on = null where id::text like '%f1';
select public.who('b');
select public.ok('someone else sees nothing', public.due(), '');
select public.ok('and cannot start it', public.try('f1', public.day(5)), 'This intake has already been started or is no longer due. Refresh.');
update public.nex_batch_facilities set recur_aged_care = true where id::text ~ 'd[12]$';
select public.ok('someone else set Yes on old cards: still not theirs', public.due(), '');
select public.ok('a name with two logins is nobody', (select created_by_uid::text from public.nex_batch_facilities where id::text like '%d2'), null);
select public.who('a');
select public.ok('the old card asks the person who added it', public.due(), 'd1,f1,f2');
update public.nex_batch_facilities set recur_snooze_until = public.day(7) where id::text like '%d1';
select public.ok('a snoozed card is still in the view (the app leaves it out)', public.due(), 'd1,f1,f2');
update public.nex_batch_facilities set recur_aged_care = false where id::text like '%d1';
select public.ok('No stops it', public.due(), 'f1,f2');
reset role; update public.nex_facilities set active = false where id::text like '%1'; set role authenticated;
select public.ok('an inactive aged care stops it', public.due(), 'f2');
reset role; update public.nex_facilities set active = true where id::text like '%1'; set role authenticated;

select public.ok('refuses yesterday', public.try('f1', public.day(-1)), 'The new start date has passed. Choose today or later.');
select public.ok('refuses no date', public.try('f1', null), 'Choose the new start date.');
select public.ok('refuses over a year ahead', public.try('f1', (public.day(1) + interval '1 year')::date), 'The new start date is more than a year away. Check the year.');
set t.vo = 'on'; select public.ok('view-only is refused', public.try('f1', public.day(5)), 'You cannot change placements right now.'); reset t.vo;
set t.open = 'off'; select public.ok('closed: no rows', public.due(), ''); select public.ok('closed: refused', public.try('f1', public.day(5)), 'You cannot change placements right now.'); reset t.open;
select public.who(''); select public.ok('signed out is refused', public.try('f1', public.day(5)), 'You cannot change placements right now.'); select public.who('a');

-- a card first made for day 5 and since moved back keeps its batch
insert into public.nex_batches (id, starts_on) values ('b0000000-0000-0000-0000-0000000000ff', public.day(5));
insert into public.nex_batch_facilities (batch_id, facility_id, starts_on) values ('b0000000-0000-0000-0000-0000000000ff', 'f0000000-0000-0000-0000-000000000001', public.day(-20));
select public.ok('a moved card holds that date', public.try('f1', public.day(5)), 'This aged care already has a card first made for that date. Choose another day.');
create temp table before as select * from public.nex_batch_facilities where id::text like '%f1';
select public.ok('Yes makes the intake', public.try('f1', public.day(6)), 'made true');
select public.ok('a second press is refused', public.try('f1', public.day(8)), 'This intake has already been started or is no longer due. Refresh.');
select public.ok('copied and reset', (select concat_ws('|', b.starts_on = public.day(6), c.starts_on is null, c.orientation_on = public.day(6), c.orientation_time, c.start_time, c.quota_am, c.quota_pm, c.quota_night, c.shift_note, c.orientation_note, c.recur_aged_care, c.docs_sent_on is null and c.info_sent_on is null and c.logbook is null and c.note is null and c.recur_snooze_until is null, c.created_by, right(c.created_by_uid::text, 1), (select count(*) from public.nex_placements p where p.batch_facility_id = c.id))
  from public.nex_batch_facilities c join public.nex_batches b on b.id = c.batch_id where c.facility_id::text like '%1' and b.starts_on = public.day(6)), 't|t|t|09:30:00|09:30:00|3|2|0|AM 7-3|Bring ID|t|t|Test A|a|0');
select public.ok('the old card is unchanged', (select (b = c)::text from before b join public.nex_batch_facilities c on c.id = b.id), 'true');
select public.ok('the older card no longer asks', public.due(), 'f2');
select public.ok('one batch per day', (select max(n)::text from (select count(*) n from public.nex_batches group by starts_on) x), '1');
reset role;
select public.ok('grants', concat_ws(' ', has_table_privilege('anon', 'public.nex_recur_due', 'select'), has_table_privilege('authenticated', 'public.nex_recur_due', 'select'), has_table_privilege('authenticated', 'public.nex_recur_due', 'update'),
  has_function_privilege('anon', 'public.nex_aged_care_rollover(uuid,date)', 'execute'), has_function_privilege('authenticated', 'public.nex_aged_care_rollover(uuid,date)', 'execute'), has_function_privilege('authenticated', 'public.nex_card_creator_uid()', 'execute')), 'f t f f t f');
