-- NOT APPLIED. Needs Sanny's go-ahead. One transaction, safe to run twice. Run it BEFORE the app change (v300) goes live; an older open tab keeps working either way.
--
-- DOCUMENT STATES: each document on an enrolment is Missing, Received or Problem (with a short note).
--   Received = a row in nex_enrolment_docs, as today. That table's shape is not changed, so the views, the placement queue, the follow-up email and older tabs read it as before.
--   Problem  = a row in nex_doc_problems and NO row in nex_enrolment_docs, so everything above already treats it as not received.
--   Missing  = neither.
--
-- WHAT IT ADDS
--   1. table nex_doc_problems, with the same access rules, opening-hours lock and four triggers as nex_enrolment_docs.
--   2. trigger b_doc_state_guard (before insert on nex_enrolment_docs): the Google Form tick does not replace a Problem (see 4).
--      trigger t_doc_clears_problem (after insert on nex_enrolment_docs): a received document has no problem. Covers older tabs, which insert the row themselves.
--   3. function nex_set_doc(enrolment, doc type, state, note): the one way the app changes a state. SECURITY INVOKER, so access rules, guards and history all apply.
--   4. trigger b_form_clears_problem (on nex_enrolment_form_log): a NEW enrolment form clears a Problem on 'Enrolment form' and ticks it.
--      Why: nex_tick_enrolment_form also runs again for an OLD form, each time an enrolment is added or its course is saved (t_form_on_enrol) and when an old unmatched form is
--      linked to a student later. Those re-runs must not wipe a Problem staff put on that form. So the tick is skipped while there is a Problem, and only a form that arrived
--      after the Problem was marked clears it. The live form functions are not replaced.
--      The form log's "ticked" count is right; the answer sent back to the Google script can say 'already_or_no_enrolment' for a form that cleared a Problem (it is only logged there).
--
-- PREFLIGHT (read only): select to_regclass('public.nex_doc_problems');   -- null before the first run
-- VERIFY (read only):
--   select relrowsecurity from pg_class where oid = 'public.nex_doc_problems'::regclass;                                  -- true
--   select policyname, permissive, cmd from pg_policies where tablename = 'nex_doc_problems' order by 1;                  -- 5 rows, yatra_lock_hours RESTRICTIVE
--   select tgname from pg_trigger where tgrelid = 'public.nex_doc_problems'::regclass and not tgisinternal order by 1;    -- a_view_only, nex_guard, t_audit, t_live_ping
--   select has_function_privilege('anon', 'public.nex_set_doc(uuid,uuid,text,text)', 'execute');                          -- false
--
-- UNDO (every Problem and its note is lost; those documents read as Missing. nex_audit keeps the history):
--   begin;
--   drop trigger if exists b_form_clears_problem on public.nex_enrolment_form_log;
--   drop trigger if exists t_doc_clears_problem on public.nex_enrolment_docs;
--   drop trigger if exists b_doc_state_guard on public.nex_enrolment_docs;
--   drop function if exists public.nex_form_clears_problem();
--   drop function if exists public.nex_doc_clears_problem();
--   drop function if exists public.nex_doc_state_guard();
--   drop function if exists public.nex_set_doc(uuid, uuid, text, text);
--   drop table if exists public.nex_doc_problems;
--   notify pgrst, 'reload schema';
--   commit;
-- The app goes back to tick boxes by itself on the next page load.

begin;
set local lock_timeout = '5s';

-- The form rule below relies on how the live tick function signs its rows and on the form being logged. Stop here if either has changed.
do $$ begin
  if to_regprocedure('public.nex_tick_enrolment_form(uuid)') is null
     or (select prosrc from pg_proc where oid = 'public.nex_tick_enrolment_form(uuid)'::regprocedure) not like '%''Google Form''%' then
    raise exception 'nex_tick_enrolment_form is missing or no longer signs its rows as Google Form. Read it before running this.';
  end if;
  if to_regclass('public.nex_enrolment_form_log') is null then raise exception 'nex_enrolment_form_log is missing.'; end if;
end $$;

