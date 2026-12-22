"""Cases for scripts/sql/followup-per-enrolment.sql, run by run-followup-enrolment.sh on a throwaway Postgres. Fake names only."""
import hashlib, os, re, shlex, subprocess, sys, time

PSQL = shlex.split(os.environ["PT_PSQL"]) + ["-X", "-At"]
DIR, SQL = os.environ["PT_DIR"], os.environ["PT_SQL"]
STAFF = "select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false) \\g /dev/null\nset role authenticated;\n"
AIN, C3, C4, FA, MH = ["'a0000000-0000-0000-0000-00000000000%d'" % n for n in (1, 3, 4, 5, 6)]
passed = 0


def run(sql, staff=False, role=None):
    pre = STAFF if staff else ("set role %s;\n" % role if role else "")
    r = subprocess.run(PSQL, input=pre + sql + "\n", capture_output=True, text=True)
    return r.returncode == 0, r.stdout.strip(), r.stderr.strip()


def su(sql):
    s, o, e = run(sql)
    if not s:
        raise SystemExit("SQL FAILED: " + e + "\n" + sql)
    return o


def st(sql):
    s, o, e = run(sql, staff=True)
    if not s:
        raise SystemExit("STAFF SQL FAILED: " + e + "\n" + sql)
    return o


def ok(name, got, want=True):
    global passed
    if got != want:
        print("FAIL %s: got %r, wanted %r" % (name, got, want))
        sys.exit(1)
    passed += 1
    print("ok  " + name)


