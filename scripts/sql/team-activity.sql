-- NOT APPLIED. Do NOT run on Seoul (jcfgldqrdbfkgbixszds): the Sydney move checks that Seoul's structure still matches Sydney's.
-- Apply on Sydney (kokvtrlhdbxwtbcppzuo) after the move, once Sanny says go. Safe to run twice. One transaction. Read-only for the data: it adds one index and two functions.
--
-- TEAM ACTIVITY on the Overview (pl-teamact.js, card "What the team has been up to").
--   nex_team_activity(p_team text default null, p_days int default 7, p_limit int default 40) returns jsonb:
--     { scope: 'team' | 'all' | 'me', team: text|null, teams: [..] (admins only), people: [{who, team, today, week, last_at}], items: [{at, who, team, kind, detail, student_id, student, n}] }
--   WHO SEES WHAT (decided in the database, never in the page):
--     - Yatra admins and hub admins (is_current_user_yatra_admin()): everyone, or one team when p_team is given.
--     - Everyone else: the people of THEIR OWN team (staff_credentials.team, matched trimmed and lower case). p_team is ignored.
--     - Someone with no team set: only their own activity.
--     - nex_open() is required (Yatra access, second step, opening-hours lock), the same check the tables use.
--   WHERE IT COMES FROM (nothing new is recorded):
--     - nex_audit, the change history every Yatra save already writes by trigger (nex_audit_row). Rows with no staff name (imports by key, database rules, cron) are left out.
--       nex_student_details (personal details) is never read here.
--     - nex_followups: follow-ups marked done (done_by, done_at) and follow-ups added by hand (created_by, not the automatic lead cycle).
--     - nex_student_notes (notes), call_log (calls linked to a student only, like the opening-hours lock rule), nex_email_log (emails sent from Yatra).
--   WHAT IT SHOWS: a kind of action (lead added, stage changed, payment recorded ...), the student's name, who, when. Never an amount, a contact detail or a note's text.
--   ONE SAVE, ONE LINE: rows of the same person, student and kind within two minutes are one line (n = how many). Within two minutes, for the same person and student, a new lead's
--     enrolment is folded into "added a lead", the follow-up a follow-up email closes into the email, and the stage change a processing step or a placement makes into that step.
--   ONLY STAFF: a name that is not in staff_credentials (the automatic "Nex (...)" names, database rules) is never shown.
--   BULK: more than 5 lines of the same person and kind in the same minute (an import, a bulk edit) become one line with no student and n = the count.
--
-- ROLLBACK: drop function if exists public.nex_team_activity(text, int, int); drop function if exists public.nex_activity_kind(text, text, jsonb, jsonb); drop index if exists public.nex_audit_by_time_idx;

begin;

-- the feed reads the newest rows that carry a staff name; nex_audit had only (table_name, row_id, changed_at)
create index if not exists nex_audit_by_time_idx on public.nex_audit (changed_at desc) where changed_by is not null;

