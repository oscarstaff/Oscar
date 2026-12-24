-- APPLIED 24 Dec 2026 with Sanny's go-ahead. Safe to run again. Changes no rows by itself.
-- WHAT IT DOES: an enrolment form is linked to a student by email (main or second), then phone, and never by name. A form nobody matches waits (nex_enrolment_form_log.student_id null) and links by itself when a
--   student with that email or phone is added, or theirs is changed (nex_students_link_form).
-- WHY: 24 Dec 2026: 25 forms sat on another student with the same name, because the person who sent the form was added to Yatra later. Those were moved by hand the same day, in the database.
-- ROLLBACK: put back nex_enrolment_form_intake, nex_enrolment_form_link, nex_students_link_form and its trigger as they were, then drop nex_enrolment_form_who.
begin;
do $$ declare a text; b text; c text; begin
  if to_regprocedure('public.nex_enrolment_form_who(text,text,text)') is not null then return; end if;   -- run before
  select md5(prosrc) into a from pg_proc where oid = to_regprocedure('public.nex_enrolment_form_intake(text,jsonb,text)'); select md5(prosrc) into b from pg_proc where oid = to_regprocedure('public.nex_enrolment_form_link(uuid)'); select md5(prosrc) into c from pg_proc where oid = to_regprocedure('public.nex_students_link_form()');
  if a is distinct from '5688a5a9d0415d8281d59fd431496221' or b is distinct from '16b6946ffaf341c49fcb0ce4164e302c' or c is distinct from '2e731da75127407b266187b3419399bf' then
    if coalesce(current_setting('t.scratch', true), '') <> 'on' then raise exception 'These functions are not the versions this file was written from. Nothing was changed.'; end if; end if;
end $$;
-- who a form belongs to: an email on the form (main or sign-in) against a student's email or second email, then the phone. Never the name: two people can share one.
create or replace function public.nex_enrolment_form_who(p_email text, p_email2 text, p_phone text, out sid uuid, out how text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare e1 text := lower(nullif(btrim(coalesce(p_email, '')), '')); e2 text := lower(nullif(btrim(coalesce(p_email2, '')), '')); d9 text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 9);
begin
  if e1 is not null or e2 is not null then
    select s.id into sid from public.nex_students s where s.deleted_at is null and (lower(s.email) in (e1, e2) or lower(s.email2) in (e1, e2))
      order by coalesce(lower(s.email) = e1, false) desc, coalesce(lower(s.email2) = e1, false) desc, coalesce(lower(s.email) = e2, false) desc, s.created_at limit 1;
    if sid is not null then how := 'email'; return; end if;
  end if;
  if length(d9) >= 8 then
    select s.id into sid from public.nex_students s where s.deleted_at is null
      and (right(regexp_replace(coalesce(s.phone, ''), '\D', '', 'g'), 9) = d9 or right(regexp_replace(coalesce(s.phone2, ''), '\D', '', 'g'), 9) = d9) order by s.created_at limit 1;
    if sid is not null then how := 'phone'; end if;
  end if;
