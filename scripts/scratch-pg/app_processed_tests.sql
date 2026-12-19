-- Scratch checks for application-processed-1-rule.sql and -2-backfill.sql (THROWAWAY Postgres only). Made-up data.
\set ON_ERROR_STOP 1
create or replace function public.nex_queue_sibling_processed() returns trigger language plpgsql as $f$
begin
  if coalesce(current_setting('nex.sibling_run', true), '') = 'on' then return new; end if;
  perform set_config('nex.sibling_run', 'on', true);
  update public.nex_payment_queue q set processing_step = 'processed', updated_by = 'Auto: application processed'
   where q.enrolment_id = new.enrolment_id and q.id <> new.id and q.processing_step in ('draft_not_made','draft_made','ready_to_process');
  perform set_config('nex.sibling_run', 'off', true);
  return new;
end $f$;
create trigger zz_queue_sibling_processed after update of processing_step on public.nex_payment_queue for each row
  when (new.processing_step = 'processed' and old.processing_step is distinct from 'processed') execute function public.nex_queue_sibling_processed();

insert into nex_students (id, first_name) values
 ('00000000-0000-0000-0000-000000000001','Test A'),('00000000-0000-0000-0000-000000000002','Test B'),('00000000-0000-0000-0000-000000000003','Test C'),
 ('00000000-0000-0000-0000-000000000004','Test D'),('00000000-0000-0000-0000-000000000005','Test E');
insert into nex_student_paid values ('00000000-0000-0000-0000-000000000001',500),('00000000-0000-0000-0000-000000000002',150),('00000000-0000-0000-0000-000000000003',800),
 ('00000000-0000-0000-0000-000000000004',600),('00000000-0000-0000-0000-000000000005',600);
insert into nex_enrolments (id, student_id, stage) values
 ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','docs_completed'),   -- A: moves
 ('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','docs_completed'),   -- B: under $200, stays
 ('10000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000003','placement'),        -- C: placement, stays
 ('10000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000004','checklist_sent'),   -- D: pending payment, stays
 ('10000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000005','incomplete_docs');  -- E: backfill target
alter table nex_payments add column if not exists voided_at timestamptz;
insert into nex_payments (id, student_id, enrolment_id, amount, verify_status) values
 ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',300,'confirmed'),
 ('20000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',200,'confirmed'),
 ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',150,'confirmed'),
 ('20000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000003',800,'confirmed'),
 ('20000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000004',600,'pending_verification'),
 ('20000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000005',600,'confirmed');
insert into nex_payment_queue (id, enrolment_id, payment_id, processing_step) values
 ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','ready_to_process'),
 ('30000000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000011','draft_not_made'),
 ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000002','draft_not_made'),
 ('30000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000003','draft_not_made'),
 ('30000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000004','draft_not_made'),
 ('30000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000005','20000000-0000-0000-0000-000000000005','processed');   -- processed before the rule existed
\i :rule
\i :rule
-- the rule
update nex_payment_queue set processing_step = 'processed' where id in ('30000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000003','30000000-0000-0000-0000-000000000004');
do $t$ declare s text; begin
  select stage into s from nex_enrolments where id='10000000-0000-0000-0000-000000000001'; if s <> 'processed' then raise exception 'A should be processed, got %', s; end if;
  if (select processing_step from nex_payment_queue where id='30000000-0000-0000-0000-000000000011') <> 'processed' then raise exception 'A sibling should cascade'; end if;
  select stage into s from nex_enrolments where id='10000000-0000-0000-0000-000000000002'; if s <> 'docs_completed' then raise exception 'B under $200 should stay, got %', s; end if;
  select stage into s from nex_enrolments where id='10000000-0000-0000-0000-000000000003'; if s <> 'placement' then raise exception 'C placement should stay, got %', s; end if;
  select stage into s from nex_enrolments where id='10000000-0000-0000-0000-000000000004'; if s <> 'checklist_sent' then raise exception 'D pending payment should stay, got %', s; end if;
  select stage into s from nex_enrolments where id='10000000-0000-0000-0000-000000000005'; if s <> 'incomplete_docs' then raise exception 'E untouched before backfill, got %', s; end if;
  raise notice 'ok rule: A processed (+ sibling), B under $200, C placement, D pending all unchanged';
end $t$;
-- taking it back leaves the application as it is
update nex_payment_queue set processing_step = 'draft_made' where id='30000000-0000-0000-0000-000000000001';
do $t$ begin if (select stage from nex_enrolments where id='10000000-0000-0000-0000-000000000001') <> 'processed' then raise exception 'undo should not move the stage back'; end if; raise notice 'ok take back keeps stage'; end $t$;
-- insert of an already processed row (imports)
update nex_enrolments set stage = 'docs_completed' where id='10000000-0000-0000-0000-000000000001';
insert into nex_payment_queue (enrolment_id, payment_id, processing_step) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','processed');
do $t$ begin if (select stage from nex_enrolments where id='10000000-0000-0000-0000-000000000001') <> 'processed' then raise exception 'insert as processed should move'; end if; raise notice 'ok insert as processed'; end $t$;
-- an 'issues' row stays at Incomplete docs; someone else's payment cannot move an application
update nex_enrolments set stage = 'incomplete_docs' where id='10000000-0000-0000-0000-000000000001';
insert into nex_payment_queue (enrolment_id, payment_id, processing_step, queue_status) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','processed','issues');
do $t$ begin if (select stage from nex_enrolments where id='10000000-0000-0000-0000-000000000001') <> 'incomplete_docs' then raise exception 'issues row must not move'; end if; raise notice 'ok issues row keeps Incomplete docs'; end $t$;
insert into nex_payment_queue (enrolment_id, payment_id, processing_step) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','processed');
do $t$ begin if (select stage from nex_enrolments where id='10000000-0000-0000-0000-000000000001') <> 'incomplete_docs' then raise exception 'another student''s payment must not move it'; end if; raise notice 'ok another student''s payment does not move it'; end $t$;
-- backfill, twice
\i :fill
\i :fill
do $t$ begin
  if (select stage from nex_enrolments where id='10000000-0000-0000-0000-000000000005') <> 'processed' then raise exception 'E should be backfilled'; end if;
  if (select old_stage from zz_app_processed_bak where enrolment_id='10000000-0000-0000-0000-000000000005') <> 'incomplete_docs' then raise exception 'backup missing'; end if;
  if (select stage from nex_enrolments where id='10000000-0000-0000-0000-000000000002') <> 'docs_completed' then raise exception 'B must stay in backfill'; end if;
  if (select count(*) from zz_app_processed_bak) <> 2 then raise exception 'backfill should touch exactly 1 here, got %', (select count(*) from zz_app_processed_bak); end if;
  raise notice 'ok backfill: E (and A, processed from its own payment) moved with backup, B left, safe twice';
end $t$;
-- rollback line from the file
update public.nex_enrolments e set stage = b.old_stage from public.zz_app_processed_bak b where e.id = b.enrolment_id and e.stage = 'processed';
do $t$ begin if (select stage from nex_enrolments where id='10000000-0000-0000-0000-000000000005') <> 'incomplete_docs' then raise exception 'rollback failed'; end if; raise notice 'ok rollback'; end $t$;
alter table nex_enrolments add column if not exists qualification_id uuid, add column if not exists updated_at timestamptz default now();
\i :review
