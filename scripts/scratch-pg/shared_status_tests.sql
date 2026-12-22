-- Scratch checks for shared-status-*.sql (THROWAWAY Postgres only). Made-up data. :live = the real live bodies, :look, :logic, :retire and :undo = the files under test.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create role service_role bypassrls; create schema auth;
grant usage on schema public, auth to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
create function auth.role() returns text language sql stable as $$ select nullif(current_setting('t.role', true), '') $$;
create table public.staff_credentials (staff_name text primary key, team text, auth_uid uuid);
insert into public.staff_credentials values ('Pat Process', 'Processing', '50000000-0000-0000-0000-000000000001'), ('Acc Example', 'Accounts', '50000000-0000-0000-0000-000000000002'),
  ('Enrol Example', 'Enrolment', '50000000-0000-0000-0000-000000000003'), ('Ada Admin', 'Enrolment', '50000000-0000-0000-0000-000000000004');
create function public.current_staff_name() returns text language sql stable security definer as $$ select staff_name from public.staff_credentials where auth_uid = auth.uid() $$;
create function public.is_current_user_yatra_admin() returns boolean language sql stable as $$ select coalesce(auth.uid() = '50000000-0000-0000-0000-000000000004', false) $$;
create function public.nex_admin_ok() returns boolean language sql stable as $$ select public.is_current_user_yatra_admin() $$;
create function public.nex_view_only() returns boolean language sql stable as $$ select coalesce(current_setting('t.vo', true), '') = 'on' $$;
create function public.yatra_lock_ok() returns boolean language sql stable as $$ select coalesce(current_setting('t.lock', true), '') <> 'closed' $$;
create function public.nex_open() returns boolean language sql stable as $$ select auth.uid() is not null and public.yatra_lock_ok() $$;
create table public.nex_status_options (id uuid primary key default gen_random_uuid(), context text, key text, label text, position integer, meaning text, is_closed boolean default false, active boolean default true);
insert into public.nex_status_options (context, key, label, position) select 'enrolment', k, initcap(replace(k, '_', ' ')), n from unnest(array['checklist_sent', 'incomplete_docs', 'docs_completed', 'processed', 'placement', 'certificate_issued', 'hold', 'not_interested', 'blended']) with ordinality u(k, n);
insert into public.nex_status_options (context, key, label, position) select 'payment_queue', k, initcap(replace(k, '_', ' ')), n from unnest(array['instalment', 'not_found', 'less_payment', 'no_docs', 'issues', 'evershine', 'others']) with ordinality u(k, n);
create table public.nex_students (id uuid primary key, first_name text, deleted_at timestamptz);
create table public.nex_student_paid (student_id uuid primary key, paid_total numeric);
create table public.nex_enrolments (id uuid primary key, student_id uuid, stage text, qualification_id uuid, placement_status text, enrolled_on date, deleted_at timestamptz, updated_by text);
create table public.nex_payments (id uuid primary key default gen_random_uuid(), student_id uuid, enrolment_id uuid, amount numeric, verify_status text default 'confirmed', voided_at timestamptz);
create table public.nex_payment_queue (id uuid primary key default gen_random_uuid(), enrolment_id uuid, payment_id uuid, processing_step text default 'draft_not_made', queue_status text, placement_status text, updated_by text, updated_at timestamptz default now(), created_at timestamptz default now());
create table public.nex_followups (id bigserial, student_id uuid, enrolment_id uuid, kind text, done_at timestamptz, done_by text, note text);
create table public.nex_status_history (id bigserial, context text, entity_table text, entity_id uuid, from_status text, to_status text, changed_by text, changed_at timestamptz default clock_timestamp());
create table public.nex_placements (id uuid primary key default gen_random_uuid(), enrolment_id uuid, batch_id uuid, status text);
create table public.nex_class_sessions (id uuid primary key, kind text);
create table public.nex_class_bookings (id uuid primary key default gen_random_uuid(), session_id uuid, student_id uuid, enrolment_id uuid, status text default 'booked', placement_plan text, created_at timestamptz default now());
create table public.nex_placement_doc_mail (booking_id uuid, status text);
create table public.refreshed (id bigserial, sid uuid);
create function public.nex_lead_fu_refresh(p uuid) returns void language sql security definer as $$ insert into public.refreshed (sid) values (p); update public.nex_student_paid set paid_total = paid_total where student_id = p $$;   -- as live, it writes one row per student
create function public.nex_enrol_paid_stop(uuid) returns boolean language sql as $$ select false $$;
create function public.nex_enrol_booked(uuid) returns boolean language sql as $$ select false $$;
create function public.nex_fu_is_payment(text) returns boolean language sql as $$ select false $$;
\i :live
create trigger a_stage_rules before insert or update on public.nex_enrolments for each row execute function public.nex_enrol_stage_rules();
create trigger t_close_cycle_on_docs after insert or update of stage on public.nex_enrolments for each row execute function public.nex_close_cycle_on_docs();
create trigger t_fu_enrolment_changed after update of stage, qualification_id on public.nex_enrolments for each row execute function public.nex_fu_on_enrol_changed();
create trigger t_status after insert or update on public.nex_enrolments for each row execute function public.nex_status_log('enrolment', 'stage');
create trigger nex_pay_guard before insert or update on public.nex_payment_queue for each row execute function public.nex_pay_guard();
create trigger t_queue_stage after insert or update on public.nex_payment_queue for each row execute function public.nex_queue_stage_sync();
create trigger t_plc_back after update of queue_status, placement_status on public.nex_payment_queue for each row execute function public.nex_plc_back_on();
create trigger zz_queue_app_processed after insert or update of processing_step, enrolment_id on public.nex_payment_queue for each row when (new.processing_step = 'processed') execute function public.nex_queue_app_processed();
create trigger zz_queue_sibling_processed after update of processing_step on public.nex_payment_queue for each row execute function public.nex_queue_sibling_processed();
create trigger t_plc_stage after insert or update on public.nex_placements for each row execute function public.nex_placement_stage_sync();
create trigger t_plc_stage_back after update or delete on public.nex_placements for each row execute function public.nex_placement_stage_revert();
create trigger t_plc_sync after insert or update on public.nex_class_bookings for each row execute function public.nex_plc_sync_booking();

