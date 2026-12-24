-- NOT APPLIED. Run only with Sanny's go-ahead. Safe to run again. The last block (backfill) ticks and flags the USI document for the students already in Yatra.
-- WHAT IT DOES: the "USI number" document on an enrolment follows the USI in the student's personal details (which the enrolment form fills in).
--   A real USI has 10 characters (2 to 9 and A to Z without I and O) and the last one is a check on the other nine, so a typing mistake shows.
--   Good and nobody else has it: the document ticks itself ("Google Form"). Wrong, or on two students: no tick, a Problem with a note. Put right later: the Problem goes and it ticks.
--   Nothing in the details but the form had something that is not a USI (too short, too long): a Problem too. "NA", "none" and empty are left as Missing.
--   What staff ticked or wrote themselves is never touched. Childcare's "USI" (a portal screenshot and transcript) is not part of this.
--   It cannot tell whose USI it is: name and date of birth are only checked on usi.gov.au.
-- PRIVACY: the notes never hold the USI itself. None of the functions can be called by staff.
-- ROLLBACK: drop trigger zz_usi_details on public.nex_student_details; drop trigger zz_usi_enrol on public.nex_enrolments; drop trigger zz_usi_form on public.nex_enrolment_form_rows; drop trigger zz_usi_student on public.nex_students;
--   drop function public.nex_usi_trg(); drop function public.nex_usi_sync(uuid); drop index public.nex_student_details_usi_norm; drop function public.nex_usi_ok(text); drop function public.nex_usi_norm(text);
--   (ticks and Problems made by it have created_by = 'Google Form' and stay)
begin;
create or replace function public.nex_usi_norm(p text) returns text language sql immutable set search_path to 'pg_catalog' as $function$ select nullif(upper(regexp_replace(coalesce(p, ''), '[\s-]', '', 'g')), '') $function$;
/* Luhn mod 32 over the first nine; the tenth must be the answer */
create or replace function public.nex_usi_ok(p text) returns boolean language sql immutable set search_path to 'pg_catalog' as $function$
  select coalesce(case when p ~ '^[2-9A-HJ-NP-Z]{10}$' then
    (32 - (select sum(x / 32 + x % 32) from (select (strpos('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', substr(p, i, 1)) - 1) * (case when i % 2 = 1 then 2 else 1 end) x from generate_series(1, 9) i) z) % 32) % 32 = strpos('23456789ABCDEFGHJKLMNPQRSTUVWXYZ', substr(p, 10, 1)) - 1
  end, false) $function$;
create index if not exists nex_student_details_usi_norm on public.nex_student_details (public.nex_usi_norm(usi)) where usi is not null;

create or replace function public.nex_usi_sync(p_student uuid) returns text language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare v text; raw text; twin text; why text; good boolean := false; old text := current_setting('request.jwt.claims', true);
begin
  if p_student is null or not exists (select 1 from public.nex_students where id = p_student and deleted_at is null) then return 'no student'; end if;
  select public.nex_usi_norm(usi) into v from public.nex_student_details where student_id = p_student;
  if v is null then   -- only to say that it is wrong: a form is never a reason to tick what is not in the details
    select public.nex_usi_norm((regexp_match(r.row_text, '(?:^|\n)USI \(Unique Student Identifier\): ([^\n]*)'))[1]) into raw
      from public.nex_enrolment_form_rows r join public.nex_enrolment_form_log l on l.id = r.log_id where r.student_id = p_student order by l.created_at desc limit 1;
    if raw is not null and not public.nex_usi_ok(raw) and raw ~ '[0-9]' and length(raw) between 6 and 20 then why := 'The USI on their form looks wrong. Ask the student for it, then put it in Edit personal details.'; end if;
  elsif not public.nex_usi_ok(v) then why := 'The USI looks wrong (typing mistake). Ask the student for it, then put it in Edit personal details.';
  else
    select string_agg(s.student_no::text, ', ' order by s.student_no) into twin from public.nex_student_details d join public.nex_students s on s.id = d.student_id and s.deleted_at is null
     where d.usi is not null and public.nex_usi_norm(d.usi) = v and d.student_id <> p_student;
    if twin is not null then why := left('Another student has the same USI (student ' || twin || '). Check whose it is.', 300); else good := true; end if;
  end if;
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);   -- as nex_tick_enrolment_form does, so it is saved as the form's and not as the person who happened to press Save
  if good or why is null then
    delete from public.nex_doc_problems p using public.nex_enrolments e, public.nex_doc_types t where p.enrolment_id = e.id and p.doc_type_id = t.id and e.student_id = p_student and t.name = 'USI number' and p.created_by = 'Google Form';
  end if;
  if good then
    insert into public.nex_enrolment_docs(enrolment_id, doc_type_id, created_by)
    select e.id, t.id, 'Google Form' from public.nex_enrolments e join public.nex_qualifications q on q.id = e.qualification_id join public.nex_doc_types t on t.group_key = q.doc_group and t.name = 'USI number' and t.active
     where e.student_id = p_student and e.deleted_at is null
       and not exists (select 1 from public.nex_enrolment_docs d where d.enrolment_id = e.id and d.doc_type_id = t.id) and not exists (select 1 from public.nex_doc_problems p where p.enrolment_id = e.id and p.doc_type_id = t.id);
  else   -- its own tick goes when the USI is no longer good
    delete from public.nex_enrolment_docs d using public.nex_enrolments e, public.nex_doc_types t where d.enrolment_id = e.id and d.doc_type_id = t.id and e.student_id = p_student and t.name = 'USI number' and d.created_by = 'Google Form';
    if why is not null then
      update public.nex_doc_problems p set note = why from public.nex_enrolments e, public.nex_doc_types t where p.enrolment_id = e.id and p.doc_type_id = t.id and e.student_id = p_student and t.name = 'USI number' and p.created_by = 'Google Form' and p.note is distinct from why;
      insert into public.nex_doc_problems(enrolment_id, doc_type_id, note, created_by)
      select e.id, t.id, why, 'Google Form' from public.nex_enrolments e join public.nex_qualifications q on q.id = e.qualification_id join public.nex_doc_types t on t.group_key = q.doc_group and t.name = 'USI number' and t.active
       where e.student_id = p_student and e.deleted_at is null
         and not exists (select 1 from public.nex_enrolment_docs d where d.enrolment_id = e.id and d.doc_type_id = t.id) and not exists (select 1 from public.nex_doc_problems p where p.enrolment_id = e.id and p.doc_type_id = t.id);
    end if;
  end if;
  perform set_config('request.jwt.claims', coalesce(old, ''), true);
  return case when good then 'good' when why is null then 'none' else 'problem' end;
