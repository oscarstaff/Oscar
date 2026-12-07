-- NOT APPLIED - needs Sanny's go-ahead.
-- Yatra lock, step 4 of 4: the security-definer functions that Yatra calls from the browser skip row level security
-- (they run as their owner), so the table policies in step 3 do not cover them. This adds the same check as the first line of each:
--     if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;
-- Needs steps 1 to 3. Safe to run again: a function that already mentions yatra_lock_ok is skipped.
-- The function bodies are not in the repo, so this follows scripts/sql/yatra-admin-flag.sql step 5: read the live definition with
-- pg_get_functiondef, put the guard right after the first BEGIN of the body, and re-create it. Everything else about each function
-- (owner, security definer, search_path, arguments) is kept exactly as it is.
--
-- NOT guarded on purpose: trigger functions, nex_form_intake / nex_enrolment_form_intake (anonymous form intake), nex_can_act,
-- nex_view_only, nex_admin_ok, nex_team_ok, nex_mfa_*, yatra_session_state, yatra_lock_ok, yatra_lock_set_mode.
-- A function written in plain SQL (not plpgsql) has no BEGIN to put a line after; the script says so and leaves it. Read the NOTICE lines.
--
-- RUN IT AS ONE TRANSACTION and read the NOTICE lines before you commit. If a line says "could NOT update", the function is unchanged.

begin;

do $$
declare
  r record;
  def text;
  head text;
  body text;
  tag constant text := '$function$';
  pos int;
  guard constant text := E'\n  if not public.yatra_lock_ok() then raise exception ''Yatra is closed.'' using errcode = ''42501''; end if;';
  names constant text[] := array[
    'nex_get_details', 'nex_save_details', 'nex_mark_attendance', 'nex_queue_welcome', 'nex_verify_payment',
    'nex_verify_cash_handover', 'nex_lead_open', 'nex_wipe_student', 'nex_recalc_paid', 'nex_tick_enrolment_form',
    'nex_lead_fu_refresh', 'nex_placement_docs_gate'
  ];
begin
  for r in
    select p.oid, p.proname, p.prorettype, l.lanname, pg_get_function_identity_arguments(p.oid) as args
      from pg_proc p
      join pg_namespace s on s.oid = p.pronamespace
      join pg_language l on l.oid = p.prolang
     where s.nspname = 'public' and p.prokind = 'f' and p.proname = any (names)
     order by p.proname, p.oid
  loop
    if r.prorettype = 'trigger'::regtype then
      raise notice 'skipped %(%) (trigger function)', r.proname, r.args; continue;
    end if;
    if r.lanname <> 'plpgsql' then
      raise notice 'skipped %(%) (language %, no BEGIN to put the guard after: add it by hand)', r.proname, r.args, r.lanname; continue;
    end if;
    def := pg_get_functiondef(r.oid);
    if def like '%yatra_lock_ok%' then
      raise notice 'already guarded %(%)', r.proname, r.args; continue;
    end if;
    pos := position(tag in def);
    if pos = 0 then
      raise notice 'could NOT update %(%) (unexpected definition layout)', r.proname, r.args; continue;
    end if;
    head := substr(def, 1, pos + length(tag) - 1);          -- everything up to and including the opening $function$
    body := substr(def, pos + length(tag));
    if body !~* '\mbegin\M' then
      raise notice 'could NOT update %(%) (no BEGIN found)', r.proname, r.args; continue;
    end if;
    body := regexp_replace(body, '\mbegin\M', 'BEGIN' || guard, 'i');   -- first BEGIN only (no g flag)
    begin
      execute head || body;
      raise notice 'guarded %(%)', r.proname, r.args;
    exception when others then
      raise notice 'could NOT update %(%): %', r.proname, r.args, sqlerrm;
    end;
  end loop;
end $$;

-- Which of the twelve are guarded now, and which names were not found at all:
select n.name, coalesce(string_agg(pg_get_function_identity_arguments(p.oid) || case when pg_get_functiondef(p.oid) like '%yatra_lock_ok%' then '  GUARDED' else '  NOT guarded' end, '; '), 'NOT FOUND') as state
  from unnest(array['nex_get_details','nex_save_details','nex_mark_attendance','nex_queue_welcome','nex_verify_payment','nex_verify_cash_handover',
                    'nex_lead_open','nex_wipe_student','nex_recalc_paid','nex_tick_enrolment_form','nex_lead_fu_refresh','nex_placement_docs_gate']) as n(name)
  left join pg_proc p on p.proname = n.name and p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
 group by n.name order by n.name;

commit;

-- OTHER callable security-definer functions you may want to guard the same way (review by hand; not in the list above):
--   select p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace
--    where s.nspname = 'public' and p.prokind = 'f' and p.prosecdef and p.proname like 'nex\_%'
--      and p.prosrc not like '%yatra_lock_ok%' and p.prosrc not like '%nex_open%' order by 1;
-- (prosrc is the body text only. A function that calls nex_open() is already covered once yatra-lock-5-nex-open.sql is applied.)

-- ROLLBACK: re-create a function without the line. For each guarded function, read its definition, remove the line
--   "if not public.yatra_lock_ok() then raise exception 'Yatra is closed.' using errcode = '42501'; end if;"
-- and run it again. (Or do nothing: while mode is off or warn, the guard always passes.)