-- one audit row -> {kind, detail}; null = not shown on the card
create or replace function public.nex_activity_kind(t text, act text, o jsonb, n jsonb)
returns text[]
language sql immutable
set search_path = public, pg_temp
as $$
  select case
    when t = 'nex_students' and act = 'INSERT' then array['lead_added', null]
    when t = 'nex_students' and act = 'UPDATE' and o->>'deleted_at' is null and n->>'deleted_at' is not null then array['archived', null]
    when t = 'nex_students' and act = 'UPDATE' then array['record_updated', null]
    when t = 'nex_students' and act = 'DELETE' then array['record_deleted', null]
    when t = 'nex_enrolments' and act = 'INSERT' then array['enrolment_added', null]
    when t = 'nex_enrolments' and act = 'UPDATE' and o->'stage' is distinct from n->'stage' then array['stage', n->>'stage']
    when t = 'nex_enrolments' and act = 'UPDATE' and o->'placement_status' is distinct from n->'placement_status' then array['placement_status', n->>'placement_status']
    when t = 'nex_enrolments' and act = 'UPDATE' and o->'fee' is distinct from n->'fee' then array['fee', null]
    when t = 'nex_enrolments' and act = 'UPDATE' then array['enrolment_updated', null]
    when t = 'nex_payments' and act = 'INSERT' then array['payment_added', null]
    when t = 'nex_payments' and act = 'UPDATE' and o->'verify_status' is distinct from n->'verify_status' then array['payment_verified', n->>'verify_status']
    when t = 'nex_payments' and act = 'UPDATE' and o->'handover_status' is distinct from n->'handover_status' then array['cash_checked', n->>'handover_status']
    when t = 'nex_payments' and act = 'UPDATE' and o->>'voided_at' is null and n->>'voided_at' is not null then array['payment_voided', null]
    when t = 'nex_payments' and act = 'UPDATE' and (o->'student_id' is distinct from n->'student_id' or o->'enrolment_id' is distinct from n->'enrolment_id') then array['payment_linked', null]
    when t = 'nex_payments' and act = 'DELETE' then array['payment_deleted', null]
    when t = 'nex_payment_queue' and act = 'UPDATE' and o->'processing_step' is distinct from n->'processing_step' then array['processing', n->>'processing_step']
    when t = 'nex_payment_queue' and act = 'UPDATE' and o->'queue_status' is distinct from n->'queue_status' then array['queue', n->>'queue_status']
    when t = 'nex_enrolment_docs' and act = 'INSERT' then array['doc_added', null]
    when t = 'nex_enrolment_docs' and act = 'DELETE' then array['doc_removed', null]
    when t = 'nex_class_bookings' and act = 'INSERT' then array['class_booked', null]
    when t = 'nex_class_bookings' and act = 'UPDATE' and o->'status' is distinct from n->'status' then array['attendance', n->>'status']
    when t = 'nex_class_bookings' and act = 'UPDATE' and o->'placement_plan' is distinct from n->'placement_plan' then array['placement_plan', n->>'placement_plan']
    when t = 'nex_class_bookings' and act = 'DELETE' then array['booking_removed', null]
    when t = 'nex_class_sessions' and act = 'INSERT' then array['class_day', null]
    when t = 'nex_placements' and act = 'INSERT' then array['placed', null]
    when t = 'nex_placements' and act = 'UPDATE' then array['placement_updated', null]
    when t = 'nex_placement_requests' and act = 'INSERT' then array['placement_request', null]
    when t = 'nex_placement_doc_mail' and act = 'INSERT' then array['placement_mail', null]
    when t = 'nex_class_confirm_mail' and act = 'INSERT' then array['class_mail', null]
    when t in ('nex_batches', 'nex_batch_facilities') then array['batch', null]
    when t in ('nex_logbook_receipts', 'nex_logbook_handouts') and act = 'INSERT' then array['logbook', null]
    else null
  end
$$;
revoke all on function public.nex_activity_kind(text, text, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.nex_team_activity(p_team text default null, p_days int default 7, p_limit int default 40)
returns jsonb
language plpgsql stable security definer
set search_path = public, pg_temp
as $$
declare
  v_me    text := public.current_staff_name();
  v_admin boolean := coalesce(public.is_current_user_yatra_admin(), false);
  v_mine  text;
  v_team  text;
  v_scope text;
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 7), 1), 31));
  v_lim   int := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_today timestamptz := ((now() at time zone 'Australia/Sydney')::date)::timestamp at time zone 'Australia/Sydney';
  v_out   jsonb;