-- 1. The table
create table if not exists public.nex_doc_problems (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.nex_enrolments(id) on delete cascade,
  doc_type_id uuid not null references public.nex_doc_types(id),
  note text not null constraint nex_doc_problems_note_chk check (char_length(btrim(note, E' \t\r\n')) between 1 and 300),
  created_by text,
  created_at timestamptz not null default now(),
  updated_by text,
  updated_at timestamptz not null default now(),
  constraint nex_doc_problems_one unique (enrolment_id, doc_type_id)
);
comment on table public.nex_doc_problems is 'A document that came in but cannot be used (blurry, expired, wrong name). A row here means Problem, which counts as not received. Changed with nex_set_doc.';

alter table public.nex_doc_problems enable row level security;
revoke all on public.nex_doc_problems from public, anon, authenticated;
grant select, insert, update, delete on public.nex_doc_problems to authenticated;

drop policy if exists nex_doc_problems_sel on public.nex_doc_problems;
create policy nex_doc_problems_sel on public.nex_doc_problems for select to authenticated using ((select public.nex_open()));
drop policy if exists nex_doc_problems_ins on public.nex_doc_problems;
create policy nex_doc_problems_ins on public.nex_doc_problems for insert to authenticated with check ((select public.nex_open()));
drop policy if exists nex_doc_problems_upd on public.nex_doc_problems;
create policy nex_doc_problems_upd on public.nex_doc_problems for update to authenticated using ((select public.nex_open())) with check ((select public.nex_open()));
drop policy if exists nex_doc_problems_del on public.nex_doc_problems;
create policy nex_doc_problems_del on public.nex_doc_problems for delete to authenticated using ((select public.nex_open()));
drop policy if exists yatra_lock_hours on public.nex_doc_problems;
create policy yatra_lock_hours on public.nex_doc_problems as restrictive for all to authenticated using ((select public.yatra_lock_ok())) with check ((select public.yatra_lock_ok()));

drop trigger if exists a_view_only on public.nex_doc_problems;
create trigger a_view_only before insert or update or delete on public.nex_doc_problems for each row execute function public.nex_view_only_guard();
drop trigger if exists nex_guard on public.nex_doc_problems;
create trigger nex_guard before insert or update on public.nex_doc_problems for each row execute function public.nex_guard_row();
drop trigger if exists t_audit on public.nex_doc_problems;
create trigger t_audit after insert or update or delete on public.nex_doc_problems for each row execute function public.nex_audit_row();
drop trigger if exists t_live_ping on public.nex_doc_problems;
create trigger t_live_ping after insert or update or delete on public.nex_doc_problems for each statement execute function public.nex_live_ping_fn();

-- 2. Never both at once. The per-document lock (also taken by nex_set_doc) makes two people pressing at the same moment take turns.
--    The name sorts before nex_guard, so created_by is still what the form tick wrote.
create or replace function public.nex_doc_state_guard() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $f$
begin
  perform pg_advisory_xact_lock(hashtextextended('nex_doc:' || new.enrolment_id || ':' || new.doc_type_id, 0));
  if new.created_by = 'Google Form'
     and exists (select 1 from public.nex_doc_problems p where p.enrolment_id = new.enrolment_id and p.doc_type_id = new.doc_type_id) then
    return null;   -- an old form ticking again: keep the Problem. A new form clears it first (nex_form_clears_problem).
  end if;
  return new;
end $f$;
revoke all on function public.nex_doc_state_guard() from public, anon, authenticated;
drop trigger if exists b_doc_state_guard on public.nex_enrolment_docs;
create trigger b_doc_state_guard before insert on public.nex_enrolment_docs for each row execute function public.nex_doc_state_guard();

create or replace function public.nex_doc_clears_problem() returns trigger
language plpgsql set search_path to 'public', 'pg_temp' as $f$
begin
  delete from public.nex_doc_problems where enrolment_id = new.enrolment_id and doc_type_id = new.doc_type_id;
  return null;
end $f$;
revoke all on function public.nex_doc_clears_problem() from public, anon, authenticated;
drop trigger if exists t_doc_clears_problem on public.nex_enrolment_docs;
create trigger t_doc_clears_problem after insert on public.nex_enrolment_docs for each row execute function public.nex_doc_clears_problem();

