-- NOT APPLIED until Sanny says go (live project jcfgldqrdbfkgbixszds). Safe to run twice. One transaction.
-- 19 Dec 2026, Sanny: "let Yatra admins be the same as Hub Admins except their payments are not verified straight away, and their cash does not
-- skip the handover check. and dont let them choose other admins. they can do the payment verification as well. Fix the report access."
--
-- What changes (inside Yatra only; Nexus, Oprs EMS and payroll are untouched):
--   1. Yatra admins can now do what only hub admins could: void, restore and delete a payment, approve or decline a move to another student
--      (never their own request), and move a possible duplicate. is_current_user_yatra_admin() is true for hub admins too, so hub admins keep all of it.
--   2. A transfer can be sent when another admin of either kind exists to check it (it used to need another HUB admin).
--   3. Nobody verifies a bank payment, or checks a cash handover, for a payment they added themselves (created_uid, stamped by the database).
--      So a Yatra admin's bank payment waits for someone else. Card, Agent and Other payments are confirmed at insert for Processing, Accounts and admins,
--      as before (nex_pay_status). Hub admins' payments of every kind are still verified at once (nex_pay_auto_verify, unchanged).
--   4. Weekly team reports (placement_weekly, processing_metrics): team_lead_ok() gave every Yatra admin every team. Now: hub admins, or a lead of that team.
--   5. Delete on logbook handouts and placement email log rows: hub admins -> Yatra admins (the screen already showed it to Yatra admins).
--   6. A payment changed to Cash after it was added (for example Agent -> Cash) now waits for the handover check too; before, it kept no handover status.
--   Not changed: choosing admins stays hub-only (guard_staff_admin_flags, staff_settings policies); auto-verify stays hub-only.
--
-- How: each function's live definition is copied to public.zz_admin_parity_bak, then the listed words are replaced and the function is created again.
-- Every replacement must match the expected number of times or the whole thing stops and nothing changes.
--
-- ROLLBACK, in the SQL editor (puts every function back exactly as it was, and the two delete rules back to hub admins):
--   begin;
--   do $r$ declare b record; begin for b in select def from public.zz_admin_parity_bak loop execute b.def; end loop; end $r$;
--   alter policy nex_logbook_handouts_del on public.nex_logbook_handouts using ((select public.nex_open()) and ((select public.is_current_user_hub_admin()) or ((created_by = public.current_staff_name()) and (created_at > (now() - interval '15 minutes')))));
--   alter policy nex_placement_email_log_del on public.nex_placement_email_log using ((select public.nex_open()) and (select public.is_current_user_hub_admin()));
--   commit;

begin;

create table if not exists public.zz_admin_parity_bak (fn text primary key, def text not null, saved_at timestamptz not null default now());
alter table public.zz_admin_parity_bak enable row level security;
revoke all on public.zz_admin_parity_bak from anon, authenticated;

