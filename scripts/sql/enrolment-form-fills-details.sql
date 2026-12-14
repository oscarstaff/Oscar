-- NOT APPLIED. Needs Sanny's go-ahead; run between 19:30 and 8:00 Sydney (the guard refuses otherwise). Safe to run twice. Each part is its own transaction.
-- WHAT IT DOES: when the enrolment Google Form is submitted (scripts/enrolment-form-sync.gs -> nex_enrolment_form_intake), the answers also fill the student's
-- "Personal and sensitive details" (nex_student_details): date of birth, USI, address (+ state, postcode, suburb when they can be read), emergency contact name / phone /
-- relationship, disability, Indigenous status. New submissions only; no backfill (Sanny's choice, 13 Dec 2026).
-- RULES (Sanny's choices):  a form answer OVERWRITES what is stored; a blank or unreadable answer never clears or changes a stored value.
--   Date of birth is read as DD/MM/YYYY (or YYYY-MM-DD) and must be between 1900 and today. USI must be 10 letters/digits (spaces removed, upper case).
--   Address: the whole answer is kept as the street address; when it ends "..., Suburb NSW 2217" the suburb is split out; state and postcode are read from the end when present.
--   Only a student who was matched (email, then mobile, then exact name) is filled. A failure here never stops the form from being recorded.
-- No Apps Script change: the script already sends the answers as "Heading: value" lines.
-- ROLLBACK: put the intake function back without the marked block (get the previous body with the PREFLIGHT query), then:  drop function public.nex_fill_details_from_form(uuid, text);
-- PREFLIGHT (read only, saved before running): select pg_get_functiondef('public.nex_enrolment_form_intake(text,jsonb,text)'::regprocedure);
-- VERIFY (read only): select prosrc like '%nex_fill_details_from_form%' from pg_proc where proname = 'nex_enrolment_form_intake';   -- true
--   then ask a student (or a test row) to submit; select count(*) from nex_student_details where updated_at > now() - interval '1 hour';

-- =====================================================================================================================================================
-- STEP 1. The helper. Only the intake function (same owner) can run it: nobody signed in can call it.
-- =====================================================================================================================================================
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
end $$;

create or replace function public.nex_fill_details_from_form(p_student uuid, p_row text)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $fn$
declare
  ln text; h text; v text; m text[];
  f_dob date; f_usi text; f_addr text; f_sub text; f_st text; f_pc text; f_en text; f_ep text; f_er text; f_dis text; f_ind text;
begin
  if p_student is null or p_row is null then return; end if;
  foreach ln in array regexp_split_to_array(p_row, E'\n') loop
    if position(': ' in ln) = 0 then continue; end if;
    h := lower(btrim(split_part(ln, ': ', 1)));
    v := nullif(btrim(substr(ln, position(': ' in ln) + 2)), '');
    if v is null then continue; end if;
    if h ~ '^date of birth' then
      begin
        if v ~ '^\d{1,2}/\d{1,2}/\d{4}$' then f_dob := to_date(v, 'DD/MM/YYYY');
        elsif v ~ '^\d{4}-\d{2}-\d{2}' then f_dob := left(v, 10)::date; end if;
        if f_dob < date '1900-01-01' or f_dob > current_date then f_dob := null; end if;
      exception when others then f_dob := null; end;
    elsif h ~ '^usi' then
      v := upper(regexp_replace(v, '\s', '', 'g'));
      if v ~ '^[A-Z0-9]{10}$' then f_usi := v; end if;
    elsif h ~ '^residential address' then
      f_addr := left(v, 300);
      m := regexp_match(v, '^(.*),\s*([A-Za-z][A-Za-z .''-]*?)[,\s]+(NSW|VIC|QLD|SA|WA|TAS|NT|ACT)[,\s]+(\d{4})(?:[,\s]+Australia)?\s*$', 'i');
      if m is not null then
        f_addr := left(btrim(m[1]), 300); f_sub := left(btrim(m[2]), 100); f_st := upper(m[3]); f_pc := m[4];
      else
        m := regexp_match(v, '[,\s](NSW|VIC|QLD|SA|WA|TAS|NT|ACT)[,\s]+(\d{4})(?:[,\s]+Australia)?\s*$', 'i');
        if m is not null then f_st := upper(m[1]); f_pc := m[2]; end if;
      end if;
    elsif h ~ '^indigenous' then f_ind := left(v, 200);
    elsif h ~ 'disability' then f_dis := left(v, 200);
    elsif h ~ 'emergency contact.*full name' then f_en := left(v, 200);
    elsif h ~ 'emergency contact.*(number|phone)' then f_ep := left(v, 50);
    elsif h ~ 'emergency contact.*relationship' then f_er := left(v, 100);
    end if;
  end loop;
  if f_dob is null and f_usi is null and f_addr is null and f_en is null and f_ep is null and f_er is null and f_dis is null and f_ind is null then return; end if;
  insert into public.nex_student_details as d (student_id, dob, usi, address, suburb, state, postcode, emergency_name, emergency_phone, emergency_relation, disability, indigenous_status)
  values (p_student, f_dob, f_usi, f_addr, f_sub, f_st, f_pc, f_en, f_ep, f_er, f_dis, f_ind)
  on conflict (student_id) do update set
    dob = coalesce(excluded.dob, d.dob), usi = coalesce(excluded.usi, d.usi), address = coalesce(excluded.address, d.address),
    suburb = coalesce(excluded.suburb, d.suburb), state = coalesce(excluded.state, d.state), postcode = coalesce(excluded.postcode, d.postcode),
    emergency_name = coalesce(excluded.emergency_name, d.emergency_name), emergency_phone = coalesce(excluded.emergency_phone, d.emergency_phone),
    emergency_relation = coalesce(excluded.emergency_relation, d.emergency_relation), disability = coalesce(excluded.disability, d.disability),
    indigenous_status = coalesce(excluded.indigenous_status, d.indigenous_status);
end $fn$;
revoke all on function public.nex_fill_details_from_form(uuid, text) from public, anon, authenticated;
commit;

-- =====================================================================================================================================================
-- STEP 2. The intake function: the live body (read 13 Dec 2026) plus ONE block, marked  -- ADDED.
-- =====================================================================================================================================================
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
  if to_regprocedure('public.nex_fill_details_from_form(uuid,text)') is null then raise exception 'Run step 1 first.'; end if;
end $$;

CREATE OR REPLACE FUNCTION public.nex_enrolment_form_intake(p_key text, p_fields jsonb, p_dedupe text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  nm text := nullif(regexp_replace(btrim(coalesce(p_fields->>'name','')), '\s+', ' ', 'g'), '');
  em text := lower(nullif(btrim(coalesce(p_fields->>'email','')), ''));
  em2 text := lower(nullif(btrim(coalesce(p_fields->>'email2','')), ''));
  ph text := nullif(btrim(coalesce(p_fields->>'phone','')), '');
  ql text := left(nullif(btrim(coalesce(p_fields->>'qualification','')), ''), 300);
  rw text := left(nullif(btrim(coalesce(p_fields->>'row','')), ''), 20000);
  d9 text; sid uuid; how text; n int; t int := 0; why text; lid uuid; sid0 uuid;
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
  d9 := right(regexp_replace(coalesce(ph,''), '\D', '', 'g'), 9); if length(d9) < 8 then d9 := null; end if;
  if em is not null or em2 is not null then
    select id into sid from public.nex_students where deleted_at is null and lower(email) in (coalesce(em,''), coalesce(em2,'')) order by (lower(email) = coalesce(em,'')) desc, created_at limit 1;
    if sid is not null then how := 'email'; end if;
  end if;
  if sid is null and d9 is not null then
    select id into sid from public.nex_students where deleted_at is null
      and (right(regexp_replace(coalesce(phone,''), '\D', '', 'g'), 9) = d9 or right(regexp_replace(coalesce(phone2,''), '\D', '', 'g'), 9) = d9) order by created_at limit 1;
    if sid is not null then how := 'phone'; end if;
  end if;
  if sid is null and nm is not null then
    select count(*) into n from public.nex_students where deleted_at is null and lower(btrim(first_name || ' ' || coalesce(last_name,''))) = lower(nm);
    if n = 1 then select id into sid from public.nex_students where deleted_at is null and lower(btrim(first_name || ' ' || coalesce(last_name,''))) = lower(nm); how := 'name'; end if;
  end if;
  if sid is null then why := 'No student matched the name or email on the form';
  else
    t := public.nex_tick_enrolment_form(sid);
    if t = 0 and not exists (select 1 from public.nex_enrolments where student_id = sid and deleted_at is null) then why := 'The student has no enrolment yet; it ticks when one is added'; end if;
  end if;
  insert into public.nex_enrolment_form_log(dedupe_key, name, email, phone, student_id, matched_by, ticked, reason, qualification)
    values (p_dedupe, nm, coalesce(em, em2), ph, sid, how, t, why, ql) returning id into lid;
  if rw is not null then insert into public.nex_enrolment_form_rows(log_id, student_id, row_text) values (lid, sid, rw); end if;
  -- ADDED: fill the personal and sensitive details from the answers. A problem here must never stop the form being recorded.
  if sid is not null and rw is not null then
    begin perform public.nex_fill_details_from_form(sid, rw); exception when others then null; end;
  end if;
  return jsonb_build_object('result', case when sid is null then 'not_matched' when t > 0 then 'ticked' else 'already_or_no_enrolment' end, 'matched_by', how, 'ticked', t, 'reason', why);
end $function$;
commit;
