-- extra stand-ins for yatra-admin-parity.sql (run-admin-parity.sh). The three functions below are the LIVE text of 19 Dec 2026 where
-- yatra-admin-parity.sql replaces words (the lines it looks for are copied exactly); the rest is trimmed to what the checks need.
drop function public.nex_team_ok(text[]) cascade;
create function public.nex_team_ok(p_teams text[]) returns boolean language sql stable security definer set search_path = public as $$
  select public.nex_admin_ok() or (not public.nex_view_only() and coalesce((select lower(team) in (select lower(t) from unnest(p_teams) t) from public.staff_credentials where auth_uid = auth.uid()), false)) $$;
create function public.is_current_user_yatra_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_hub_admin or is_yatra_admin from public.staff_settings where name = public.current_staff_name()), false) $$;
alter table public.staff_credentials add column if not exists is_shift_admin boolean not null default false;
create function public.has_app_access(p_app text) returns boolean language sql stable security definer set search_path = public as $$ select false $$;

CREATE OR REPLACE FUNCTION public.nex_verify_payment(p_payment uuid, p_result text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare who text := public.current_staff_name(); p public.nex_payments%rowtype; nt text := nullif(btrim(coalesce(p_note, '')), '');
BEGIN
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if coalesce(who, '') = '' then raise exception 'Not signed in'; end if;
  if not public.nex_open() then raise exception 'Not allowed'; end if;
  if not public.nex_team_ok(array['Accounts']) then raise exception 'Only the Accounts team can verify payments'; end if;
  if p_result not in ('confirmed', 'rejected') then raise exception 'Unknown result'; end if;
  select * into p from public.nex_payments where id = p_payment for update;
  if not found then raise exception 'Payment not found'; end if;
  if p.verify_status <> 'pending_verification' then raise exception 'This payment is not waiting for verification'; end if;
  if p_result = 'rejected' and nt is null then raise exception 'Say why the money was not found'; end if;
  perform set_config('nex.pay_verify', 'on', true);
  update public.nex_payments set verify_status = p_result, verified_by = who, verified_at = now(), verify_note = nt where id = p_payment;
  return jsonb_build_object('ok', true, 'status', p_result);
end $function$;

CREATE OR REPLACE FUNCTION public.nex_verify_cash_handover(p_payment uuid, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare who text := public.current_staff_name(); p public.nex_payments%rowtype;
BEGIN
  if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
  if coalesce(who, '') = '' then raise exception 'Not signed in'; end if;
  if not public.nex_open() then raise exception 'Not allowed'; end if;
  if not public.nex_admin_ok() then raise exception 'Only admins can verify a cash handover'; end if;
  select * into p from public.nex_payments where id = p_payment for update;
  if not found then raise exception 'Payment not found'; end if;
  if p.handover_status is distinct from 'awaiting' then raise exception 'This cash payment is not waiting for a handover check'; end if;
  if p.student_id is null then raise exception 'Link this payment to a student first, so it is recorded on their profile'; end if;
  perform set_config('nex.pay_verify', 'on', true);
  update public.nex_payments set handover_status = 'verified', handover_by = who, handover_at = now(), handover_note = nullif(btrim(coalesce(p_note, '')), '') where id = p_payment;
  return jsonb_build_object('ok', true);
end $function$;

CREATE OR REPLACE FUNCTION public.team_lead_ok(p_team text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.nex_admin_ok()
      or exists (select 1 from public.staff_credentials c
                  where c.auth_uid = auth.uid()
                    and lower(btrim(c.team)) = lower(btrim(p_team))
                    and (coalesce(c.is_shift_admin, false) or coalesce(public.has_app_access('shiftops'), false)))
$function$;

create table public.placement_weekly (team text not null, week_start date not null, notes text, primary key (team, week_start));
alter table public.placement_weekly enable row level security;
create policy placement_weekly_read on public.placement_weekly for select to authenticated using (true);
create policy placement_weekly_lead_write on public.placement_weekly for all to authenticated using ((select public.team_lead_ok(placement_weekly.team))) with check ((select public.team_lead_ok(placement_weekly.team)));
grant select, insert, update, delete on public.placement_weekly to authenticated;

create table public.nex_logbook_handouts (id uuid primary key default gen_random_uuid(), created_by text, created_at timestamptz default now());
alter table public.nex_logbook_handouts enable row level security;
create policy nex_logbook_handouts_sel on public.nex_logbook_handouts for select to authenticated using (true);
create policy nex_logbook_handouts_del on public.nex_logbook_handouts for delete using ((select public.nex_open()) and ((select public.is_current_user_hub_admin()) or ((created_by = public.current_staff_name()) and (created_at > (now() - interval '15 minutes')))));
create table public.nex_placement_email_log (id uuid primary key default gen_random_uuid());
alter table public.nex_placement_email_log enable row level security;
create policy nex_placement_email_log_sel on public.nex_placement_email_log for select to authenticated using (true);
create policy nex_placement_email_log_del on public.nex_placement_email_log for delete using ((select public.nex_open()) and (select public.is_current_user_hub_admin()));
grant select, delete on public.nex_logbook_handouts, public.nex_placement_email_log to authenticated;

-- the live payment status trigger (19 Dec 2026), so the Cash-change rule is tested on the real text
CREATE OR REPLACE FUNCTION public.nex_pay_status()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare m text := lower(btrim(coalesce(new.method, ''))); via boolean := coalesce(current_setting('nex.pay_verify', true), '') = 'on';
begin
  if coalesce(auth.role(), '') in ('', 'service_role') then return new; end if;   -- imports and the SQL editor are trusted
  if tg_op = 'INSERT' then
    new.verify_status := case when m like '%bank%' then 'pending_verification'
                              when m = 'cash' or public.nex_team_ok(array['Processing','Accounts']) then 'confirmed'
                              else 'pending_verification' end;
    new.verified_by := null; new.verified_at := null; new.verify_note := null;
    new.handover_status := case when m = 'cash' then 'awaiting' else null end;
    new.handover_by := null; new.handover_at := null; new.handover_note := null;
    return new;
  end if;
  if not via then
    new.verify_status := old.verify_status; new.verified_by := old.verified_by; new.verified_at := old.verified_at; new.verify_note := old.verify_note;
    new.handover_status := old.handover_status; new.handover_by := old.handover_by; new.handover_at := old.handover_at; new.handover_note := old.handover_note;
    if (new.amount is distinct from old.amount or new.method is distinct from old.method) and m like '%bank%' and old.verify_status <> 'pending_verification' then
      new.verify_status := 'pending_verification'; new.verified_by := null; new.verified_at := null; new.verify_note := null;
    end if;
  end if;
  return new;
end $function$;
drop trigger if exists nex_pay_status on public.nex_payments;
create trigger nex_pay_status before insert or update on public.nex_payments for each row execute function public.nex_pay_status();