begin
  if auth.uid() is null or v_me is null or not coalesce(public.nex_open(), false) then
    raise exception 'You don''t have access to team activity.' using errcode = '42501';
  end if;
  select nullif(lower(trim(c.team)), '') into v_mine from public.staff_credentials c where c.staff_name = v_me limit 1;
  if v_admin then
    v_team := nullif(lower(trim(p_team)), '');
    v_scope := case when v_team is null then 'all' else 'team' end;
  else
    v_team := v_mine;                                   -- never the browser's choice
    v_scope := case when v_team is null then 'me' else 'team' end;
  end if;

  with people as (                                      -- whose activity this caller may see
    select c.staff_name as who, nullif(trim(c.team), '') as team
      from public.staff_credentials c
     where (v_scope = 'all')                            -- 'all' = every staff member; a name that is not staff (automatic rules) never shows
        or (v_scope = 'team' and lower(trim(c.team)) = v_team)
        or (v_scope = 'me' and c.staff_name = v_me)
  ),
  raw as (
    select a.changed_at as at, a.changed_by as who, k[1] as kind, k[2] as detail,
           coalesce(
             case when coalesce(a.new_row->>'student_id', a.old_row->>'student_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  then coalesce(a.new_row->>'student_id', a.old_row->>'student_id')::uuid end,
             case when a.table_name = 'nex_students' and a.row_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then a.row_id::uuid end,
             (select e.student_id from public.nex_enrolments e
               where coalesce(a.new_row->>'enrolment_id', a.old_row->>'enrolment_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 and e.id = coalesce(a.new_row->>'enrolment_id', a.old_row->>'enrolment_id')::uuid)
           ) as sid
      from public.nex_audit a
      cross join lateral (select public.nex_activity_kind(a.table_name, a.action, a.old_row, a.new_row) as k) x
     where a.changed_at >= v_since
       and a.changed_by is not null
       and a.table_name <> 'nex_student_details'
       and x.k is not null
       and a.changed_by in (select who from people)
    union all
    select f.done_at, f.done_by, 'followup_done', f.kind || coalesce(':' || f.step, ''), f.student_id
      from public.nex_followups f
     where f.done_at >= v_since and f.done_by is not null and f.done_by in (select who from people)
    union all
    select f.created_at, f.created_by, 'followup_added', f.kind, f.student_id
      from public.nex_followups f
     where f.created_at >= v_since and f.created_by is not null and coalesce(f.kind, '') <> 'lead_cycle'
       and f.created_by in (select who from people)
    union all
    select n.created_at, n.created_by, 'note', null, n.student_id
      from public.nex_student_notes n
     where n.created_at >= v_since and n.created_by is not null and n.created_by in (select who from people)
    union all
    select c.created_at, c.logged_by, 'call', null, c.student_id
      from public.call_log c
     where c.created_at >= v_since and c.logged_by is not null and c.student_id is not null and c.deleted_at is null
       and c.logged_by in (select who from people)
    union all
    select m.sent_at, m.sent_by, 'email', m.kind || coalesce(':' || m.step, ''), m.student_id
      from public.nex_email_log m
     where m.sent_at >= v_since and m.sent_by is not null and m.sent_by in (select who from people)
  ),
  -- one save often writes two kinds of row: the second is part of the first (a new lead's enrolment, the follow-up an email closes, the stage a processing or placement step moves)
  r1 as (
    select r.* from raw r
     where not exists (
       select 1 from raw l
         join (values ('lead_added', 'enrolment_added'), ('email', 'followup_done'), ('processing', 'stage'), ('placed', 'stage')) f(keep, gone) on f.keep = l.kind
        where f.gone = r.kind and l.who = r.who and l.sid = r.sid and abs(extract(epoch from l.at - r.at)) <= 120)
  ),
  -- one save, one line
  r2 as (
    select max(at) as at, who, kind, max(detail) as detail, sid, count(*)::int as n
      from r1
     group by who, kind, sid, floor(extract(epoch from at) / 120)
  ),
  -- bulk work: more than 5 lines of the same person and kind in one minute become one line
  r3 as (
    select r2.*, count(*) over (partition by who, kind, date_trunc('minute', at)) as burst from r2
  ),
  lines as (
    select at, who, kind, detail, sid, n from r3 where burst <= 5
    union all
    select max(at), who, kind, null, null::uuid, sum(n)::int from r3 where burst > 5 group by who, kind, date_trunc('minute', at)
  ),
  feed as (
    select l.*, nullif(trim(c.team), '') as team,
           case when s.id is not null and s.deleted_at is null then nullif(trim(coalesce(s.first_name, '') || ' ' || coalesce(s.last_name, '')), '') end as student
      from lines l
      left join public.staff_credentials c on c.staff_name = l.who
      left join public.nex_students s on s.id = l.sid
     order by l.at desc
     limit v_lim
  ),
  ppl as (
    select l.who, max(nullif(trim(c.team), '')) as team,
           sum(case when l.at >= v_today then l.n else 0 end)::int as today,
           sum(l.n)::int as week, max(l.at) as last_at
      from lines l left join public.staff_credentials c on c.staff_name = l.who
     group by l.who
  )
  select jsonb_build_object(
    'scope', v_scope,
    'team', case when v_scope = 'team' then (select max(team) from people) end,
    'days', least(greatest(coalesce(p_days, 7), 1), 31),
    'teams', case when v_admin then (select coalesce(jsonb_agg(distinct nullif(trim(team), '') order by nullif(trim(team), '')) filter (where nullif(trim(team), '') is not null), '[]'::jsonb) from public.staff_credentials) end,
    'people', coalesce((select jsonb_agg(jsonb_build_object('who', who, 'team', team, 'today', today, 'week', week, 'last_at', last_at) order by last_at desc) from ppl), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(jsonb_build_object('at', at, 'who', who, 'team', team, 'kind', kind, 'detail', detail, 'student_id', case when student is not null then sid end, 'student', student, 'n', n) order by at desc) from feed), '[]'::jsonb)
  ) into v_out;
  return v_out;
end $$;

revoke all on function public.nex_team_activity(text, int, int) from public, anon;
grant execute on function public.nex_team_activity(text, int, int) to authenticated;

commit;

-- VERIFY (as a signed-in staff member, not the SQL editor, which has no auth.uid() and is refused):
--   select public.nex_team_activity();                    -- your team (admins: everyone)
--   select public.nex_team_activity('Processing');        -- admins: one team; others: still their own team