do $do$
declare
  r record; d text; orig text; n int; v_fn text;
  -- function, old text, new text, how many times old text must appear
  reps constant text[][] := array[
    array['public.nex_approve_payment_transfer(uuid,text,boolean,boolean)', 'public.is_current_user_hub_admin()', 'public.is_current_user_yatra_admin()', '1'],
    array['public.nex_approve_payment_transfer(uuid,text,boolean,boolean)', 'Only hub admins can approve a transfer.', 'Only admins can approve a transfer.', '1'],
    array['public.nex_approve_payment_transfer(uuid,text,boolean,boolean)', 'so a different hub admin has to check it.', 'so a different admin has to check it.', '1'],
    array['public.nex_decline_payment_transfer(uuid,text)', 'public.is_current_user_hub_admin()', 'public.is_current_user_yatra_admin()', '1'],
    array['public.nex_decline_payment_transfer(uuid,text)', 'Only hub admins can decline a transfer.', 'Only admins can decline a transfer.', '1'],
    array['public.nex_decline_payment_transfer(uuid,text)', 'so a different hub admin has to check it.', 'so a different admin has to check it.', '1'],
    array['public.nex_delete_payment(uuid,text)', 'public.is_current_user_hub_admin()', 'public.is_current_user_yatra_admin()', '1'],
    array['public.nex_delete_payment(uuid,text)', 'Only hub admins can delete a payment.', 'Only admins can delete a payment.', '1'],
    array['public.nex_void_payment(uuid,text)', 'public.is_current_user_hub_admin()', 'public.is_current_user_yatra_admin()', '1'],
    array['public.nex_void_payment(uuid,text)', 'Only hub admins can void a payment.', 'Only admins can void a payment.', '1'],
    array['public.nex_move_payment(uuid,uuid,text,boolean)', 'public.is_current_user_hub_admin()', 'public.is_current_user_yatra_admin()', '1'],
    array['public.nex_move_payment(uuid,uuid,text,boolean)', 'Only a hub admin can move a possible duplicate.', 'Only an admin can move a possible duplicate.', '1'],
    array['public.nex_request_payment_transfer(uuid,uuid,text,boolean,boolean)', 'public.is_current_user_hub_admin()', 'public.is_current_user_yatra_admin()', '1'],
    array['public.nex_request_payment_transfer(uuid,uuid,text,boolean,boolean)', 'Only a hub admin can move a possible duplicate.', 'Only an admin can move a possible duplicate.', '1'],
    array['public.nex_request_payment_transfer(uuid,uuid,text,boolean,boolean)', 'where coalesce(s.is_hub_admin, false) and c.auth_uid', 'where (coalesce(s.is_hub_admin, false) or coalesce(s.is_yatra_admin, false)) and c.auth_uid', '1'],
    array['public.nex_request_payment_transfer(uuid,uuid,text,boolean,boolean)', 'There is no other hub admin to check this', 'There is no other admin to check this', '1'],
    array['public.nex_undo_payment_event(uuid,text,boolean)', 'public.is_current_user_hub_admin()', 'public.is_current_user_yatra_admin()', '1'],
    array['public.nex_undo_payment_event(uuid,text,boolean)', 'Only hub admins can restore a payment.', 'Only admins can restore a payment.', '1'],
    array['public.nex_verify_payment(uuid,text,text)', 'then raise exception ''This payment is not waiting for verification''; end if;',
          'then raise exception ''This payment is not waiting for verification''; end if;' || chr(10) ||
          '  if p.created_uid is not null and p.created_uid = auth.uid() then raise exception ''You added this payment, so someone else has to verify it.'' using errcode = ''42501''; end if;', '1'],
    array['public.nex_verify_cash_handover(uuid,text)', 'then raise exception ''This cash payment is not waiting for a handover check''; end if;',
          'then raise exception ''This cash payment is not waiting for a handover check''; end if;' || chr(10) ||
          '  if p.created_uid is not null and p.created_uid = auth.uid() then raise exception ''You added this cash, so a different admin has to check the handover.'' using errcode = ''42501''; end if;', '1'],
    array['public.nex_pay_status()', 'new.handover_status := old.handover_status; new.handover_by := old.handover_by; new.handover_at := old.handover_at; new.handover_note := old.handover_note;',
          'new.handover_status := old.handover_status; new.handover_by := old.handover_by; new.handover_at := old.handover_at; new.handover_note := old.handover_note;' || chr(10) ||
          '    if m = ''cash'' and lower(btrim(coalesce(old.method, ''''))) <> ''cash'' and old.handover_status is distinct from ''awaiting'' then new.handover_status := ''awaiting''; new.handover_by := null; new.handover_at := null; new.handover_note := null; end if;', '1'],
    array['public.team_lead_ok(text)', 'select public.nex_admin_ok()', 'select coalesce(auth.role(), '''') in ('''', ''service_role'') or coalesce(public.is_current_user_hub_admin(), false)', '1']
  ];
begin
  for v_fn in select distinct x from unnest(array(select reps[i][1] from generate_subscripts(reps, 1) i)) x loop
    orig := pg_get_functiondef(v_fn::regprocedure);
    insert into public.zz_admin_parity_bak (fn, def) values (v_fn, orig) on conflict (fn) do nothing;
    if orig is distinct from (select b.def from public.zz_admin_parity_bak b where b.fn = v_fn) then
      raise notice '% already changed, skipped', v_fn;   -- a second run
      continue;
    end if;
    d := orig;
    for r in select reps[i][2] a, reps[i][3] b, reps[i][4]::int c from generate_subscripts(reps, 1) i where reps[i][1] = v_fn loop
      n := (length(d) - length(replace(d, r.a, ''))) / length(r.a);
      if n <> r.c then raise exception '%: expected % of [%], found %. Nothing was changed.', v_fn, r.c, r.a, n; end if;
      d := replace(d, r.a, r.b);
    end loop;
    execute d;
  end loop;
end $do$;

alter policy nex_logbook_handouts_del on public.nex_logbook_handouts
  using ((select public.nex_open()) and ((select public.is_current_user_yatra_admin()) or ((created_by = public.current_staff_name()) and (created_at > (now() - interval '15 minutes')))));
alter policy nex_placement_email_log_del on public.nex_placement_email_log
  using ((select public.nex_open()) and (select public.is_current_user_yatra_admin()));

commit;

-- READ BACK (read only):
--   select fn, pg_get_functiondef(fn::regprocedure) ilike '%is_current_user_hub_admin%' as still_hub from public.zz_admin_parity_bak order by fn;
--     expected: still_hub false for all except team_lead_ok (true: hub admins keep every team's report) and nex_pay_status (never had it).
--   select policyname, qual from pg_policies where policyname in ('nex_logbook_handouts_del', 'nex_placement_email_log_del');