def runfile(name):
    r = subprocess.run(PSQL + ["-f", os.path.join(DIR, name)], capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(name + " FAILED: " + r.stderr)
    return r.stdout


def day(n): return "((now() at time zone 'Australia/Sydney')::date + (%d))" % n
def student(contact=0, made=0): return su("insert into nex_students (first_name, first_contact_on, created_at) values ('Test', %s, now() + interval '%d days') returning id" % (day(contact), made))
def enrol(s, q="null", on=0, stage="'checklist_sent'", runner=None): return (runner or st)("insert into nex_enrolments (student_id, qualification_id, stage, enrolled_on) values ('%s', %s, %s, %s) returning id" % (s, q, stage, day(on) if on is not None else "null"))
def pay(s, amount, e=None, on=0, status="confirmed"): return su("insert into nex_payments (student_id, enrolment_id, amount, paid_on, verify_status) values ('%s', %s, %s, %s, '%s') returning id" % (s, "'%s'" % e if e else "null", amount, day(on) if on is not None else "null", status))
def pfu(s, e, step=4, cycle=1): return su("insert into nex_followups (student_id, enrolment_id, kind, step, cycle, note, due_at) values ('%s', %s, 'lead_cycle', %d, %d, '%dth follow-up: Payment - balance', now()) returning id" % (s, "'%s'" % e if e else "null", step, cycle, step))
def stage(e, g): st("update nex_enrolments set stage = '%s' where id = '%s'" % (g, e))
def ret(e): return st("select (r->>'ok') || ' ' || (r->>'reason') from (select nex_return_lead('%s') r) x" % e)
def redate(e, n): st("update nex_enrolments set enrolled_on = %s where id = '%s'" % (day(n), e))
def book(s, e=None, status="booked", made=0): return st("insert into nex_class_bookings (student_id, enrolment_id, status, created_at) values ('%s', %s, '%s', now() + interval '%d days') returning id" % (s, "'%s'" % e if e else "null", status, made))
def old_set(s, on, cycle=1, done=0, e=None):
    """a set of 3 steps as the old functions made it, counted from day `on`, with the first `done` steps finished by staff"""
    su("""insert into nex_followups (student_id, enrolment_id, due_at, note, assigned_to, kind, step, cycle, created_by, created_at, done_at, done_by)
          select '%s', %s, ((%s + n * 2)::timestamp + time '09:00') at time zone 'Australia/Sydney', 'x', 'Old Staff', 'lead_cycle', n, %d, 'Old Staff', now() + interval '%d days',
                 case when n <= %d then now() end, case when n <= %d then 'Old Staff' end from generate_series(1, 3) n""" % (s, "'%s'" % e if e else "null", day(on), cycle, on, done, done))
def steps(e): return su("select coalesce(string_agg(cycle || '.' || step || case when done_at is null then 'o' else 'x' end, ' ' order by cycle, step), '') from nex_followups where enrolment_id = '%s' and kind = 'lead_cycle'" % e)
def loose(s): return int(su("select count(*) from nex_followups where student_id = '%s' and enrolment_id is null and kind = 'lead_cycle'" % s))
def by(e): return su("select coalesce(string_agg(distinct done_by, ','), '') from nex_followups where enrolment_id = '%s' and done_at is not null" % e)
def due(e, step=1): return su("select (due_at at time zone 'Australia/Sydney')::date - %s from nex_followups where enrolment_id = '%s' and step = %d order by cycle desc limit 1" % (day(0), e, step))
def flags(s): return su("select paid_total::int || ' ' || relead || ' ' || on_leads from nex_student_paid where student_id = '%s'" % s)
def back(s): return su("select relead_at is not null from nex_students where id = '%s'" % s) == "t"
def summary(s): return su("select coalesce((select coalesce(step::text, '-') || '/' || open_count || '/' || total_count from nex_lead_followup where student_id = '%s'), 'none')" % s)


FUNCS = ["nex_enrolment_new_cycle", "nex_start_lead_cycle", "nex_done_followup", "nex_lead_fu_refresh", "nex_close_cycle_on_docs", "nex_recalc_paid"]
def snapshot(): return su("select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') ' || p.prosecdef || ' ' || coalesce(p.proconfig::text, '') || ' ' || (select string_agg(a::text, ',' order by a::text) from unnest(p.proacl) a) || ' ' || md5(p.prosrc) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in (%s) order by 1" % ",".join("'%s'" % f for f in FUNCS + ["nex_lead_open"]))
def acl(): return su("select string_agg(p.proname || ':' || r, ' ' order by p.proname, r) from pg_proc p cross join unnest(array['anon','authenticated','service_role']) r where p.pronamespace = 'public'::regnamespace and p.proname like 'nex\\_%' and p.proname not in ('nex_open','nex_ordinal','nex_can_act','nex_placement_min_paid','nex_enrolment_no_repeat') and r <> 'service_role' and has_function_privilege(r, p.oid, 'execute')")


# ---------- today's functions, taken from the files that hold them ----------
def body(text, name, which=0):
    m = list(re.finditer(r"create or replace function public\." + name + r"\(.*?as (\$\w*\$)(.*?)\1;", text, re.S | re.I))[which]
    return m.group(0), m.group(2)
read = lambda f: open(os.path.join(SQL, f)).read()
rollback, cyc = read("followup-per-enrolment-rollback.sql"), read("followup-cycle-from-enrolment-date.sql")
ok("the rollback puts back the exact live text: nex_enrolment_new_cycle", body(rollback, FUNCS[0]), body(read("followup-cycle-date-bounds.sql"), FUNCS[0]))
for f in FUNCS[1:4]:
    ok("the rollback puts back the exact live text: " + f, body(rollback, f), body(cyc, f))
lead_open = body(read("yatra-lock-5-nex-open.sql"), "nex_lead_open")
ok("nex_lead_open is the live one", hashlib.md5(re.sub(r"\s", "", lead_open[1]).encode()).hexdigest(), "9e99f206d7e4071ce14c221237f04f03")
runfile("followup_enrolment_stub.sql")
su(lead_open[0] + "\n" + "\n".join(body(rollback, f)[0] for f in FUNCS))
su("revoke all on function nex_lead_open(uuid), nex_start_lead_cycle(uuid,date,text), nex_done_followup(uuid,date) from public, anon; revoke all on function nex_enrolment_new_cycle(), nex_lead_fu_refresh(uuid), nex_close_cycle_on_docs(), nex_recalc_paid(uuid) from public, anon, authenticated;")
runfile("followup_enrolment_triggers.sql")
before_fn, before_acl = snapshot(), acl()

# ---------- old data, made while the old functions run ----------
def past(s, q, on, stage="'checklist_sent'"):
    return su("alter table nex_enrolments disable trigger t_enrolment_new_cycle; insert into nex_enrolments (student_id, qualification_id, stage, enrolled_on) values ('%s', %s, %s, %s) returning id; alter table nex_enrolments enable trigger t_enrolment_new_cycle;" % (s, q, stage, day(on)))
b1 = student(-100, -100); b1a = past(b1, C3, -100); b1b = past(b1, FA, -20); old_set(b1, -100, 1, 3); old_set(b1, -21, 2)
b2 = student(-50, -50); b2a = past(b2, FA, -50); b2b = past(b2, C3, -50); old_set(b2, -50, 1, 1)
b3 = student(-50, -50); old_set(b3, -50)
b4 = student(-50, -50); b4a = past(b4, C3, -40); b4b = past(b4, C4, -40); old_set(b4, -50)
b5 = student(-30, -30); b5a = past(b5, C3, -30); old_set(b5, -30); pay(b5, 150, b5a, -30); su("insert into nex_class_bookings (student_id, enrolment_id, status) values ('%s','%s','booked')" % (b5, b5a))
b6 = student(-30, -30); b6a = past(b6, FA, -30); old_set(b6, -30); pay(b6, 50, None, -30)
b7 = student(-30, -30); b7a = past(b7, C3, -30); su("update nex_enrolments set deleted_at = now() where id = '%s'" % b7a); old_set(b7, -30)
b8 = student(-30, -30); b8a = past(b8, C3, -30); b8b = past(b8, C4, -29); old_set(b8, -29, 1, 0, b8a)
b9 = student(-30, -30); b9a = past(b9, C3, -30, "'docs_completed'"); old_set(b9, -30, 1, 3); pay(b9, 250, b9a, -30); pfu(b9, None)
n_before = su("select count(*) from nex_followups"); su("truncate stub_student_updates")

# ---------- run the change, twice ----------
runfile("followup-per-enrolment.sql")
ok("no student row was updated by the change", su("select count(*) from stub_student_updates"), "0")
first = su("select md5(string_agg(f::text, '' order by id)) from nex_followups f") + snapshot()
su("update zz_fpe_followups_bak set note = 'marker' where student_id = '%s'" % b3)
runfile("followup-per-enrolment.sql")
ok("a second run changes no step and no function", su("select md5(string_agg(f::text, '' order by id)) from nex_followups f") + snapshot(), first)
ok("a second run keeps the first backup", su("select count(*) from zz_fpe_followups_bak where note = 'marker'"), "3")

# E. backfill
ok("backfill: the row count equals the backup", (su("select count(*) from nex_followups"), su("select count(*) from zz_fpe_followups_bak")), (n_before, n_before))
ok("backfill: all history goes on the enrolment closest to the newest set, nothing on the other", (steps(b1b), steps(b1a)), ("1.1x 1.2x 1.3x 2.1o 2.2o 2.3o", ""))
ok("backfill: a tie goes to the main course", (steps(b2b), steps(b2a)), ("1.1x 1.2o 1.3o", ""))
ok("backfill: a tie between main courses goes to the newest", (steps(b4b), steps(b4a)), ("1.1o 1.2o 1.3o", ""))
ok("backfill: no live enrolment stays blank (none, or removed)", (loose(b3), loose(b7), steps(b7a)), (3, 3, ""))
ok("backfill: history already on an enrolment stays there", (steps(b8a), steps(b8b)), ("1.1o 1.2o 1.3o", ""))
ok("verify 2: nobody has history on two enrolments", su("select count(*) from (select student_id from nex_followups where kind='lead_cycle' and enrolment_id is not null group by 1 having count(distinct enrolment_id) > 1) x"), "0")
ok("verify 3: no blank step where a live enrolment exists", su("select count(*) from nex_followups f where kind='lead_cycle' and enrolment_id is null and exists (select 1 from nex_enrolments e where e.student_id=f.student_id and e.deleted_at is null)"), "0")
ok("backfill closes nothing (step F does that)", (steps(b5a), steps(b6a)), ("1.1o 1.2o 1.3o", "1.1o 1.2o 1.3o"))

# F. preview, then the commented-out update
prev = runfile("followup-per-enrolment-2-close-stopped.sql")
ok("E. step F as shipped only previews, one line per step, with its note and who made it", (len(prev.splitlines()), b5a in prev, b6a in prev, "|x|Old Staff|" in prev, steps(b5a)), (6, True, True, True, "1.1o 1.2o 1.3o"))
ok("E. a payment follow-up is not in the preview", (b9a in prev, "Payment" in prev), (False, False))
step2 = "\n".join(l[3:] for l in read("followup-per-enrolment-2-close-stopped.sql").split("-- STEP 2. CLOSE THEM")[1].splitlines()[1:])
su(step2)
ok("step F closes them with the right reason", (steps(b5a), by(b5a), steps(b6a), by(b6a)), ("1.1x 1.2x 1.3x", "Nex (class booked)", "1.1x 1.2x 1.3x", "Nex (now a student)"))
ok("step F leaves the others open, and the payment follow-up", (steps(b4b), steps(b9a)), ("1.1o 1.2o 1.3o", "1.1x 1.2x 1.3x 1.4o"))

# ---------- grants and settings ----------
want = " ".join("%s:authenticated" % f for f in ["nex_done_followup", "nex_enrol_lead_open", "nex_lead_open", "nex_return_lead", "nex_start_lead_cycle"])
ok("staff can call only these five; signed-out visitors none", acl(), want)
ok("the grants of the functions that were there are unchanged", want.replace("nex_enrol_lead_open:authenticated ", "").replace("nex_return_lead:authenticated ", ""), before_acl)
ok("service_role can call every one", su("select count(*) from pg_proc p where p.pronamespace='public'::regnamespace and p.proname like 'nex\\_%' and not has_function_privilege('service_role', p.oid, 'execute')"), "0")
ok("start and done stay security invoker, everything else definer", su("select string_agg(proname, ' ' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname like 'nex\\_%' and not prosecdef and proname not in ('nex_ordinal','nex_fu_is_payment')"), "nex_done_followup nex_start_lead_cycle")
ok("every function has a fixed search_path", su("select count(*) from pg_proc where pronamespace='public'::regnamespace and proname like 'nex\\_%' and proname <> 'nex_ordinal' and proconfig is null"), "0")
ok("one nex_start_lead_cycle only (no overload)", su("select count(*) from pg_proc where proname='nex_start_lead_cycle'"), "1")
for t in ("zz_fpe_followups_bak", "zz_fpe_lead_followup_bak"):
    ok("nobody signed in or out can read " + t, [run("select count(*) from " + t, staff=True)[0], run("select count(*) from " + t, role="anon")[0], su("select relrowsecurity from pg_class where relname='%s'" % t)], [False, False, "t"])

# ---------- 1. an existing lead added again ----------
s = student(-90, -90); e0 = past(s, C3, -90); old_set(s, -90, 1, 1, e0); e1 = enrol(s, FA)
ok("1. a new enrolment gets its own fresh set, numbered on; the old set is untouched", (steps(e0), steps(e1)), ("1.1x 1.2o 1.3o", "2.1o 2.2o 2.3o"))
ok("1. due 2, 4 and 6 days after, for whoever added it", (due(e1, 1), due(e1, 2), due(e1, 3), su("select distinct assigned_to from nex_followups where enrolment_id='%s'" % e1)), ("2", "4", "6", "Test Staff"))
ok("1. they come to the top and the first contact date is kept", (back(s), su("select lead_on - %s || ' ' || (first_contact_on - %s) from nex_students where id='%s'" % (day(0), day(0), s))), (True, "0 -90"))
new = student(0); enrol(new, C3)
ok("1. sorted as the Leads list does, they are above a lead added after them today", su("select id from nex_students where id in ('%s','%s') order by lead_on desc nulls last, relead_at desc nulls last, created_at desc limit 1" % (s, new)), s)
ok("a brand-new lead is not marked as back", back(new), False)
s = student(0); ok("the calls that pass three arguments still work", st("select stub_call_lead('%s')" % s), "3"); e = enrol(s, C3)
ok("a set started before the enrolment is adopted, and is not a return", (steps(e), loose(s), back(s)), ("1.1o 1.2o 1.3o", 0, False))
s = student(-60, -60); old_set(s, -60); e = enrol(s, C3, -60)
ok("the only live enrolment adopts old steps whatever its date, and starts nothing", (steps(e), loose(s), back(s)), ("1.1o 1.2o 1.3o", 0, False))
s = student(-60, -60); old_set(s, -60); e = enrol(s, C3, None)
ok("adopted with no enrolled date too", steps(e), "1.1o 1.2o 1.3o")
s = student(-60, -60); old_set(s, -60, 1, 1); e = enrol(s, C3)
ok("an old lead with no enrolment, added today: adopted, the worked set closes, a new one starts, to the top", (steps(e), by(e), back(s)), ("1.1x 1.2x 1.3x 2.1o 2.2o 2.3o", "Nex (new enrolment date),Old Staff", True))

# ---------- 3. the date window ----------
for on, n in ((-8, ""), (-7, "1.1o 1.2o 1.3o"), (0, "1.1o 1.2o 1.3o"), (1, "1.1o 1.2o 1.3o"), (2, "")):
    s = student(0); ok("3. enrolled %+d days: %s" % (on, "a set" if n else "no set"), steps(enrol(s, C3, on)), n)
s = student(-90, -90); past(s, C3, -90); enrol(s, FA, -8)
ok("3. outside the window they do not come to the top", back(s), False)

# ---------- the enrolment's own cycle when its date moves ----------
s = student(0); e = enrol(s, C3, -3); st("update nex_enrolments set enrolled_on = %s where id='%s'" % (day(0), e))
ok("an untouched set moves to a later date", (steps(e), due(e)), ("1.1o 1.2o 1.3o", "2"))
st("update nex_enrolments set enrolled_on = %s where id='%s'" % (day(-2), e)); ok("an earlier date does nothing", due(e), "2")
f1 = su("select id from nex_followups where enrolment_id='%s' and step=1" % e); st("select nex_done_followup('%s')" % f1); st("update nex_enrolments set enrolled_on = %s where id='%s'" % (day(1), e))
ok("a worked set closes and restarts", (steps(e), due(e)), ("1.1x 1.2x 1.3x 2.1o 2.2o 2.3o", "3"))
ok("moving a date is not a return", back(s), False)

# ---------- 4. two courses on the same day ----------
s = student(0); a = enrol(s, C3); b = enrol(s, FA)
ok("4. main first, then the other: one set, on the main", (steps(a), steps(b)), ("1.1o 1.2o 1.3o", ""))
s = student(0); a = enrol(s, FA); b = enrol(s, C4)
ok("4. other first, then the main: the set moves to the main", (steps(a), steps(b)), ("", "1.1o 1.2o 1.3o"))
s = student(0); a = enrol(s, FA); b = enrol(s, MH)
ok("4. neither is main: the first keeps it", (steps(a), steps(b)), ("1.1o 1.2o 1.3o", ""))
s = student(0); a = enrol(s, C3); b = enrol(s, AIN)
ok("4. both main: the first keeps it", (steps(a), steps(b)), ("1.1o 1.2o 1.3o", ""))
s = student(0); a = enrol(s); b = enrol(s, C3)
ok("4. no course yet, then a main one: it moves", (steps(a), steps(b)), ("", "1.1o 1.2o 1.3o"))
s = student(0); a = enrol(s, FA, -1); b = enrol(s, C3, 0)
ok("4. different days: a set each", (steps(a), steps(b)), ("1.1o 1.2o 1.3o", "2.1o 2.2o 2.3o"))
ok("F. the list row shows the newest set, not the one due first", (summary(s), su("select due_day - %s from nex_lead_followup where student_id='%s'" % (day(0), s))), ("1/3/3", "2"))
st("update nex_enrolments set enrolled_on = %s where id='%s'" % (day(0), a))
ok("4. a date moved onto the main course's day leaves one open set", (steps(a), steps(b)), ("1.1x 1.2x 1.3x", "2.1o 2.2o 2.3o"))
s = student(0); a = enrol(s, FA, 0); b = enrol(s, C3, -1); st("update nex_enrolments set enrolled_on = %s where id='%s'" % (day(0), b))
ok("4. the main course's date moved onto the other's day: the main keeps its own set", (steps(a), steps(b), due(b)), ("1.1x 1.2x 1.3x", "2.1o 2.2o 2.3o", "2"))
s = student(0); st("insert into nex_enrolments (student_id, qualification_id, enrolled_on) values ('%s',%s,%s),('%s',%s,%s)" % (s, FA, day(0), s, C3, day(0)))
ok("4. both saved in one go: one open set, on the main", su("select string_agg(q.code || f.n, ',') from (select enrolment_id, count(*) n from nex_followups where student_id='%s' and done_at is null group by 1) f join nex_enrolments e on e.id=f.enrolment_id join nex_qualifications q on q.id=e.qualification_id" % s), "CERT3-IS3")

# ---------- 5. payments ----------
s = student(0); e = enrol(s, C3); pay(s, 199, e); ok("5. $199 on a Cert III goes on", steps(e), "1.1o 1.2o 1.3o"); pay(s, 1, e)
ok("5. $200 on a Cert III stops it", (steps(e), by(e), flags(s)), ("1.1x 1.2x 1.3x", "Nex (now a student)", "200 false false"))
s = student(0); e = enrol(s); pay(s, 199, e); x = steps(e); pay(s, 1, e); ok("5. no course yet follows the $200 rule", (x, steps(e)), ("1.1o 1.2o 1.3o", "1.1x 1.2x 1.3x"))
s = student(0); e = enrol(s, FA); p = pay(s, 10, e, status="pending_verification"); x = steps(e); su("update nex_payments set verify_status='confirmed' where id='%s'" % p)
ok("5. another course: an unconfirmed payment does not stop it, any confirmed one does", (x, steps(e), flags(s)), ("1.1o 1.2o 1.3o", "1.1x 1.2x 1.3x", "10 false true"))
s = student(-90, -90); a = past(s, C3, -90); pay(s, 900, a, -80); b = enrol(s, C4)
ok("5. $900 on an old course does not stop the new one, and they are back on Leads", (steps(b), flags(s), back(s)), ("1.1o 1.2o 1.3o", "900 true true", True))
p = pay(s, 250, a); ok("5. more money on the old course changes nothing", (steps(b), flags(s)), ("1.1o 1.2o 1.3o", "1150 true true"))
su("update nex_payments set enrolment_id='%s' where id='%s'" % (b, p))
ok("5. that payment moved to the new enrolment stops it, and they leave Leads", (steps(b), flags(s)), ("1.1x 1.2x 1.3x", "1150 false false"))
s = student(-90, -90); a = past(s, C3, -90); pay(s, 500, None, -80); b = enrol(s, C4)
ok("an old payment with no enrolment does not stop a new course", steps(b), "1.1o 1.2o 1.3o")
pay(s, 200, None, 0); ok("a payment today with no enrolment counts for the newest", steps(b), "1.1x 1.2x 1.3x")
s = student(-90, -90); a = past(s, C3, -90); pay(s, 500, None, None); b = enrol(s, FA)
ok("a payment with no date uses the day it was entered", steps(b), "")
s = student(0); st("select stub_call_lead('%s')" % s); pay(s, 200); ok("steps on no enrolment still stop at $200 in total", su("select count(*) from nex_followups where student_id='%s' and done_at is null" % s), "0")

# ---------- 6. class bookings ----------
def two():
    s = student(-90, -90); a = past(s, C3, -90); old_set(s, -90, 1, 0, a); return s, a, enrol(s, FA)
s, a, b = two(); book(s, b); ok("6. a booking stops only its own enrolment", (steps(a), steps(b), by(b)), ("1.1o 1.2o 1.3o", "2.1x 2.2x 2.3x", "Nex (class booked)"))
s, a, b = two(); book(s, a); ok("6. and the other way round", (steps(a), steps(b)), ("1.1x 1.2x 1.3x", "2.1o 2.2o 2.3o"))
s, a, b = two(); k = book(s, b, "info_only"); x = steps(b); st("update nex_class_bookings set status='attended' where id='%s'" % k); ok("6. info only does not stop it, attended does", (x, steps(b)), ("2.1o 2.2o 2.3o", "2.1x 2.2x 2.3x"))
st("update nex_class_bookings set status='cancelled' where id='%s'" % k); ok("6. cancelling does not reopen", steps(b), "2.1x 2.2x 2.3x")
s, a, b = two(); k = book(s, a); st("update nex_class_bookings set enrolment_id='%s' where id='%s'" % (b, k)); ok("6. a booking moved to the other enrolment stops that one too", steps(b), "2.1x 2.2x 2.3x")
s, a, b = two(); book(s); ok("6. a booking with no enrolment made today counts for the newest", (steps(a), steps(b)), ("1.1o 1.2o 1.3o", "2.1x 2.2x 2.3x"))
s = student(-90, -90); a = past(s, C3, -90); book(s, None, "attended", -60); b = enrol(s, C4); ok("6. an old booking with no enrolment does not stop a new course", steps(b), "1.1o 1.2o 1.3o")
s = student(0); e = enrol(s, C3); book(s, None); e2 = enrol(s, C4, 1); ok("6. a booking made this week with no enrolment counts for the newest course", steps(e2), "")

# ---------- stages, done, start by hand ----------
s, a, b = two(); st("update nex_enrolments set stage='docs_completed' where id='%s'" % a); ok("documents completed stops only that enrolment", (steps(a), steps(b)), ("1.1x 1.2x 1.3x", "2.1o 2.2o 2.3o"))
for sg in ("hold", "not_interested", "docs_completed"):
    s = student(-90, -90); past(s, C3, -90); e = enrol(s, FA, 0, "'%s'" % sg); ok("added as %s: no set, not to the top" % sg, (steps(e), back(s)), ("", False))
s, a, b = two(); f = lambda n, e: su("select id from nex_followups where enrolment_id='%s' and step=%d and done_at is null" % (e, n))
st("update nex_enrolments set stage='hold' where id='%s'" % a)
g, _, err = run("select nex_done_followup('%s')" % f(3, b), staff=True); ok("step 3 asks for the next date although the other course is on hold", (g, "NEXT_DATE_NEEDED" in err), (False, True))
st("select nex_done_followup('%s', %s)" % (f(3, b), day(5))); ok("step 4 stays on the same enrolment and set", steps(b), "2.1o 2.2o 2.3x 2.4o")
st("select nex_done_followup('%s')" % f(3, a)); ok("step 3 on the one on hold just finishes", steps(a), "1.1o 1.2o 1.3x")
s = student(0); st("select stub_call_lead('%s')" % s); x = su("select id from nex_followups where student_id='%s' and step=3" % s); ok("a step on no enrolment uses the per-person rule", "NEXT_DATE_NEEDED" in run("select nex_done_followup('%s')" % x, staff=True)[2])
s = student(-20, -20); e = enrol(s, C3, -20); start = lambda s, e, d=0: st("select nex_start_lead_cycle(p_student => '%s', p_first => %s, p_enrolment => '%s')" % (s, day(d), e))
ok("started by hand on an older enrolment; first contact is kept", (start(s, e), steps(e), due(e), su("select first_contact_on - %s from nex_students where id='%s'" % (day(0), s))), ("3", "1.1o 1.2o 1.3o", "2", "-20"))
ok("a second start does nothing", (start(s, e), steps(e)), ("0", "1.1o 1.2o 1.3o"))
e2 = su("select id from nex_enrolments where id='%s'" % past(s, C4, -15)); ok("a second enrolment gets the next set number", (start(s, e2), steps(e2)), ("3", "2.1o 2.2o 2.3o"))
pay(s, 200, e2); s2 = student(0); ok("a stopped enrolment cannot be started", start(s, e2), "0")
g, _, err = run("select nex_start_lead_cycle(p_student => '%s', p_enrolment => '%s')" % (s2, e), staff=True); ok("someone else's enrolment is refused", (g, "not on this person" in err), (False, True))
s = student(-5, -5); e = past(s, C3, -30); st("select nex_start_lead_cycle('%s')" % s); ok("without an enrolment: as before, and the only live one owns the steps", (steps(e), due(e)), ("1.1o 1.2o 1.3o", "-3"))
ok("signed out: cannot start or finish", (run("select nex_start_lead_cycle('%s')" % s, role="anon")[0], run("select nex_done_followup('%s')" % s, role="anon")[0]), (False, False))

# ---------- an enrolment removed ----------
rm = lambda e: st("update nex_enrolments set deleted_at=now() where id='%s'" % e)
s = student(0); a = enrol(s, C3); b = enrol(s, FA); st("select nex_done_followup('%s')" % f(1, a)); rm(a)
ok("removed: the open set, with its history, moves to the same-day enrolment", (steps(a), steps(b), summary(s)), ("", "1.1x 1.2o 1.3o", "2/2/3"))
rm(b); ok("removed with no other: it closes", (steps(b), by(b), summary(s), flags(s)), ("1.1x 1.2x 1.3x", "Nex (enrolment removed),Test Staff", "-/0/3", "0 false true"))
s, a, b = two(); rm(b); ok("removed: a course of another day does not take it over", (steps(a), steps(b)), ("1.1o 1.2o 1.3o", "2.1x 2.2x 2.3x"))
s = student(0); a = enrol(s, C3); b = enrol(s, FA); pay(s, 5, b); rm(a); ok("removed: a same-day course that is already stopped does not take it over", (by(a), steps(b)), ("Nex (enrolment removed)", ""))
s = student(-90, -90); a = past(s, C3, -90); pay(s, 900, a, -80); b = enrol(s, FA); x = flags(s); rm(b); ok("removed: a returning student leaves Leads", (x, flags(s)), ("900 true true", "900 false false"))
su("delete from nex_students where id='%s'" % s); ok("deleting a person still works", su("select count(*) from nex_followups where student_id='%s'" % s), "0")

# ---------- A. the same course again ----------
RE = "1.1x 1.2x 1.3x 2.1o 2.2o 2.3o"; ONE = "1.1o 1.2o 1.3o"
s = student(-90, -90); e = past(s, C3, -90); old_set(s, -90, 1, 1, e)
g, _, err = run("insert into nex_enrolments (student_id, qualification_id, enrolled_on) values ('%s', %s, %s)" % (s, C3, day(0)), staff=True)
ok("A. a second enrolment in the same course is refused by the database", (g, "already has an enrolment" in err), (False, True))
ok("A. returning restarts the one they have", (ret(e), steps(e), by(e), due(e), back(s)), ("true restarted", RE, "Nex (new enrolment date),Old Staff", "2", True))
ok("A. enrolled today, first contact kept, for whoever did it", su("select (e.enrolled_on - %s) || ' ' || (s.first_contact_on - %s) || ' ' || (select string_agg(distinct assigned_to, ',') from nex_followups where enrolment_id = e.id and done_at is null) from nex_enrolments e join nex_students s on s.id = e.student_id where e.id = '%s'" % (day(0), day(0), e)), "0 -90 Test Staff")
at = lambda s: su("select relead_at from nex_students where id='%s'" % s)
x = at(s); ok("A. again the same day: nothing more happens", (ret(e), steps(e), at(s) == x), ("true already", RE, True))
for g in ("hold", "not_interested"):
    s = student(-90, -90); e = past(s, FA, -90, "'%s'" % g)
    ok("A. from %s, no steps before: back to checklist_sent with a set" % g, (ret(e), su("select stage from nex_enrolments where id='%s'" % e), steps(e)), ("true restarted", "checklist_sent", ONE))
s = student(-90, -90); e = past(s, C3, -90, "null"); ok("A. at no stage: stays at no stage, a set starts", (ret(e), su("select stage is null from nex_enrolments where id='%s'" % e), steps(e)), ("true restarted", "t", ONE))
s = student(0); e = enrol(s, C3); stage(e, "hold"); ok("A. put on hold and returned the same day: still one set", (ret(e), steps(e)), ("true restarted", ONE))
s = student(-90, -90); e = past(s, C3, -90); old_set(s, -90, 1, 0, e); ok("A. an untouched old set closes and a fresh one starts", (ret(e), steps(e)), ("true restarted", RE))
s = student(0); e = enrol(s, C3, 1); ok("A. a set counted from tomorrow is replaced by one from today", (ret(e), steps(e), due(e)), ("true restarted", RE, "2"))
row = lambda e: su("select e::text from nex_enrolments e where id='%s'" % e)
for g in ("docs_completed", "processed", "incomplete_docs", "placement", "certificate_issued", "blended", "issue"):
    s = student(-90, -90); e = past(s, C3, -90, "'%s'" % g); x = row(e)
    ok("A. refused at %s, nothing changed" % g, (ret(e), row(e) == x, steps(e), back(s)), ("false " + (g if g == "docs_completed" else "stage"), True, "", False))
s = student(-90, -90); e = past(s, C3, -90, "'hold'"); pay(s, 200, e); x = row(e); ok("A. refused when paid, nothing changed", (ret(e), row(e) == x), ("false paid", True))
s = student(-90, -90); e = past(s, C3, -90); pay(s, 199, e); ok("A. $199 on a Cert III is not paid", ret(e), "true restarted")
s = student(-90, -90); e = past(s, FA, -90); pay(s, 50, None, -80); ok("A. an old unlinked payment on it still counts", ret(e), "false paid")
s = student(-90, -90); e = past(s, C3, -90); book(s, e); ok("A. refused when a class is booked", ret(e), "false class_booked")
s = student(-90, -90); e = past(s, C3, -90); su("update nex_enrolments set deleted_at = now() where id='%s'" % e); ok("A. refused when removed", ret(e), "false removed")
s = student(-90, -90); a = past(s, C3, -90); pay(s, 900, a, -80); b = past(s, FA, -60, "'not_interested'"); ret(b); ok("A. a student who paid for another course is back on Leads", flags(s), "900 true true")
s = student(-90, -90); a = past(s, FA, -90); b = enrol(s, C3); ok("A. the main course was added today: it keeps the one set", (ret(a), steps(a), steps(b)), ("true same_day", "", ONE))
s = student(-90, -90); a = past(s, C3, -90); b = enrol(s, FA); ok("A. the main course returned after another was added today: it takes the set", (ret(a), steps(a), steps(b)), ("true restarted", ONE, ""))
s = student(-90, -90); e = past(s, C3, -90, "'hold'")
def refused(): g, _, err = run("select nex_return_lead('%s')" % e, staff=True); return g, err, steps(e), back(s)
su("insert into config values ('stage_rule', 'on')"); g, err, x, y = refused(); ok("A. the stage rule can refuse it, and then nothing is saved", (g, "stage rule says no" in err, x, y), (False, True, "", False)); su("delete from config where k = 'stage_rule'")
su("update config set v = 'on' where k = 'view_only'"); g, err, x, y = refused(); ok("A. refused in view-only", (g, "view-only" in err, x), (False, True, "")); su("update config set v = 'off' where k = 'view_only'")
su("update config set v = 'closed' where k = 'lock'"); g, err, x, y = refused(); ok("A. refused when Yatra is closed", (g, "Yatra is closed" in err, x), (False, True, "")); su("update config set v = 'open' where k = 'lock'")
ok("A. signed out, or signed in without Yatra access: refused", (run("select nex_return_lead('%s')" % e, role="anon")[0], run("select nex_return_lead('%s')" % e, role="authenticated")[0], steps(e)), (False, False, ""))

# ---------- B. date edits ----------
old = lambda s, q, on: su("set session_replication_role = replica; insert into nex_enrolments (student_id, qualification_id, stage, enrolled_on, created_at) values ('%s', %s, 'checklist_sent', %s, now() - interval '300 days') returning id" % (s, q, day(on) if on is not None else "null"))
s = student(-300, -300); e = past(s, C3, -300); redate(e, 0); ok("B. a date edit on an enrolment with no set starts nothing", (steps(e), back(s)), ("", False))
s = student(-300, -300); e = enrol(s, C3, None); redate(e, 0); ok("B. nor does filling in a missing date", steps(e), "")
s = student(-90, -90); e = past(s, C3, -90); old_set(s, -90, 1, 1, e); redate(e, 0); ok("B. one with its own set still restarts", steps(e), RE)
s = student(-300, -300); e = old(s, C3, None); pay(s, 1500, None, -290); redate(e, 0); ok("B. re-dating keeps its older unlinked payment", (su("select nex_enrol_paid_stop('%s')" % e), start(s, e)), ("t", "0"))
s = student(-300, -300); e = old(s, FA, 0); book(s, None, "attended", -290); ok("B. and its older unlinked class", su("select nex_enrol_booked('%s')" % e), "t")
s = student(-300, -300); e = old(s, FA, 0); a = past(s, C3, -100); pay(s, 30, None, 0); ok("B. a new unlinked payment counts for the one enrolled last", (su("select nex_enrol_paid_stop('%s')" % e)), "t")

# ---------- C. stages and the Leads list ----------
for g in ("hold", "not_interested", "docs_completed", "processed", "incomplete_docs", "placement", "certificate_issued", "blended", "issue"):
    s = student(-90, -90); a = past(s, C3, -90); pay(s, 900, a, -80); b = enrol(s, FA); x = flags(s); stage(b, g)
    ok("C. a returning student moved to %s leaves Leads; only documents completed closes steps" % g, (x, flags(s), steps(b)), ("900 true true", "900 false false", "1.1x 1.2x 1.3x" if g == "docs_completed" else ONE))
stage(b, "checklist_sent"); ok("C. moved back: on Leads again", flags(s), "900 true true")
s = student(-90, -90); ok("C. added at a finished stage: no set", steps(enrol(s, FA, 0, "'certificate_issued'")), "")

# ---------- D. adoption and a changed course ----------
call = lambda s: st("select stub_call_lead('%s')" % s)
s = student(0); call(s); book(s); e = enrol(s, FA); ok("D. a class was booked before the course was added: the adopted steps close", (steps(e), by(e)), ("1.1x 1.2x 1.3x", "Nex (class booked)"))
s = student(0); call(s); pay(s, 50); e = enrol(s, FA); ok("D. $50 was paid before First Aid was added: they close", (steps(e), by(e)), ("1.1x 1.2x 1.3x", "Nex (now a student)"))
s = student(0); call(s); pay(s, 50); e = enrol(s, C3); ok("D. $50 before a Cert III: they stay", steps(e), ONE)
st("update nex_enrolments set qualification_id = %s where id='%s'" % (FA, e)); ok("D. the course changes to one that any payment stops: they close", (steps(e), by(e)), ("1.1x 1.2x 1.3x", "Nex (now a student)"))

# ---------- E. payment follow-ups ----------
s = student(-30, -30); e = past(s, C3, -30, "'docs_completed'"); pay(s, 100, e); pfu(s, e, 1); pay(s, 150, e); ok("E. $250 paid: the payment follow-up stays", steps(e), "1.1o")
book(s, e); ok("E. a class booking leaves it", steps(e), "1.1o")
pay(s, 249, e); x = steps(e); su("insert into nex_refunds (enrolment_id, amount) values ('%s', 100)" % e); pay(s, 100, e); ok("E. $499, then $599 less a $100 refund: still there", (x, steps(e)), ("1.1o", "1.1o"))
pay(s, 1, e); ok("E. at the placement minimum it closes", (steps(e), by(e)), ("1.1x", "Nex (now a student)"))
s = student(0); e = enrol(s, FA); pfu(s, e); pay(s, 20, e); ok("E. the ordinary steps beside it do close", steps(e), "1.1x 1.2x 1.3x 1.4o")
s = student(-30, -30); pfu(s, None, 1); pay(s, 300); ok("E. on no enrolment: the same minimum, not $200", loose(s) - int(su("select count(done_at) from nex_followups where student_id='%s'" % s)), 1)

# ---------- F. what the Leads row shows ----------
s = student(-90, -90); a = past(s, C3, -90); old_set(s, -90, 1, 2, a); b = enrol(s, FA); ok("F. a returning lead shows the new set's 1st step; the old one stays open", (summary(s), steps(a)), ("1/3/3", "1.1x 1.2x 1.3o"))
stage(b, "hold"); ok("F. the new one on hold: the older set that is still chased shows", summary(s), "3/1/3")
stage(a, "hold"); ok("F. both on hold: the newest", summary(s), "1/3/3")

# ---------- G. a same-day course on hold or not interested ----------
for g in ("hold", "not_interested"):
    s = student(0); a = enrol(s, C3); stage(a, g); b = enrol(s, FA); ok("G. Cert III %s, First Aid added: it takes the untouched set" % g, (steps(a), steps(b)), ("", ONE))
s = student(0); a = enrol(s, C3); st("select nex_done_followup('%s')" % f(1, a)); stage(a, "not_interested"); b = enrol(s, FA); ok("G. a worked set stays; the new course gets its own", (steps(a), steps(b)), ("1.1x 1.2o 1.3o", "2.1o 2.2o 2.3o"))
s = student(0); a = enrol(s, C3, 0, "'not_interested'"); b = enrol(s, FA); ok("G. no set there: a new one starts", steps(b), ONE)
s = student(0); a = enrol(s, C3); pay(s, 200, a); b = enrol(s, FA); ok("G. a paid main course the same day still counts as the one set", steps(b), "")

# ---------- I. three arguments ----------
s = student(-90, -90); a = past(s, C3, -90); b = past(s, FA, -80); ok("I. two courses, no steps: on the newest", (call(s), steps(a), steps(b), loose(s)), ("3", "", ONE, 0))
s = student(-90, -90); a = past(s, C3, -90); b = past(s, FA, -80); su("insert into nex_followups (student_id, enrolment_id, kind, step, cycle, due_at) values ('%s','%s','lead_cycle',1,1,now())" % (s, a)); call(s); ok("I. the newest set is on the older course: filled in there", (steps(a), steps(b), loose(s)), (ONE, "", 0))
s = student(-90, -90); a = past(s, C3, -90); b = past(s, FA, -80); old_set(s, -90); ok("I. a set on nobody is linked, not doubled", (call(s), steps(b), loose(s)), ("0", ONE, 0))
s = student(-90, -90); a = past(s, C3, -90); old_set(s, -90, 1, 1, a); rm(a); ok("I. only a removed course: nothing", (call(s), steps(a), loose(s)), ("0", "1.1x 1.2x 1.3x", 0))
b = past(s, FA, -80); ok("I. with a live one beside it: a set of its own", (call(s), steps(b)), ("3", "2.1o 2.2o 2.3o"))

# ---------- J. a booking that names someone else's enrolment ----------
s = student(0); e = enrol(s, C3); book(student(0), e); ok("J. it closes nothing", steps(e), ONE)

# ---------- K. the Leads summary is read only ----------
can = lambda r: su("select coalesce(string_agg(p, ','), '') from unnest(array['select','insert','update','delete','truncate','references','trigger']) p where has_table_privilege('%s', 'nex_lead_followup', p)" % r)
ok("K. staff can only read it; signed-out visitors nothing", (can("authenticated"), can("anon")), ("select", ""))
st("select nex_done_followup('%s')" % f(1, e)); ok("K. the database still keeps it when staff work", summary(s), "2/2/3")
su("delete from nex_enrolments where student_id='%s'" % s); ok("a permanent delete takes the steps with it", su("select count(*) from nex_followups where student_id='%s'" % s), "0")

# ---------- lock closed ----------
s = student(0); e = enrol(s, C3); s0 = student(-9, -9); su("update config set v='closed' where k='lock'")
ok("closed: staff cannot add an enrolment", run("insert into nex_enrolments (student_id, enrolled_on) values ('%s', %s)" % (s, day(0)), staff=True)[0], False)
ok("closed: nothing is open to them, and start by hand is refused", (st("select nex_enrol_lead_open('%s')" % e), run("select nex_start_lead_cycle(p_student => '%s', p_enrolment => '%s')" % (s, e), staff=True)[0]), ("f", False))
jwt = "select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false) \\g /dev/null\n"
x = su(jwt + "insert into nex_enrolments (student_id, qualification_id, enrolled_on) values ('%s', %s, %s) returning id" % (s0, C3, day(0))); ok("closed: a write made for a locked-out person starts no set and does not fail", steps(x), "")
su(jwt + "insert into nex_class_bookings (student_id, enrolment_id, status) values ('%s','%s','booked')" % (s, e)); ok("closed: nor does a booking", steps(e), "1.1o 1.2o 1.3o")
x = enrol(student(0), C3, runner=su); ok("closed: the database's own jobs still work", steps(x), "1.1o 1.2o 1.3o")
su("update config set v='open' where k='lock'"); su("select nex_lead_fu_refresh('%s')" % s)   # the booking above could not refresh it
ok("open again", st("select nex_enrol_lead_open('%s')" % enrol(student(0), C3)), "t")

# ---------- two people saving at once ----------
def together(sqls):
    ps = []
    for q in sqls:
        p = subprocess.Popen(PSQL, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        p.stdin.write(STAFF + "begin;\n" + q + ";\nselect pg_sleep(0.7);\ncommit;\n"); p.stdin.close(); ps.append(p); time.sleep(0.2)
    return [(p.wait(), p.stderr.read()) for p in ps]
ins = lambda s, q, on=0: "insert into nex_enrolments (student_id, qualification_id, stage, enrolled_on) values ('%s', %s, 'checklist_sent', %s)" % (s, q, day(on))
sets = lambda s: su("select string_agg(x, ' ' order by x) from (select q.code || ':' || f.cycle || ':' || count(*) as x from nex_followups f join nex_enrolments e on e.id=f.enrolment_id join nex_qualifications q on q.id=e.qualification_id where f.student_id='%s' and f.done_at is null group by q.code, f.cycle) y" % s)
s = student(0); r = together([ins(s, FA), ins(s, C3)]); ok("two same-day courses saved at once: one set, on the main", ([c for c, _ in r], sets(s)), ([0, 0], "CERT3-IS:1:3"))
s = student(0); r = together([ins(s, C3), ins(s, C3)]); ok("the same course saved twice at once: the second is refused, one set", (sum(c == 0 for c, _ in r), sets(s)), (1, "CERT3-IS:1:3"))
s = student(0); r = together([ins(s, FA, -1), ins(s, C3)]); ok("different days at once: a set each, no number clash", ([c for c, _ in r], sets(s)), ([0, 0], "CERT3-IS:2:3 FA-CPR:1:3"))
s = student(-20, -20); e = past(s, C3, -20); r = together(["select nex_start_lead_cycle('%s', %s, null, '%s')" % (s, day(0), e)] * 2); ok("Start pressed by two people at once: one set", ([c for c, _ in r], sets(s)), ([0, 0], "CERT3-IS:1:3"))
s = student(-90, -90); e = past(s, C3, -90, "'hold'"); r = together(["select nex_return_lead('%s')" % e] * 2); ok("A. returned by two people at once: one set", ([c for c, _ in r], sets(s)), ([0, 0], "CERT3-IS:1:3"))
ok("verify 4: no enrolment has two open sets", su("select count(*) from (select enrolment_id from nex_followups where kind='lead_cycle' and done_at is null and enrolment_id is not null group by 1 having count(distinct cycle) > 1) x"), "0")
ok("relead is right for everyone", su("select count(*) from nex_student_paid p where relead is distinct from exists (select 1 from nex_enrolments e join nex_followups f on f.enrolment_id=e.id and f.done_at is null where e.student_id=p.student_id and e.deleted_at is null and not nex_enrol_stopped(e.id))"), "0")

s = student(-300, -300); past(s, C3, -300); book(s, made=-3); b = enrol(s, C4); ok("a booking with no course from before the new course does not stop it", (steps(b), su("select relead_at is not null from nex_students where id='%s'" % s)), (ONE, "t"))
s = student(-300, -300); past(s, C3, -300); pay(s, 900, on=-3); b = enrol(s, FA); ok("a payment with no course from before the new course does not stop it", (steps(b), su("select on_leads from nex_student_paid where student_id='%s'" % s)), (ONE, "t"))
s = student(-3, -3); book(s, made=-3); b = enrol(s, C3); ok("a booking made before their only course still stops it", steps(b), "")
s = student(-90, -90); a = past(s, FA, -90); b = enrol(s, C3); pay(s, 200, b); ok("A. the main course added today is already paid: it says nothing was started", (ret(a), steps(a)), ("true same_day_none", ""))

# ---------- the preflight stop, then the rollback ----------
su("drop trigger t_paid_payment on nex_payments; create trigger t_paid_payment after insert or update of amount, verify_status or delete on nex_payments for each row execute function nex_paid_after_payment()")
r = subprocess.run(PSQL + ["-f", os.path.join(DIR, "followup-per-enrolment.sql")], capture_output=True, text=True); ok("it refuses to run if a moved payment would be missed", (r.returncode != 0, "moves to another enrolment" in r.stderr), (True, True))
su("drop trigger t_paid_payment on nex_payments; create trigger t_paid_payment after insert or update or delete on nex_payments for each row execute function nex_paid_after_payment()")
n, done = su("select count(*) from nex_followups"), su("select count(*) from nex_followups where done_at is not null")
links, releads = su("select md5(string_agg(id || coalesce(enrolment_id::text, ''), '' order by id)) from nex_followups"), su("select md5(string_agg(id || relead_at::text, '' order by id)) from nex_students where relead_at is not null")
runfile("followup-per-enrolment-rollback.sql")
ok("rollback: functions, settings and grants are exactly as before", (snapshot(), acl()), (before_fn, before_acl))
ok("rollback: no step is lost or reopened", (su("select count(*) from nex_followups"), su("select count(*) from nex_followups where done_at is not null")), (n, done))
ok("L. rollback: every step keeps its enrolment", su("select md5(string_agg(id || coalesce(enrolment_id::text, ''), '' order by id)) from nex_followups"), links)
ok("L. rollback: relead_at is copied first, and nobody signed in can read the copy", (su("select md5(string_agg(id || relead_at::text, '' order by id)) from zz_fpe_relead_bak"), run("select count(*) from zz_fpe_relead_bak", staff=True)[0]), (releads, False))
ok("rollback: columns, triggers and helpers are gone", su("select (select count(*) from information_schema.columns where table_name not like 'zz%' and column_name in ('relead_at','lead_on','relead','on_leads')) + (select count(*) from pg_trigger where tgname in ('t_fu_class_booked','t_fu_enrolment_removed','t_fu_enrolment_changed')) + (select count(*) from pg_proc where proname in ('nex_course_main','nex_row_enrolment','nex_enrol_paid_stop','nex_enrol_stopped','nex_enrol_lead_open','nex_fu_on_booking','nex_fu_on_enrol_removed','nex_fu_on_enrol_changed','nex_return_lead','nex_fu_start','nex_fu_recheck','nex_fu_pay_done','nex_fu_is_payment','nex_enrol_booked'))"), "0")
s = student(0); ok("rollback: adding a lead works as before", st("select stub_call_lead('%s')" % s), "3"); enrol(s, C3); pay(s, 200); ok("rollback: $200 stops it as before", su("select count(*) from nex_followups where student_id='%s' and done_at is null" % s), "0")
n2 = student(-40, -40); n2a = past(n2, C3, -90); n2b = past(n2, FA, -10); old_set(n2, -90, 1, 0, n2a); old_set(n2, -10, 2)
runfile("followup-per-enrolment.sql"); ok("put on again: a set made in between goes to its own course, not the older one", (steps(n2a), steps(n2b)), ("1.1o 1.2o 1.3o", "2.1o 2.2o 2.3o"))
ok("it can be put on again after a rollback", su("select count(*) from nex_followups f where kind='lead_cycle' and enrolment_id is null and exists (select 1 from nex_enrolments e where e.student_id=f.student_id and e.deleted_at is null)"), "0")
print("\nfollowup-per-enrolment: all %d checks passed" % passed)
