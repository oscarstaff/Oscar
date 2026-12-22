-- NOT APPLIED. Needs Sanny's go-ahead. One transaction, safe to run twice. The last of three: the page (v303) first, then shared-status-1-logic.sql after closing the same evening, then this a day or two later, after closing.
-- ONE SHARED STATUS, step 2: No docs, Issues, Evershine and Others are no longer offered as a payment tag. Rows that still hold one keep it and stay readable. No student or payment row is changed.
-- VERIFY (read only): select key, label, active from public.nex_status_options where context = 'payment_queue' order by position;   -- the four are not active; Not Found, Insufficient Payment and Instalment are
-- UNDO: update public.nex_status_options o set active = b.active from public.zz_shared_status_opt_bak b where b.context = 'payment_queue' and o.context = b.context and o.key = b.key;

begin;
set local lock_timeout = '5s';
do $$ begin
  if to_regclass('public.zz_shared_status_opt_bak') is null or to_regprocedure('public.nex_pay_set_status(jsonb,text)') is null then raise exception 'Run shared-status-1-logic.sql first.'; end if;
end $$;
insert into public.zz_shared_status_opt_bak (context, key, existed, label, active)
select o.context, o.key, true, o.label, o.active from public.nex_status_options o where o.context = 'payment_queue' and o.key in ('no_docs', 'issues', 'evershine', 'others')
on conflict do nothing;
update public.nex_status_options set active = false where context = 'payment_queue' and key in ('no_docs', 'issues', 'evershine', 'others') and active;
commit;
