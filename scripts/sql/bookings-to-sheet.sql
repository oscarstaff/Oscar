-- APPLIED on live 24 Dec 2026, with Sanny's go-ahead (five versions: the third says whether the confirmation email was sent, so the name can go green; the fourth leaves out a booking that was moved to a new day; the fifth also reads nex_class_confirmed). Safe to run again. Changes no booking, student or payment.
-- WHAT IT DOES: lets the First Aid Google Sheet read the class bookings (scripts/bookings-to-sheet.gs). One way only: nothing in the sheet can change Yatra.
-- The sheet sends a long random key that it made itself. Only the key's hash (its fingerprint) is stored here, in its own table, so this key cannot send forms and the form key cannot read bookings.
-- To let a sheet in:   insert into public.nex_sheet_keys(name, key_hash) values ('First Aid sheet', '<the code from bookingsSetup>');
-- To shut a sheet out: delete from public.nex_sheet_keys where name = 'First Aid sheet';
-- ROLLBACK: drop function public.nex_bookings_for_sheet(text, integer); drop table public.nex_sheet_keys; drop table public.nex_class_confirmed;
begin;
create table if not exists public.nex_sheet_keys (
  name text primary key, key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'), created_at timestamptz not null default now(), last_used_at timestamptz
);
alter table public.nex_sheet_keys enable row level security;   -- and no policy: nobody reads or writes it through the app
revoke all on public.nex_sheet_keys from public, anon, authenticated;

-- Students who said yes but whose confirmation email was not sent from Yatra (the green names of the team's own sheet, 24 Dec 2026). Kept apart from nex_class_confirm_mail on purpose:
-- a row there means an email really went, and it turns the Email confirmation button off.
create table if not exists public.nex_class_confirmed (
  booking_id uuid primary key references public.nex_class_bookings(id) on delete cascade, created_by text not null, created_at timestamptz not null default now()
);
alter table public.nex_class_confirmed enable row level security;   -- and no policy: only the sheet's function reads it
revoke all on public.nex_class_confirmed from public, anon, authenticated;

create or replace function public.nex_bookings_for_sheet(p_key text, p_days integer default 30)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare k text; back int := least(greatest(coalesce(p_days, 30), 0), 120); today date := (now() at time zone 'Australia/Sydney')::date; r jsonb; d jsonb;
begin
  select name into k from public.nex_sheet_keys where p_key is not null and length(p_key) >= 40 and key_hash = encode(sha256(convert_to(p_key, 'utf8')), 'hex');
  if k is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.nex_sheet_keys set last_used_at = now() where name = k and (last_used_at is null or last_used_at < now() - interval '1 hour');
  select coalesce(jsonb_agg(jsonb_build_array(
      q.class_date, q.kind, q.trainer, q.nm, q.seat_no, q.agent, q.phone, q.created_by, q.att, q.pay, q.email, q.quiz, q.pp, q.ep, q.sec, q.note, q.session_id, q.conf
    ) order by q.class_date, q.kind, lower(q.nm), q.id), '[]'::jsonb) into r
  from (
    select b.id, b.session_id, exists (select 1 from public.nex_class_confirm_mail m where m.booking_id = b.id and m.status = 'sent') or exists (select 1 from public.nex_class_confirmed f where f.booking_id = b.id) conf,   -- staff send it only after the student says yes
      coalesce(btrim(b.note), '') note, c.class_date::text class_date, case when c.kind = 'renewal' then 'Renewal and signature' else 'Full class' end kind, coalesce(c.trainer, '') trainer,
      coalesce(nullif(btrim(concat_ws(' ', nullif(btrim(s.first_name), ''), nullif(btrim(s.last_name), ''))), ''), b.name, '') nm,   -- the student's record wins over what was typed on the booking, as on the First Aid page
      coalesce(b.seat_no::text, '') seat_no, coalesce(a.name, '') agent, coalesce(nullif(btrim(s.phone), ''), b.phone, '') phone,
      coalesce(case when b.use_email2 then nullif(btrim(s.email2), '') end, nullif(btrim(s.email), ''), b.email, '') email, coalesce(b.created_by, '') created_by,
      case coalesce(b.status, 'booked') when 'attended' then concat_ws(' - ', 'Yes', nullif(b.attendance_by, '')) when 'no_show' then 'No show' when 'cancelled' then 'Cancelled' when 'rescheduled' then 'Rescheduled' when 'booked' then '' else b.status end att,
      case when coalesce(p.ok, 0) > 0 or coalesce(p.pend, 0) > 0 then concat_ws(', ', case when p.ok > 0 then 'Paid $' || replace(to_char(p.ok, 'FM999999990.00'), '.00', '') end, case when p.pend > 0 then '$' || replace(to_char(p.pend, 'FM999999990.00'), '.00', '') || ' pending' end) else '' end pay,
      case when b.quiz_done then 'Done' when b.quiz_sent then 'Sent' else '' end quiz, initcap(coalesce(b.placement_plan, '')) pp, initcap(coalesce(b.education_plan, '')) ep,
      case when b.sections is null then case when c.kind = 'renewal' then '' else 'Whole day' end else (select string_agg(case x when 'info' then 'Info' when 'first_aid' then 'First Aid' when 'cpr' then 'CPR' when 'manual' then 'Manual Handling' else x end, ', ' order by o) from unnest(b.sections) with ordinality u(x, o)) end sec
    from public.nex_class_bookings b
    join public.nex_class_sessions c on c.id = b.session_id
    left join public.nex_students s on s.id = b.student_id and s.deleted_at is null
    left join public.nex_agents a on a.id = coalesce(b.agent_id, s.agent_id)
    left join lateral (select sum(y.amount) filter (where coalesce(y.verify_status, 'confirmed') = 'confirmed') ok, sum(y.amount) filter (where y.verify_status = 'pending_verification') pend
                       from public.nex_payments y where y.student_id = b.student_id and y.voided_at is null) p on true
    where c.class_date >= today - back
      and not (coalesce(b.status, '') = 'rescheduled' and exists (select 1 from public.nex_class_bookings n where n.rescheduled_from = b.id))   -- moved to a new day: only the new day shows. No new day yet: it stays, so somebody rebooks them
  ) q;
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'date', c.class_date, 'renewal', c.kind = 'renewal', 'trainer', coalesce(c.trainer, ''), 'seats', c.seats, 'plan', c.schedule) order by c.class_date, c.kind, c.created_at), '[]'::jsonb) into d
  from public.nex_class_sessions c where c.class_date >= today - back;
  return jsonb_build_object('today', today, 'days', d, 'rows', r);
end $function$;
revoke all on function public.nex_bookings_for_sheet(text, integer) from public, authenticated;
grant execute on function public.nex_bookings_for_sheet(text, integer) to anon;
commit;
notify pgrst, 'reload schema';