-- 3. The one way the app changes a state
create or replace function public.nex_set_doc(p_enrolment uuid, p_doc_type uuid, p_state text, p_note text default null) returns jsonb
language plpgsql security invoker set search_path to 'public', 'pg_temp' as $f$
declare v_note text := btrim(coalesce(p_note, ''), E' \t\r\n');
begin
  if p_state is null or p_state not in ('received', 'problem', 'missing') then raise exception 'That is not a document state.'; end if;
  if p_state = 'problem' and v_note = '' then raise exception 'Say what the problem is.'; end if;
  if p_state = 'problem' and char_length(v_note) > 300 then raise exception 'Keep the note to 300 characters.'; end if;
  if not exists (select 1 from public.nex_enrolments where id = p_enrolment and deleted_at is null) then raise exception 'That enrolment is not there any more. Refresh the page.'; end if;
  if not exists (select 1 from public.nex_doc_types where id = p_doc_type) then raise exception 'That document is not on the list any more. Refresh the page.'; end if;
  perform pg_advisory_xact_lock(hashtextextended('nex_doc:' || p_enrolment || ':' || p_doc_type, 0));

  if p_state = 'received' then
    insert into public.nex_enrolment_docs (enrolment_id, doc_type_id) values (p_enrolment, p_doc_type) on conflict (enrolment_id, doc_type_id) do nothing;
    delete from public.nex_doc_problems where enrolment_id = p_enrolment and doc_type_id = p_doc_type;
  elsif p_state = 'problem' then
    delete from public.nex_enrolment_docs where enrolment_id = p_enrolment and doc_type_id = p_doc_type;
    insert into public.nex_doc_problems as p (enrolment_id, doc_type_id, note) values (p_enrolment, p_doc_type, v_note)
      on conflict (enrolment_id, doc_type_id) do update set note = excluded.note, updated_at = now() where p.note is distinct from excluded.note;
  else
    delete from public.nex_enrolment_docs where enrolment_id = p_enrolment and doc_type_id = p_doc_type;
    delete from public.nex_doc_problems where enrolment_id = p_enrolment and doc_type_id = p_doc_type;
  end if;

  return jsonb_build_object(
    'doc', (select to_jsonb(d) from public.nex_enrolment_docs d where d.enrolment_id = p_enrolment and d.doc_type_id = p_doc_type),
    'problem', (select to_jsonb(p) from public.nex_doc_problems p where p.enrolment_id = p_enrolment and p.doc_type_id = p_doc_type));
end $f$;
revoke all on function public.nex_set_doc(uuid, uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.nex_set_doc(uuid, uuid, text, text) to authenticated;

-- 4. A form that arrived after the Problem was marked clears it. Runs as the form, not as staff (the same identity swap as nex_tick_enrolment_form). Never stops a form being recorded.
create or replace function public.nex_form_clears_problem() returns trigger
language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare old_claims text := current_setting('request.jwt.claims', true); n int;
begin
  if new.student_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.student_id is not distinct from old.student_id then return new; end if;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  delete from public.nex_doc_problems p using public.nex_enrolments e, public.nex_doc_types t
   where e.id = p.enrolment_id and t.id = p.doc_type_id and t.name = 'Enrolment form'
     and e.student_id = new.student_id and e.deleted_at is null
     and p.updated_at <= new.created_at;
  get diagnostics n = row_count;
  perform set_config('request.jwt.claims', coalesce(old_claims, ''), true);
  -- a new form was already ticked before this row was written, and that tick was skipped because of the Problem: tick again. A form linked later is ticked by the link function itself.
  if n > 0 and tg_op = 'INSERT' then new.ticked := coalesce(new.ticked, 0) + public.nex_tick_enrolment_form(new.student_id); end if;
  return new;
exception when others then return new;
end $f$;
revoke all on function public.nex_form_clears_problem() from public, anon, authenticated;
drop trigger if exists b_form_clears_problem on public.nex_enrolment_form_log;
create trigger b_form_clears_problem before insert or update of student_id on public.nex_enrolment_form_log for each row execute function public.nex_form_clears_problem();

notify pgrst, 'reload schema';
commit;
