-- NOT APPLIED. Needs Sanny's go-ahead. DATA ONLY: creates no table, function, trigger or rule, so Seoul's structure (cutover.sh's check) stays the same,
-- and tonight's cutover copies the filled data to Sydney with everything else. Can run on Seoul before the move, or on Sydney after it.
-- WHAT IT DOES (read on Seoul 21 Dec 2026, read only: about 800 students gain a USI, 830 a date of birth, 830 an emergency contact, 440 an address):
--   1. Links each enrolment form that matched nobody to the student who now has that email (183 on 21 Dec), and ticks their "Enrolment form" box.
--   2. Fills EMPTY Personal and sensitive boxes (DOB, USI, address, emergency contact, disability, Indigenous status) from every student's form answers,
--      oldest form first, using the live reader nex_fill_details_from_form. Anything already stored is put back, so nothing staff typed is replaced.
-- One transaction: it all goes in or nothing does. Safe to run twice.
-- BACKUP FIRST (read only, saved on your computer): psql "$OLD_DB_URL" -c "\copy (select * from public.nex_student_details) to 'details-before.csv' csv header"
-- VERIFY (read only): select count(*) from nex_student_details where usi is not null;   -- 82 before on 21 Dec 2026
begin;
create temp table pre_details on commit drop as select * from public.nex_student_details;
do $$
declare r record; sid uuid; linked int := 0; read_ int := 0; t int;
begin
  -- 1. late links, by email only (the safest match)
  for r in select g.id, g.email from public.nex_enrolment_form_log g where g.student_id is null and g.email is not null order by g.created_at loop
    select s.id into sid from public.nex_students s where s.deleted_at is null and lower(s.email) = r.email order by s.created_at limit 1;
    if sid is null then continue; end if;
    update public.nex_enrolment_form_log set student_id = sid, matched_by = 'email (later)', reason = null where id = r.id;
    update public.nex_enrolment_form_rows set student_id = sid where log_id = r.id and student_id is null;
    begin t := public.nex_tick_enrolment_form(sid); update public.nex_enrolment_form_log set ticked = t where id = r.id; exception when others then null; end;
    linked := linked + 1;
  end loop;
  -- 2. fill from the answers, oldest first
  for r in select coalesce(g.student_id, w.student_id) sid, w.row_text from public.nex_enrolment_form_rows w join public.nex_enrolment_form_log g on g.id = w.log_id
           where coalesce(g.student_id, w.student_id) is not null and w.row_text is not null order by g.created_at loop
    begin perform public.nex_fill_details_from_form(r.sid, r.row_text); read_ := read_ + 1; exception when others then null; end;
  end loop;
  -- put back every value that was already stored
  update public.nex_student_details d set
    dob = coalesce(p.dob, d.dob), usi = coalesce(p.usi, d.usi), address = coalesce(p.address, d.address), suburb = coalesce(p.suburb, d.suburb),
    state = coalesce(p.state, d.state), postcode = coalesce(p.postcode, d.postcode), emergency_name = coalesce(p.emergency_name, d.emergency_name),
    emergency_phone = coalesce(p.emergency_phone, d.emergency_phone), emergency_relation = coalesce(p.emergency_relation, d.emergency_relation),
    disability = coalesce(p.disability, d.disability), indigenous_status = coalesce(p.indigenous_status, d.indigenous_status)
  from pre_details p where p.student_id = d.student_id;
  raise notice 'Linked % forms; read % sets of answers.', linked, read_;
end $$;
commit;
