-- Scratch checks for status-processes-application.sql (THROWAWAY Postgres only). Made-up data. The two older functions are the live ones, 24 Dec 2026.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create schema auth; create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function public.nex_team_ok(text[]) returns boolean language sql as $$ select coalesce(current_setting('t.team', true), '') = any ($1) $$;
create table nex_enrolments (id int primary key, student_id int, stage text, deleted_at timestamptz); create table nex_payments (id int primary key, student_id int, verify_status text, voided_at timestamptz); create table nex_student_paid (student_id int, paid_total numeric);
create table nex_payment_queue (id int primary key, enrolment_id int, payment_id int, processing_step text, updated_by text);
create function nex_pay_guard() returns trigger language plpgsql as $$ begin if auth.uid() is not null and not nex_team_ok(array['Processing','Accounts']) then raise exception 'Only the Processing and Accounts teams can change payments'; end if; return new; end $$;
create trigger nex_pay_guard before update on nex_payment_queue for each row execute function nex_pay_guard();
create function nex_queue_sibling_processed() returns trigger language plpgsql security definer as $$ begin
  if coalesce(current_setting('nex.sibling_run', true), '') = 'on' then return new; end if; perform set_config('nex.sibling_run', 'on', true);
  update nex_payment_queue q set processing_step = 'processed', updated_by = 'Auto: application processed' where q.enrolment_id = new.enrolment_id and q.id <> new.id and q.processing_step in ('draft_not_made','draft_made','ready_to_process') and exists (select 1 from nex_payments p where p.id = q.payment_id and p.verify_status = 'confirmed');
  perform set_config('nex.sibling_run', 'off', true); return new; end $$;
create trigger zz_queue_sibling_processed after update of processing_step on nex_payment_queue for each row when (new.processing_step = 'processed' and old.processing_step is distinct from 'processed') execute function nex_queue_sibling_processed();
create function nex_queue_app_processed() returns trigger language plpgsql security definer as $$ begin update nex_enrolments set stage = 'processed' where id = new.enrolment_id and (stage is null or stage in ('docs_completed','evershine')); return new; end $$;
create trigger zz_queue_app_processed after insert or update of processing_step, enrolment_id on nex_payment_queue for each row when (new.processing_step = 'processed') execute function nex_queue_app_processed();
\i :rule
\i :rule
create function public.t(name text, team text, act text, want text) returns void language plpgsql as $$ declare got text; begin
  delete from nex_payment_queue; delete from nex_payments; delete from nex_enrolments;
  insert into nex_enrolments values (1, 1, 'docs_completed', null), (2, 1, 'docs_completed', null);
  insert into nex_payments values (1,1,'confirmed',null),(2,1,'confirmed',null),(3,1,'confirmed',null),(4,1,'pending_verification',null),(5,1,'rejected',null),(6,1,'confirmed',now()),(7,9,'confirmed',null),(8,1,'confirmed',null);
  insert into nex_payment_queue values (1,1,1,'draft_not_made',''),(2,1,2,'draft_made',''),(3,1,3,'ready_to_process',''),(4,1,4,'draft_not_made',''),(5,1,5,'draft_not_made',''),(6,1,6,'draft_not_made',''),(7,1,7,'draft_not_made',''),(8,2,8,'draft_not_made','');
  perform set_config('t.uid', case when team = 'sql' then '' else '00000000-0000-0000-0000-000000000001' end, true), set_config('t.team', team, true), set_config('nex.sibling_run', 'off', true);
  execute act; select string_agg(case when processing_step = 'processed' then id::text else '-' end, '' order by id) || ' ' || (select stage from nex_enrolments where id = 1) into got from nex_payment_queue;
  if got is distinct from want then raise exception 'FAIL %: got % wanted %', name, got, want; end if; raise notice 'ok %: %', name, got; end $$;
select t('Processing sets the status: confirmed payments of that enrolment only', 'Processing', 'update nex_enrolments set stage = ''processed'' where id = 1', '123----- processed');
select t('Accounts too', 'Accounts', 'update nex_enrolments set stage = ''processed'' where id = 1', '123----- processed');
select t('another team: the status saves, the step stays, no error', 'Enrolment', 'update nex_enrolments set stage = ''processed'' where id = 1', '-------- processed');
select t('SQL editor', 'sql', 'update nex_enrolments set stage = ''processed'' where id = 1', '123----- processed');
select t('another status does nothing', 'Processing', 'update nex_enrolments set stage = ''placement'' where id = 1', '-------- placement');
select t('a removed enrolment does nothing', 'Processing', 'update nex_enrolments set stage = ''processed'', deleted_at = now() where id = 1', '-------- processed');
select t('the other direction still works, with no loop', 'Processing', 'update nex_payment_queue set processing_step = ''processed'' where id = 2', '123--67- processed');
do $$ begin perform set_config('t.uid','00000000-0000-0000-0000-000000000001',true), set_config('t.team','Processing',true); update nex_payment_queue set processing_step = 'draft_made' where id = 1; update nex_enrolments set stage = 'processed' where id = 1;
  if (select processing_step from nex_payment_queue where id = 1) <> 'draft_made' then raise exception 'FAIL a step back by hand'; end if; raise notice 'ok saving Processed again does not undo a step put back by hand'; end $$;

-- the last document in (nex_enrol_docs_processed): the status goes on to Processed, a payment still waiting stays waiting
\i :docs
create trigger zz_enrol_docs_processed after update of stage on nex_enrolments for each row when (new.stage = 'docs_completed' and old.stage is distinct from new.stage) execute function nex_enrol_docs_processed();
insert into nex_student_paid values (1, 500);
do $$ declare got text; begin perform set_config('t.uid','00000000-0000-0000-0000-000000000001',true), set_config('t.team','Processing',true);
  update nex_enrolments set stage = 'incomplete_docs' where id = 1; alter table nex_payment_queue disable trigger user; update nex_payment_queue set processing_step = case id when 1 then 'processed' when 3 then 'ready_to_process' else 'draft_not_made' end; alter table nex_payment_queue enable trigger user;
  update nex_enrolments set stage = 'docs_completed' where id = 1; select stage || ' ' || (select processing_step from nex_payment_queue where id = 3) into got from nex_enrolments where id = 1;
  if got <> 'processed ready_to_process' then raise exception 'FAIL documents in again: %', got; end if; raise notice 'ok the documents are in: Processed, and a waiting instalment stays in Ready to process';
  update nex_enrolments set stage = 'hold' where id = 1; update nex_enrolments set stage = 'processed' where id = 1; if (select processing_step from nex_payment_queue where id = 3) <> 'processed' then raise exception 'FAIL by hand'; end if; raise notice 'ok picked by hand in the same save: the step still follows'; end $$;