end $function$;
revoke all on function public.nex_enrolment_form_who(text, text, text) from public, anon, authenticated;
create or replace function public.nex_enrolment_form_intake(p_key text, p_fields jsonb, p_dedupe text default null::text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  nm text := nullif(regexp_replace(btrim(coalesce(p_fields->>'name','')), '\s+', ' ', 'g'), '');
  em text := lower(nullif(btrim(coalesce(p_fields->>'email','')), ''));
  em2 text := lower(nullif(btrim(coalesce(p_fields->>'email2','')), ''));
  ph text := nullif(btrim(coalesce(p_fields->>'phone','')), '');
  ql text := left(nullif(btrim(coalesce(p_fields->>'qualification','')), ''), 300);
  rw text := left(nullif(btrim(coalesce(p_fields->>'row','')), ''), 20000);
  sid uuid; how text; t int := 0; why text; lid uuid; sid0 uuid;
begin
  if p_key is null or not exists (select 1 from public.nex_intake_keys where key_hash = encode(sha256(convert_to(p_key,'utf8')),'hex')) then raise exception 'Not allowed'; end if;
  if p_dedupe is not null then
    select id, student_id into lid, sid0 from public.nex_enrolment_form_log where dedupe_key = p_dedupe;
    if lid is not null then
      update public.nex_enrolment_form_log set qualification = coalesce(qualification, ql) where id = lid;
      if rw is not null then
        insert into public.nex_enrolment_form_rows(log_id, student_id, row_text) values (lid, sid0, rw)
          on conflict (log_id) do update set row_text = excluded.row_text, student_id = coalesce(public.nex_enrolment_form_rows.student_id, excluded.student_id);
      end if;
      return jsonb_build_object('result','duplicate');
    end if;
  end if;
  select m.sid, m.how into sid, how from public.nex_enrolment_form_who(em, em2, ph) m;
  if sid is null then why := 'Nobody in Yatra has this email or phone yet. It links by itself when they are added.';
  else
    t := public.nex_tick_enrolment_form(sid);
    if t = 0 and not exists (select 1 from public.nex_enrolments where student_id = sid and deleted_at is null) then why := 'The student has no enrolment yet; it ticks when one is added'; end if;
  end if;
  insert into public.nex_enrolment_form_log(dedupe_key, name, email, phone, student_id, matched_by, ticked, reason, qualification)
    values (p_dedupe, nm, coalesce(em, em2), ph, sid, how, t, why, ql) returning id into lid;
  if rw is not null then insert into public.nex_enrolment_form_rows(log_id, student_id, row_text) values (lid, sid, rw); end if;
  -- fill the personal and sensitive details from the answers. A problem here must never stop the form being recorded.
  if sid is not null and rw is not null then
    begin perform public.nex_fill_details_from_form(sid, rw); exception when others then null; end;
  end if;
  return jsonb_build_object('result', case when sid is null then 'not_matched' when t > 0 then 'ticked' else 'already_or_no_enrolment' end, 'matched_by', how, 'ticked', t, 'reason', why);
end $function$;
create or replace function public.nex_enrolment_form_link(p_log uuid)
returns uuid language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare g public.nex_enrolment_form_log%rowtype; rw text; em2 text; sid uuid; how text;
begin
  select * into g from public.nex_enrolment_form_log where id = p_log and student_id is null;
  if not found then return null; end if;
  select row_text into rw from public.nex_enrolment_form_rows where log_id = p_log;
  em2 := lower(nullif(btrim((regexp_match(coalesce(rw, ''), '(?:^|\n)Email Address: ([^\n]+)'))[1]), ''));
  select m.sid, m.how into sid, how from public.nex_enrolment_form_who(g.email, em2, g.phone) m;
  if sid is null then return null; end if;
  update public.nex_enrolment_form_log set student_id = sid, matched_by = how || ' (later)', reason = null where id = p_log;
  update public.nex_enrolment_form_rows set student_id = sid where log_id = p_log and student_id is null;
  begin
    update public.nex_enrolment_form_log set ticked = public.nex_tick_enrolment_form(sid) where id = p_log;
  exception when others then null; end;
  if rw is not null then
    begin perform public.nex_fill_details_blanks(sid, rw); exception when others then null; end;
  end if;
  return sid;
end $function$;
create or replace function public.nex_students_link_form()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare l uuid; d9 text := right(regexp_replace(coalesce(new.phone, ''), '\D', '', 'g'), 9); d9b text := right(regexp_replace(coalesce(new.phone2, ''), '\D', '', 'g'), 9);
  e1 text := lower(nullif(btrim(coalesce(new.email, '')), '')); e2 text := lower(nullif(btrim(coalesce(new.email2, '')), ''));
begin
  if new.deleted_at is not null then return new; end if;
  for l in
    select g.id from public.nex_enrolment_form_log g left join public.nex_enrolment_form_rows r on r.log_id = g.id
    where g.student_id is null
      and (g.email in (e1, e2)
        or lower(btrim((regexp_match(coalesce(r.row_text, ''), '(?:^|\n)Email Address: ([^\n]+)'))[1])) in (e1, e2)
        or (length(d9) >= 8 and right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 9) = d9)
        or (length(d9b) >= 8 and right(regexp_replace(coalesce(g.phone, ''), '\D', '', 'g'), 9) = d9b))
    order by g.created_at
  loop
    begin perform public.nex_enrolment_form_link(l); exception when others then null; end;
  end loop;
  return new;
exception when others then return new;
end $function$;
drop trigger if exists t_nex_students_link_form on public.nex_students;
create trigger t_nex_students_link_form after insert or update of email, email2, phone, phone2, deleted_at on public.nex_students for each row execute function public.nex_students_link_form();
commit;
