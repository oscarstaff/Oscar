-- APPLIED 24 Dec 2026 with Sanny's go-ahead. Safe to run again.
-- WHAT IT DOES: the wording of the emails Yatra sends, for hub admins to edit in Yatra > Admin > Emails. One row per email they changed; no row = the original wording.
-- Reading: anyone who may use Yatra (the senders read it with the staff member's own sign-in). Writing: hub admins only. Every change is kept in nex_audit.
-- ROLLBACK: drop table public.nex_email_templates; drop function public.nex_email_templates_stamp();   (every email goes back to its original wording)
begin;
create table if not exists public.nex_email_templates (
  id text primary key check (id in ('class_confirm','placement_docs','followup_1','followup_2','followup_3','followup_later','followup_pay_1','followup_pay_2','followup_pay_later','welcome')),
  subject text not null check (char_length(btrim(subject)) between 3 and 150 and subject !~ '[\r\n]'),
  body text not null check (char_length(btrim(body)) between 20 and 8000),
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.nex_email_templates enable row level security;
revoke all on public.nex_email_templates from public, anon, authenticated;
grant select, insert, update, delete on public.nex_email_templates to authenticated;
grant select on public.nex_email_templates to service_role;

create or replace function public.nex_email_templates_stamp() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $function$
begin
  if tg_op = 'UPDATE' then new.id := old.id; end if;
  new.updated_at := now(); new.updated_by := public.current_staff_name();
  return new;
end $function$;
revoke all on function public.nex_email_templates_stamp() from public, anon, authenticated;

drop trigger if exists a_view_only on public.nex_email_templates;
create trigger a_view_only before insert or update or delete on public.nex_email_templates for each row execute function public.nex_view_only_guard();
drop trigger if exists b_stamp on public.nex_email_templates;
create trigger b_stamp before insert or update on public.nex_email_templates for each row execute function public.nex_email_templates_stamp();
drop trigger if exists t_audit on public.nex_email_templates;
create trigger t_audit after insert or update or delete on public.nex_email_templates for each row execute function public.nex_audit_row();

drop policy if exists nex_email_templates_sel on public.nex_email_templates;
create policy nex_email_templates_sel on public.nex_email_templates for select to authenticated using ((select public.nex_open()));
drop policy if exists nex_email_templates_ins on public.nex_email_templates;
create policy nex_email_templates_ins on public.nex_email_templates for insert to authenticated with check ((select public.nex_open()) and (select public.is_current_user_hub_admin()));
drop policy if exists nex_email_templates_upd on public.nex_email_templates;
create policy nex_email_templates_upd on public.nex_email_templates for update to authenticated using ((select public.nex_open()) and (select public.is_current_user_hub_admin())) with check ((select public.nex_open()) and (select public.is_current_user_hub_admin()));
drop policy if exists nex_email_templates_del on public.nex_email_templates;
create policy nex_email_templates_del on public.nex_email_templates for delete to authenticated using ((select public.nex_open()) and (select public.is_current_user_hub_admin()));
drop policy if exists yatra_lock_hours on public.nex_email_templates;
create policy yatra_lock_hours on public.nex_email_templates as restrictive for all to authenticated using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()));
commit;