end $function$;

/* a mistake here must never stop someone saving a student, an enrolment or a form */
create or replace function public.nex_usi_trg() returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare a text; b text; me uuid; x uuid; old_claims text := current_setting('request.jwt.claims', true);
begin
  begin
    if tg_table_name = 'nex_student_details' then
      me := new.student_id; b := public.nex_usi_norm(new.usi); if tg_op = 'UPDATE' then a := public.nex_usi_norm(old.usi); end if;
      if tg_op = 'UPDATE' and a is not distinct from b then return null; end if;
    elsif tg_table_name = 'nex_students' then me := new.id; select public.nex_usi_norm(usi) into b from public.nex_student_details where student_id = me;
    else me := new.student_id; end if;
    perform public.nex_usi_sync(me);
    for x in select d.student_id from public.nex_student_details d where d.usi is not null and public.nex_usi_norm(d.usi) in (a, b) and d.student_id <> me loop perform public.nex_usi_sync(x); end loop;   -- whoever shares it, or shared the old one
  exception when others then perform set_config('request.jwt.claims', coalesce(old_claims, ''), true); raise warning 'usi check: %', sqlerrm; end;
  return null;
end $function$;
revoke all on function public.nex_usi_sync(uuid), public.nex_usi_trg(), public.nex_usi_ok(text), public.nex_usi_norm(text) from public, anon, authenticated;
grant execute on function public.nex_usi_norm(text) to authenticated;   -- the index calls it when staff save details; it only tidies text

drop trigger if exists zz_usi_details on public.nex_student_details;
create trigger zz_usi_details after insert or update of usi on public.nex_student_details for each row execute function public.nex_usi_trg();
drop trigger if exists zz_usi_enrol on public.nex_enrolments;
create trigger zz_usi_enrol after insert or update of qualification_id on public.nex_enrolments for each row execute function public.nex_usi_trg();
drop trigger if exists zz_usi_form on public.nex_enrolment_form_rows;
create trigger zz_usi_form after insert or update of student_id, row_text on public.nex_enrolment_form_rows for each row when (new.student_id is not null) execute function public.nex_usi_trg();
drop trigger if exists zz_usi_student on public.nex_students;
create trigger zz_usi_student after update of deleted_at on public.nex_students for each row when (old.deleted_at is distinct from new.deleted_at) execute function public.nex_usi_trg();
commit;

-- BACKFILL: everyone who has a USI, or a form
-- select nex_usi_sync, count(*) from (select public.nex_usi_sync(id) from public.nex_students s where deleted_at is null and (exists (select 1 from public.nex_student_details d where d.student_id = s.id and d.usi is not null) or exists (select 1 from public.nex_enrolment_form_rows r where r.student_id = s.id))) z group by 1;