-- ---------- helpers ----------
create function public.ok(name text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', name, got, want; end if; raise notice 'ok %', name; end $$;
create function public.err(q text) returns text language plpgsql as $$ begin execute q; return 'no error'; exception when others then return sqlerrm; end $$;
create function public.e(n int) returns uuid language sql immutable as $$ select ('40000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function public.st(n int) returns text language sql security definer as $$ select stage from public.nex_enrolments where id = public.e(n) $$;
-- a fresh student n with one enrolment at a stage, a payment and its queue row
create function public.mk(n int, stage text, paid numeric default 500, step text default 'draft_not_made', qs text default null, vs text default 'confirmed', void boolean default false) returns void language plpgsql security definer as $$
declare s uuid := ('10000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid; p uuid := ('20000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid; r text := current_setting('t.role', true);
begin
  perform set_config('t.role', '', false); alter table public.nex_payment_queue disable trigger user;
  insert into public.nex_students values (s, 'Test ' || n); insert into public.nex_student_paid values (s, paid);
  insert into public.nex_enrolments (id, student_id, stage) values (public.e(n), s, stage);
  insert into public.nex_payments (id, student_id, enrolment_id, amount, verify_status, voided_at) values (p, s, public.e(n), paid, vs, case when void then now() end);
  insert into public.nex_payment_queue (id, enrolment_id, payment_id, processing_step, queue_status) values (public.q(n), public.e(n), p, step, qs);
  insert into public.nex_followups (student_id, enrolment_id, kind) values (s, public.e(n), 'lead_cycle');
  alter table public.nex_payment_queue enable trigger user; perform set_config('t.role', coalesce(r, ''), false);
end $$;
create function public.q(n int) returns uuid language sql immutable as $$ select ('30000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function public.who(n int) returns void language plpgsql as $$ begin perform set_config('t.uid', case when n = 0 then '' else '50000000-0000-0000-0000-00000000000' || n end, false); perform set_config('t.role', case when n = 0 then '' else 'authenticated' end, false); end $$;
grant execute on all functions in schema public to authenticated, anon;

-- ---------- before: a small picture of the old rules, to compare after the rollback ----------
create table public.before_fn as select proname, prosrc, proacl::text as acl from pg_proc where pronamespace = 'public'::regnamespace and proname like 'nex\_%';
create table public.before_opt as select context, key, label, active from public.nex_status_options;
create table public.before_trg as select tgname, pg_get_triggerdef(oid) d from pg_trigger where not tgisinternal;
revoke all on public.before_fn, public.before_opt, public.before_trg from authenticated, anon;
select mk(901, 'docs_completed', 500, 'processed', 'issues'); select mk(902, 'incomplete_docs', 500, 'draft_made', 'no_docs');
\o /dev/null
\i :look
\o
select ok('the read-only list runs and changes nothing', st(901) || st(902), 'docs_completedincomplete_docs');
create or replace function public.nex_plc_of(pp text) returns text language sql immutable as $$ select 'other'::text $$;
\set ON_ERROR_STOP 0
\i :logic
rollback;
\set ON_ERROR_STOP 1
select ok('refuses when a live function has changed since', (to_regclass('public.zz_shared_status_fn_bak') is null and to_regprocedure('public.nex_pay_set_status(jsonb,text)') is null)::text, 'true');
drop function public.nex_plc_of(text);
do $$ begin execute (select 'create function public.nex_plc_of(pp text) returns text language sql immutable set search_path to ''public'', ''pg_temp'' as $x$' || prosrc || '$x$' from public.before_fn where proname = 'nex_plc_of'); end $$;
\i :logic
\i :logic
select ok('installed twice: students untouched', st(901) || st(902), 'docs_completedincomplete_docs');
select ok('backups hold the ORIGINAL bodies', (select count(*)::text from public.zz_shared_status_fn_bak b join public.before_fn f on f.proname = b.name and position(f.prosrc in b.def) > 0 where b.kind = 'function'), '4');
select ok('backups hold the triggers', (select count(*)::text from public.zz_shared_status_fn_bak where kind = 'trigger'), '3');
select ok('backups: row security on', (select bool_and(relrowsecurity)::text from pg_class where relname like 'zz\_shared\_status\_%\_bak'), 'true');
select ok('options: label and Evershine, once', (select string_agg(key || '=' || label || '=' || active, ',' order by key) from public.nex_status_options where context = 'enrolment' and key in ('checklist_sent', 'evershine')), 'checklist_sent=Checklist sent; docs N/R=true,evershine=Evershine=true');
select ok('rights: only signed-in staff', has_function_privilege('anon', 'public.nex_pay_set_status(jsonb,text)', 'execute')::text || has_function_privilege('service_role', 'public.nex_pay_set_status(jsonb,text)', 'execute') || has_function_privilege('authenticated', 'public.nex_pay_set_status(jsonb,text)', 'execute'), 'falsefalsetrue');

-- one call for one enrolment, as "final stage|reason"
create function public.sp(n int, was text, want text) returns text language sql as $$ select coalesce(r ->> 'stage', '-') || '|' || coalesce(r ->> 'reason', '') from jsonb_array_elements(public.nex_pay_set_status(jsonb_build_array(jsonb_build_object('id', public.e(n), 'from', was)), want)) r $$;
grant execute on function public.sp(int, text, text) to authenticated, anon;
select mk(1, 'checklist_sent'); select mk(2, null); select mk(3, 'processed', 500, 'processed'); select mk(4, 'docs_completed', 150); select mk(5, 'checklist_sent', 500, 'processed'); select mk(6, 'incomplete_docs');

set role authenticated;
select ok('backups: staff cannot read them', err('select * from public.zz_shared_status_fn_bak') || err('select * from public.zz_shared_status_opt_bak'), 'permission denied for table zz_shared_status_fn_bakpermission denied for table zz_shared_status_opt_bak');
-- ---------- who (rule 5) ----------
select who(3); select ok('Enrolment cannot use it', err($$select sp(1, 'checklist_sent', 'docs_completed')$$), 'Only the Processing and Accounts teams can change the status from Payments.');
select who(1); set t.vo = 'on'; select ok('view-only is refused', err($$select sp(1, 'checklist_sent', 'docs_completed')$$), 'This account cannot change payments.');
select who(4); select ok('view-only is refused for an admin too', err($$select sp(1, 'checklist_sent', 'docs_completed')$$), 'This account cannot change payments.'); set t.vo = '';
select who(1); set t.lock = 'closed'; select ok('closed hours are refused', err($$select sp(1, 'checklist_sent', 'docs_completed')$$), 'Yatra is closed, or this account cannot open it.'); set t.lock = '';
select who(0); select ok('no sign-in is refused', err($$select sp(1, 'checklist_sent', 'docs_completed')$$), 'This account cannot change payments.');
set role anon; select ok('anon cannot call it', err($$select nex_pay_set_status('[]', 'evershine')$$), 'permission denied for function nex_pay_set_status'); set role authenticated;
-- ---------- the picker (rules 3, 4, 8) ----------
select who(1);
select ok('Processing sets Incomplete docs', sp(1, 'checklist_sent', 'incomplete_docs'), 'incomplete_docs|');
select ok('the carve-out is switched off again', coalesce(current_setting('nex.pay_set_status', true), ''), '');
select ok('Processing cannot set it directly', err('update nex_enrolments set stage = ''incomplete_docs'' where id = e(2)'), 'Incomplete docs and Placement are set automatically (from the payment sheet and from placement batches)');
begin; select set_config('nex.pay_set_status', 'on', true); select ok('a plain "on" in the setting opens nothing', err('update nex_enrolments set stage = ''incomplete_docs'' where id = e(2)'), 'Incomplete docs and Placement are set automatically (from the payment sheet and from placement batches)');
select set_config('nex.pay_set_status', txid_current()::text || ':' || e(9), true); select ok('nor a value for another enrolment', left(err('update nex_enrolments set stage = ''incomplete_docs'' where id = e(2)'), 15), 'Incomplete docs');
select set_config('nex.pay_set_status', txid_current()::text || ':' || e(2), true); select ok('nor any other status', left(err('update nex_enrolments set stage = ''placement'' where id = e(2)'), 15), 'Incomplete docs'); rollback;
select who(2); select ok('Accounts sets Evershine', sp(1, 'incomplete_docs', 'evershine'), 'evershine|');
select who(4); select ok('an admin sets Checklist sent', sp(1, 'evershine', 'checklist_sent'), 'checklist_sent|');
select who(1);
select ok('from no status', sp(2, null, 'checklist_sent'), 'checklist_sent|');
select ok('the same status again is fine', sp(2, null, 'checklist_sent'), 'checklist_sent|');
select ok('changed by someone else first', sp(2, 'docs_completed', 'evershine'), 'checklist_sent|Someone else has just changed it. Check the status, then try again.');
select ok('changed from blank first', sp(2, null, 'evershine'), 'checklist_sent|Someone else has just changed it. Check the status, then try again.');
select ok('only the four can be picked', err($$select sp(2, 'checklist_sent', 'processed')$$) || err($$select sp(2, 'checklist_sent', 'placement')$$) || err($$select sp(2, 'checklist_sent', null)$$), repeat('That status cannot be picked in Payments. Refresh the page.', 3));
select ok('Processed goes back by hand and stays (its row is still processed)', sp(3, 'processed', 'docs_completed') || st(3), 'docs_completed|docs_completed');
select ok('  and on to Incomplete docs', sp(3, 'docs_completed', 'incomplete_docs'), 'incomplete_docs|');
select ok('under $200: not Incomplete docs or Evershine', sp(4, 'docs_completed', 'incomplete_docs') || sp(4, 'docs_completed', 'evershine'), repeat('docs_completed|The student has not paid $200 yet.', 2));
select ok('under $200: Checklist sent is fine', sp(4, 'docs_completed', 'checklist_sent'), 'checklist_sent|');
reset role;
select mk(10 + n::int, k) from unnest(array['placement', 'certificate_issued', 'hold', 'not_interested', 'blended', 'old_word']) with ordinality u(k, n);
select mk(20, 'checklist_sent', 500, 'draft_made', null, 'rejected'); select mk(21, 'checklist_sent', 500, 'draft_made', null, 'confirmed', true); select mk(22, 'checklist_sent'); update nex_enrolments set deleted_at = now() where id = e(22);
select mk(23, 'checklist_sent'); update nex_students set deleted_at = now() where id = '10000000-0000-0000-0000-000000000023'; select mk(24, 'checklist_sent'); update nex_payments set student_id = '10000000-0000-0000-0000-000000000001' where enrolment_id = e(24);
set role authenticated;
select ok('never from Placement and the closed ones: ' || k, sp(10 + n::int, k, 'docs_completed'), k || '|It is at ' || coalesce((select label from nex_status_options where context = 'enrolment' and key = k), 'old word') || ', which is not changed from Payments.')
  from unnest(array['placement', 'certificate_issued', 'hold', 'not_interested', 'blended', 'old_word']) with ordinality u(k, n);
select ok('no payment that counts', sp(20, 'checklist_sent', 'docs_completed') || sp(21, 'checklist_sent', 'docs_completed') || sp(24, 'checklist_sent', 'docs_completed'), repeat('checklist_sent|It has no payment, so its status is changed on the student page.', 3));
select ok('archived', sp(22, 'checklist_sent', 'docs_completed') || sp(23, 'checklist_sent', 'docs_completed'), repeat('checklist_sent|It has been archived.', 2));
select ok('not there, and not an id', (select string_agg(r ->> 'reason', '') from jsonb_array_elements(nex_pay_set_status('[{"id":"x"},{"id":"40000000-0000-0000-0000-000000009999"},{}]', 'evershine')) r), repeat('That enrolment is not there any more.', 3));
select ok('bulk: the good ones go through, a repeat counts once', (select string_agg((r ->> 'ok') || ':' || (r ->> 'stage'), ',' order by r ->> 'id') from jsonb_array_elements(nex_pay_set_status(jsonb_build_array(jsonb_build_object('id', e(6), 'from', 'incomplete_docs'), jsonb_build_object('id', e(1), 'from', 'checklist_sent'), jsonb_build_object('id', e(1), 'from', 'checklist_sent'), jsonb_build_object('id', e(11), 'from', 'placement')), 'evershine')) r), 'true:evershine,true:evershine,false:placement');
select ok('limits', err($$select nex_pay_set_status((select jsonb_agg(jsonb_build_object('id', e(1))) from generate_series(1, 201)), 'evershine')$$) || err($$select nex_pay_set_status('{}', 'evershine')$$) || err($$select nex_pay_set_status(null, 'evershine')$$), 'Change up to 200 at a time.Nothing was picked to change.Nothing was picked to change.');
select ok('ready answers yes', nex_pay_status_ready()::text, 'true');
-- ---------- the student page: as before, plus Evershine for students ----------
select who(3);
update nex_enrolments set stage = 'evershine' where id = e(2); select ok('student page: Evershine for a student', st(2), 'evershine');
select ok('student page: not for a lead', err('update nex_enrolments set stage = ''evershine'' where id = e(4)'), 'A lead can be at Checklist sent or Docs completed until they have paid $200 in total');
select ok('student page: Incomplete docs and Placement still refused', left(err('update nex_enrolments set stage = ''incomplete_docs'' where id = e(2)'), 15) || left(err('update nex_enrolments set stage = ''placement'' where id = e(2)'), 15), 'Incomplete docsIncomplete docs');
select who(4); select ok('student page: an admin under $200 cannot either', left(err('update nex_enrolments set stage = ''incomplete_docs'' where id = e(4)'), 6), 'A lead');
update nex_enrolments set stage = 'incomplete_docs' where id = e(2); select ok('student page: an admin still can for a student', st(2), 'incomplete_docs');
-- ---------- Application Processed (rule 7) ----------
select who(1);
select mk(30, 'checklist_sent'), mk(31, 'incomplete_docs'), mk(32, 'docs_completed'), mk(33, null), mk(34, 'evershine'), mk(35, 'docs_completed', 150), mk(36, 'docs_completed', 500, 'draft_made', null, 'pending_verification'), mk(37, 'hold'), mk(38, 'docs_completed', 500, 'draft_made', 'issues');
update nex_payment_queue set processing_step = 'processed' where enrolment_id in (select e(n) from generate_series(30, 38) n);
select ok('Processed at Checklist sent and Incomplete docs: the status stays', st(30) || st(31), 'checklist_sentincomplete_docs');
select ok('Processed at Docs completed, blank and Evershine: moves at once', st(32) || st(33) || st(34), 'processedprocessedprocessed');
select ok('  not under $200, not an unconfirmed payment, not from Hold', st(35) || st(36) || st(37), 'docs_completeddocs_completedhold');
select ok('  an old Issues value no longer holds it back', st(38), 'processed');
delete from refreshed;
select ok('later Docs completed from Payments answers Processed', sp(30, 'checklist_sent', 'docs_completed'), 'processed|');
select ok('  its open lead follow-up closed as today', (select done_by from nex_followups where enrolment_id = e(30)), 'Nex (docs completed)');
select ok('  the lead list was refreshed for both steps', (select count(*)::text from refreshed), '2');
select ok('  the history keeps both steps, in order', (select string_agg(coalesce(from_status, '-') || '>' || to_status, ' ' order by id) from nex_status_history where entity_id = e(30) and from_status is not null), 'checklist_sent>docs_completed docs_completed>processed');
select who(3); update nex_enrolments set stage = 'docs_completed' where id = e(31); select ok('later Docs completed from the student page too', st(31), 'processed');
update nex_enrolments set stage = 'docs_completed' where id = e(37); select ok('  and from Hold', st(37), 'processed');
update nex_enrolments set stage = 'docs_completed' where id = e(37); select ok('a manual step back from Processed stays', st(37), 'docs_completed');
select who(1);
select ok('Docs completed with nothing processed stays', sp(6, 'evershine', 'docs_completed'), 'docs_completed|');
select ok('  and closes the follow-up', (select done_by from nex_followups where enrolment_id = e(6)), 'Nex (docs completed)');
select ok('Evershine does not close or stop follow-ups', (select count(*)::text from nex_followups where enrolment_id = e(1) and done_at is null) || nex_enrol_stopped(e(1)), '1false');
reset role; select who(0);
select mk(39, 'checklist_sent', 500, 'processed', null, 'confirmed', true); select mk(40, 'checklist_sent', 500, 'processed'); update nex_payments set student_id = '10000000-0000-0000-0000-000000000001' where enrolment_id = e(40); select mk(41, 'checklist_sent', 150, 'processed');
select mk(42, 'processed', 500, 'processed'); insert into nex_placements (enrolment_id, batch_id, status) values (e(42), e(1), 'started'); select ok('a batch still sets Placement', st(42), 'placement');
update nex_enrolments set stage = 'docs_completed' where id in (e(39), e(40), e(41), e(42)); select ok('not for a voided payment, another student''s, under $200, or coming back from Placement', st(39) || st(40) || st(41) || st(42), repeat('docs_completed', 4));
select mk(43, 'evershine'); insert into nex_placements (enrolment_id, batch_id, status) values (e(43), e(1), 'started'); select ok('Evershine into a batch: Placement', st(43), 'placement'); delete from nex_placements where enrolment_id = e(43); select ok('  and back to Evershine', st(43), 'evershine');
select mk(44, 'docs_completed'); insert into nex_payment_queue (enrolment_id, payment_id, processing_step) values (e(44), '20000000-0000-0000-0000-000000000044', 'draft_made');
set role authenticated; select who(1); update nex_payment_queue set processing_step = 'processed' where id = q(44);
select ok('the other drafts of the enrolment still follow', (select count(*)::text from nex_payment_queue where enrolment_id = e(44) and processing_step = 'processed') || st(44), '2processed');
-- ---------- the bridge for old tabs ----------
select mk(50, 'docs_completed'), mk(51, 'docs_completed'), mk(52, null), mk(53, 'docs_completed', 150), mk(54, 'processed'), mk(55, 'docs_completed'), mk(56, 'incomplete_docs', 500, 'draft_made', 'issues'), mk(57, 'docs_completed', 500, 'draft_made', 'issues'), mk(58, 'docs_completed'), mk(59, 'placement');
update nex_payment_queue set queue_status = 'issues' where enrolment_id in (e(50), e(53), e(54), e(59)); update nex_payment_queue set queue_status = 'no_docs' where enrolment_id = e(51); update nex_payment_queue set queue_status = 'evershine' where enrolment_id = e(52);
select ok('old tab: Issues, No docs, Evershine', st(50) || ' ' || st(51) || ' ' || st(52), 'incomplete_docs checklist_sent evershine');
select ok('  not under $200, not from Processed or Placement', st(53) || ' ' || st(54) || ' ' || st(59), 'docs_completed processed placement');
update nex_payment_queue set queue_status = 'not_found' where enrolment_id = e(55); update nex_payment_queue set queue_status = 'others' where enrolment_id = e(55); update nex_payment_queue set queue_status = 'less_payment' where enrolment_id = e(55); update nex_payment_queue set queue_status = 'instalment' where enrolment_id = e(55);
select ok('  tags and Others do nothing', st(55), 'docs_completed');
update nex_payment_queue set queue_status = null where enrolment_id = e(56); select ok('  clearing Issues no longer completes the documents', st(56), 'incomplete_docs');
update nex_payment_queue set queue_status = 'issues', processing_step = 'draft_made' where enrolment_id = e(57); select ok('  saving the same value again does nothing', st(57), 'docs_completed');
update nex_payment_queue set queue_status = 'issues', processing_step = 'processed' where enrolment_id = e(58); select ok('  Issues and Processed in one save: Incomplete docs stays', st(58), 'incomplete_docs');
select mk(60, 'docs_completed'); begin; select set_config('nex.pay_move', txid_current()::text, true); update nex_payment_queue set queue_status = 'issues' where enrolment_id = e(60); commit; select ok('  a payment move putting an old value back does nothing', st(60), 'docs_completed');
reset role; select who(0); select mk(61, 'docs_completed'), mk(62, 'docs_completed'), mk(63, 'docs_completed'); set role authenticated;
select who(3); insert into nex_payment_queue (enrolment_id, queue_status) values (e(61), 'issues'), (e(61), 'no_docs'), (e(61), 'evershine');
select ok('  a queue row ADDED by the Enrolment team moves nothing', st(61), 'docs_completed');
select who(1); insert into nex_payment_queue (enrolment_id, queue_status) values (e(62), 'issues'); select ok('  added by Processing it does', st(62), 'incomplete_docs');
reset role; select who(0); insert into nex_payment_queue (enrolment_id, queue_status) values (e(63), 'issues'); select ok('  and from the SQL editor, as before', st(63), 'incomplete_docs');
set role service_role; select set_config('t.role', 'service_role', false); insert into nex_payment_queue (enrolment_id, queue_status) values (e(63), 'evershine'); reset role; select ok('  and from the service role', st(63), 'evershine');
set role authenticated; select who(1);
select ok('the tag is still for Processing and Accounts only', (who(3)::text || err('update nex_payment_queue set queue_status = ''not_found'' where enrolment_id = e(55)')), 'Only the Processing and Accounts teams can change payments');
-- ---------- placement plan No (rule 10) ----------
reset role; insert into nex_class_sessions values (e(1), 'full'); select mk(70, 'docs_completed'), mk(71, 'docs_completed'), mk(72, 'docs_completed'); set role authenticated;
insert into nex_class_bookings (session_id, student_id, enrolment_id, placement_plan) values (e(1), '10000000-0000-0000-0000-000000000070', e(70), 'no'), (e(1), '10000000-0000-0000-0000-000000000071', e(71), 'yes'), (e(1), '10000000-0000-0000-0000-000000000072', e(72), 'done');
select ok('a booking with plan no, yes, done', (select string_agg(placement_status, ' ' order by enrolment_id) from nex_payment_queue where enrolment_id in (e(70), e(71), e(72))), 'confirmed_no_plc plc_interested plc_done');
select ok('  No still switches the placement documents off', nex_plc_off_enrol(e(70))::text, 'true');
-- ---------- two bulk changes at once, from two real sessions ----------
reset role; select who(0); create extension dblink;
create function public.bulk2(a int[], b int[], want text) returns text language plpgsql as $$
declare k text; out text := ''; q text; r text; l int[];
begin
  foreach k in array array['a', 'b'] loop
    l := case k when 'a' then a else b end;
    perform dblink_connect(k, current_setting('t.conn')); perform dblink_exec(k, 'set role authenticated');
    perform * from dblink(k, 'select who(1)::text') x(t text);
    select format('select string_agg(coalesce(r ->> ''reason'', ''ok''), '','') from jsonb_array_elements(nex_pay_set_status(%L::jsonb, %L)) r', (select jsonb_agg(jsonb_build_object('id', public.e(n), 'from', public.st(n))) from unnest(l) n), want) into q;
    perform dblink_send_query(k, q);
  end loop;
  foreach k in array array['a', 'b'] loop
    select t into r from dblink_get_result(k) x(t text); perform * from dblink_get_result(k) x(t text); out := out || r || ' '; perform dblink_disconnect(k);
  end loop;
  return btrim(out);
end $$;
-- slow enough that the two always overlap
create or replace function public.nex_lead_fu_refresh(p uuid) returns void language plpgsql security definer as $$ begin update public.nex_student_paid set paid_total = paid_total where student_id = p; perform pg_sleep(0.15); end $$;
select mk(80, 'checklist_sent'), mk(81, 'checklist_sent'), mk(82, 'checklist_sent'), mk(83, 'checklist_sent');
-- 80 and 83 are one student's two enrolments, 81 and 82 another's
update nex_enrolments set student_id = '10000000-0000-0000-0000-000000000080' where id = e(83); update nex_payments set student_id = '10000000-0000-0000-0000-000000000080' where enrolment_id = e(83);
update nex_enrolments set student_id = '10000000-0000-0000-0000-000000000081' where id = e(82); update nex_payments set student_id = '10000000-0000-0000-0000-000000000081' where enrolment_id = e(82);
select set_config('t.conn', 'host=' || :'sock' || ' port=5557 dbname=postgres user=postgres', false);
select ok('two bulk changes, the same enrolments in opposite order: no deadlock', bulk2(array[80, 81, 82, 83], array[83, 82, 81, 80], 'evershine'), 'ok,ok,ok,ok ok,ok,ok,ok');
select ok('  different enrolments of the same students', bulk2(array[80, 81], array[82, 83], 'docs_completed'), 'ok,ok ok,ok');
select ok('  one list inside the other', bulk2(array[80, 81, 82], array[82], 'incomplete_docs'), 'ok,ok,ok ok');
select ok('  and all of them changed', st(80) || ' ' || st(81) || ' ' || st(82) || ' ' || st(83), 'incomplete_docs incomplete_docs incomplete_docs docs_completed');
-- ---------- a later change by someone else is never written over ----------
select prosrc as own from pg_proc where proname = 'nex_queue_stage_sync' \gset
create or replace function public.nex_queue_stage_sync() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$ begin return new; end $f$;
\set ON_ERROR_STOP 0
\i :logic
rollback;
\i :undo
rollback;
\set ON_ERROR_STOP 1
select ok('running step 1 again, or the undo, stops when a function was changed after step 1', (select prosrc from pg_proc where proname = 'nex_queue_stage_sync') || (to_regclass('public.zz_shared_status_fn_bak') is not null), ' begin return new; end true');
select format('create or replace function public.nex_queue_stage_sync() returns trigger language plpgsql security definer set search_path to %L, %L as %L', 'public', 'pg_temp', :'own') \gexec
\i :logic
select ok('  with this file''s own bodies it runs again', md5((select prosrc from pg_proc where proname = 'nex_queue_stage_sync')), md5(:'own'));
-- ---------- retire, then undo ----------
create or replace function public.nex_lead_fu_refresh(p uuid) returns void language sql security definer as $$ insert into public.refreshed (sid) values (p); update public.nex_student_paid set paid_total = paid_total where student_id = p $$;
drop extension dblink; drop function public.bulk2(int[], int[], text);
\i :retire
\i :retire
select ok('retired: only the tags are offered', (select string_agg(key, ',' order by position) from nex_status_options where context = 'payment_queue' and active), 'instalment,not_found,less_payment');
select ok('  old rows keep their value', (select queue_status from nex_payment_queue where id = q(57)), 'issues');
\i :undo
select ok('undo: every function is the old one, with the same rights', (select count(*)::text from (select proname, prosrc, proacl::text from pg_proc where pronamespace = 'public'::regnamespace and proname like 'nex\_%' except select * from before_fn) x)
  || (select count(*)::text from (select * from before_fn except select proname, prosrc, proacl::text from pg_proc where pronamespace = 'public'::regnamespace) x), '00');
select ok('undo: the triggers are as before', (select count(*)::text from (select tgname, pg_get_triggerdef(oid) from pg_trigger where not tgisinternal except select * from before_trg) x) || (select count(*)::text from (select * from before_trg except select tgname, pg_get_triggerdef(oid) from pg_trigger) x), '00');
select ok('undo: the options are as before, Evershine only hidden while someone is on it', (select string_agg(key || active, ',') from (select context, key, label, active from nex_status_options except select * from before_opt) x), 'evershinefalse');
select ok('undo: nobody was moved', st(1), 'evershine');
\set ON_ERROR_STOP 0
\i :undo
rollback;
\set ON_ERROR_STOP 1
update nex_enrolments set stage = 'checklist_sent' where stage = 'evershine'; delete from nex_status_options where context = 'enrolment' and key = 'evershine';
\i :logic
\i :undo
select ok('undo twice stops; in again and out again leaves nothing behind', (select count(*)::text from nex_status_options where context = 'enrolment' and key = 'evershine') || (to_regclass('public.zz_shared_status_opt_bak') is null), '0true');
