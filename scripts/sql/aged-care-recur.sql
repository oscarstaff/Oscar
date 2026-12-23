-- NOT APPLIED. Needs Sanny's go-ahead. Additive only. Safe to run twice. One transaction. Changes no rows when it is run.
-- WHAT IT DOES: "Recur aged care" on an aged care card, and Pip's question to the person who added the card, 14 days after its start.
--   nex_batch_facilities: recur_aged_care (Yes / No), created_by_uid (who added the card; the database sets it, never the browser), recur_snooze_until ("Not yet").
--   nex_recur_due: the signed-in person's own cards that are due. This view is the one place that says what "due" means. A snoozed card is still in it: the app leaves it out.
--   nex_aged_care_rollover(card, start): makes the next intake from a due card. The old card is not changed.
-- An older card gets its created_by_uid the next time it is saved, from its created_by name, and only if exactly one staff login has that name.
-- ORDER: run this first or after the app, either works. Until it is run the app shows no toggle and no question.
begin;

do $$
begin
  if to_regprocedure('public.nex_open()') is null or to_regprocedure('public.nex_view_only()') is null then
    raise exception 'nex_open() or nex_view_only() is missing. Nothing was changed.';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'nex_batch_facilities' and column_name = 'created_by')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'staff_credentials' and column_name = 'auth_uid') then
    raise exception 'nex_batch_facilities.created_by or staff_credentials.auth_uid is missing. Nothing was changed.';
  end if;
end $$;

alter table public.nex_batch_facilities
  add column if not exists recur_aged_care boolean not null default false,
  add column if not exists created_by_uid uuid,
  add column if not exists recur_snooze_until date;

-- who added the card. Whatever the browser sends is replaced. Named to fire after nex_guard (triggers run in name order); it reads nothing that nex_guard sets.
create or replace function public.nex_card_creator_uid()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $f$
begin
  if tg_op = 'INSERT' then
    new.created_by_uid := auth.uid();
  else
    new.created_by_uid := coalesce(old.created_by_uid,
      (select (array_agg(s.auth_uid))[1] from public.staff_credentials s where s.staff_name = old.created_by having count(*) = 1));
  end if;
  return new;
end $f$;
revoke all on function public.nex_card_creator_uid() from public, anon, authenticated, service_role;
drop trigger if exists nex_h_creator on public.nex_batch_facilities;
create trigger nex_h_creator before insert or update on public.nex_batch_facilities for each row execute function public.nex_card_creator_uid();

-- security_invoker: the row rules and the opening-hours lock of the tables under it apply to the person reading it
create or replace view public.nex_recur_due with (security_invoker = true) as
select c.id, c.facility_id, f.name as facility, s.start, c.recur_snooze_until
  from public.nex_batch_facilities c
  join public.nex_batches b on b.id = c.batch_id
  join public.nex_facilities f on f.id = c.facility_id
  cross join lateral (select coalesce(c.starts_on, b.starts_on) as start) s
 where c.recur_aged_care and c.is_others is not true and f.active
   and c.created_by_uid = (select auth.uid())
   and s.start <= (now() at time zone 'Australia/Sydney')::date - 14
   and not exists (
     select 1 from public.nex_batch_facilities o join public.nex_batches ob on ob.id = o.batch_id
      where o.facility_id = c.facility_id and o.is_others is not true and (coalesce(o.starts_on, ob.starts_on), o.id) > (s.start, c.id));
revoke all on public.nex_recur_due from public, anon, authenticated, service_role;
grant select on public.nex_recur_due to authenticated;

create or replace function public.nex_aged_care_rollover(p_card uuid, p_start date)
returns uuid
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $f$
declare
  today date := (now() at time zone 'Australia/Sydney')::date;
  c public.nex_batch_facilities%rowtype;
  t public.nex_batch_facilities.orientation_time%type;
  batch uuid; made uuid;
begin
  if auth.uid() is null or coalesce(public.nex_view_only(), false) or not coalesce(public.nex_open(), false) then
    raise exception 'You cannot change placements right now.' using errcode = '42501';
  end if;
  if p_start is null then raise exception 'Choose the new start date.' using errcode = 'P0001'; end if;
  if p_start < today then raise exception 'The new start date has passed. Choose today or later.' using errcode = 'P0001'; end if;
  if p_start > today + interval '1 year' then raise exception 'The new start date is more than a year away. Check the year.' using errcode = 'P0001'; end if;

  -- one at a time per aged care: a double click or a second tab waits here, then finds that the card is no longer due
  perform 1 from public.nex_facilities where id = (select facility_id from public.nex_batch_facilities where id = p_card) for update;
  if not exists (select 1 from public.nex_recur_due d where d.id = p_card) then
    raise exception 'This intake has already been started or is no longer due. Refresh.' using errcode = 'P0001';
  end if;
  select * into c from public.nex_batch_facilities where id = p_card;
  t := coalesce(c.orientation_time, c.start_time);   -- an older card may only have a start time: the form shows that one too

  select id into batch from public.nex_batches where starts_on = p_start limit 1;
  if batch is null then
    insert into public.nex_batches (starts_on) values (p_start) on conflict do nothing returning id into batch;
    if batch is null then select id into batch from public.nex_batches where starts_on = p_start limit 1; end if;   -- someone made it a moment ago
  end if;

  begin
    insert into public.nex_batch_facilities (batch_id, facility_id, quota_am, quota_pm, quota_night, shift_note, orientation_on, orientation_time, orientation_note, start_time, recur_aged_care)
    values (batch, c.facility_id, c.quota_am, c.quota_pm, c.quota_night, c.shift_note, p_start, t, c.orientation_note, t, true)
    returning id into made;
  exception when unique_violation then
    raise exception 'This aged care already has a card first made for that date. Choose another day.' using errcode = 'P0001';
  end;
  return made;
end $f$;
revoke all on function public.nex_aged_care_rollover(uuid, date) from public, anon, authenticated, service_role;
grant execute on function public.nex_aged_care_rollover(uuid, date) to authenticated;

notify pgrst, 'reload schema';
commit;

-- VERIFY (read only):
--   select column_name, data_type, column_default, is_nullable from information_schema.columns where table_name = 'nex_batch_facilities' and column_name in ('recur_aged_care', 'created_by_uid', 'recur_snooze_until');   -- 3 rows
--   select tgname from pg_trigger where tgrelid = 'public.nex_batch_facilities'::regclass and not tgisinternal order by 1;   -- nex_h_creator comes after nex_guard
--   select reloptions from pg_class where oid = 'public.nex_recur_due'::regclass;   -- security_invoker=true
--   select has_table_privilege('anon', 'public.nex_recur_due', 'select') as anon_no, has_function_privilege('anon', 'public.nex_aged_care_rollover(uuid,date)', 'execute') as anon_no2, has_function_privilege('authenticated', 'public.nex_aged_care_rollover(uuid,date)', 'execute') as staff_yes;
-- ROLLBACK (the toggle and Pip's question go away; the intakes already made stay, but which cards were set to Yes is lost):
--   begin; drop function if exists public.nex_aged_care_rollover(uuid, date); drop view if exists public.nex_recur_due;
--   drop trigger if exists nex_h_creator on public.nex_batch_facilities; drop function if exists public.nex_card_creator_uid();
--   alter table public.nex_batch_facilities drop column if exists recur_snooze_until, drop column if exists created_by_uid, drop column if exists recur_aged_care;
--   notify pgrst, 'reload schema'; commit;
