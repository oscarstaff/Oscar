"""Cases for scripts/sql/followups-docs-after-payment.sql, run by run-followup-docs-paid.sh on a throwaway Postgres. Fake names only.
The setup and the helpers are the ones of followup_enrolment_tests.py (everything above its "old data" line)."""
import os
here = os.environ["PT_HERE"]
src = open(os.path.join(here, "followup_enrolment_tests.py")).read()
exec(src.split("# ---------- old data, made while the old functions run")[0])
runfile("followup-per-enrolment.sql")
su("alter table nex_qualifications add column doc_group text; update nex_qualifications set doc_group = 'care' where code in ('CERT3-IS', 'CERT4-AS', 'AIN-PLACEHOLDER')")
count0 = su("select count(*) from pg_proc where pronamespace='public'::regnamespace")
runfile("followups-docs-after-payment.sql"); runfile("followups-docs-after-payment.sql")
ok("two functions are new, no overloads", int(su("select count(*) from pg_proc where pronamespace='public'::regnamespace")) - int(count0), 2)
ok("staff can still call only the same five", acl(), " ".join("%s:authenticated" % f for f in ["nex_done_followup", "nex_enrol_lead_open", "nex_lead_open", "nex_return_lead", "nex_start_lead_cycle"]))
OPEN, SHUT = "1.1o 1.2o 1.3o", "1.1x 1.2x 1.3x"
def past(s, q, on, stage="'checklist_sent'"):
    return su("alter table nex_enrolments disable trigger t_enrolment_new_cycle; insert into nex_enrolments (student_id, qualification_id, stage, enrolled_on, created_at) values ('%s', %s, %s, %s, now() + interval '%d days') returning id; alter table nex_enrolments enable trigger t_enrolment_new_cycle" % (s, q, stage, day(on), on)).splitlines()[0]
def done(e, step, nxt=None): return run("select nex_done_followup((select id from nex_followups where enrolment_id='%s' and step=%d and done_at is null), %s)" % (e, step, day(nxt) if nxt is not None else "null"), staff=True)

s = student(); e = enrol(s, C3); pay(s, 500, e)
ok("paid, documents missing: the follow-ups stay open", steps(e), OPEN)
ok("they leave Leads and are a student, with the next step ready for the Students list", (flags(s), summary(s)), ("500 false false", "1/3/3"))
pay(s, 700, e); ok("a second payment closes nothing either", steps(e), OPEN)
book(s, e); ok("a class booking closes nothing either", steps(e), OPEN)
done(e, 1); done(e, 2); r = done(e, 3); ok("after the 3rd it asks for the next date", (r[0], "NEXT_DATE_NEEDED" in r[2]), (False, True))
done(e, 3, 5); ok("and the 4th is made", steps(e), "1.1x 1.2x 1.3x 1.4o")
stage(e, "docs_completed"); ok("Docs completed closes them", (steps(e), summary(s)), ("1.1x 1.2x 1.3x 1.4x", "-/0/4"))
s = student(); e = enrol(s, C3); pay(s, 500, e); stage(e, "incomplete_docs"); ok("Incomplete docs is still missing", steps(e), OPEN); pay(s, 10, e); ok("and stays open on a payment", steps(e), OPEN)
stage(e, "processed"); ok("straight to Processed closes them", (steps(e), by(e)), (SHUT, "Nex (docs completed)"))
s = student(); e = enrol(s, C3); pay(s, 500, e); p = pfu(s, e); stage(e, "placement"); ok("a payment follow-up is not closed by that", steps(e), "1.1x 1.2x 1.3x 1.4o")
s = student(); e = enrol(s, C3); stage(e, "processed"); ok("not paid, moved to Processed: as before, left open", steps(e), OPEN)
s = student(); e = enrol(s, C3); pay(s, 500, e); stage(e, "hold"); ok("on hold after paying: open, but no next one is asked for", (steps(e), st("select nex_enrol_lead_open('%s')" % e)), (OPEN, "f"))
s = student(-30, -30); e = past(s, C3, -30); pay(s, 500, e); ok("staff can start them after payment", (st("select nex_start_lead_cycle('%s', %s, null, '%s')" % (s, day(0), e)), steps(e), flags(s)), ("3", OPEN, "500 false false"))
s = student(-30, -30); e = past(s, C3, -30, "'certificate_issued'"); pay(s, 500, e); ok("not when the course is finished", st("select nex_start_lead_cycle('%s', %s, null, '%s')" % (s, day(0), e)), "0")
s = student(); e = enrol(s, FA); pay(s, 50, e); ok("first aid has no document list: a payment closes it, as before", (steps(e), by(e)), (SHUT, "Nex (now a student)"))
s = student(); e = enrol(s, FA); book(s, e); ok("and so does a booking", by(e), "Nex (class booked)")
s = student(); e = enrol(s); pay(s, 200, e); ok("no course yet: a payment closes it, as before", steps(e), SHUT)

# back for another course, documents complete
def paid_before():
    s = student(-300, -300); a = past(s, C3, -300, "'certificate_issued'"); pay(s, 900, a, -300); return s, a
s, a = paid_before(); ok("somebody from before is not on Leads", flags(s), "900 false false")
b = enrol(s, C4, stage="'docs_completed'"); ok("a new course saved at Docs completed: on Leads, Returning, with follow-ups", (flags(s), back(s), steps(b), summary(s)), ("900 true true", True, OPEN, "1/3/3"))
done(b, 1); done(b, 2); done(b, 3, 4); ok("still there after the follow-ups are done", (flags(s), steps(b)), ("900 true true", "1.1x 1.2x 1.3x 1.4o"))
su("update nex_followups set done_at = now() where enrolment_id = '%s'" % b); ok("even with none open", flags(s), "900 true true")
pay(s, 100, b); ok("under $200 on the new course: still there", flags(s), "1000 true true")
pay(s, 100, b); ok("paid: off Leads", flags(s), "1100 false false")
s, a = paid_before(); b = enrol(s, C4, stage="'docs_completed'"); pay(s, 200, b); ok("paying closes the follow-ups, as the documents are in", (steps(b), by(b), flags(s)), (SHUT, "Nex (now a student)", "1100 false false"))
s, a = paid_before(); b = enrol(s, C4); stage(b, "docs_completed"); ok("documents finished before paying: stays on Leads, follow-ups go on", (flags(s), steps(b)), ("900 true true", OPEN))
stage(b, "not_interested"); ok("not interested: off Leads", flags(s), "900 false false")
s, a = paid_before(); b = enrol(s, C4); pay(s, 200, b); ok("back, paid, documents missing: off Leads, followed up as a student", (flags(s), steps(b)), ("1100 false false", OPEN))
s = student(); e = enrol(s, C3); stage(e, "docs_completed"); ok("a first course: Docs completed closes them, as before", (steps(e), by(e)), (SHUT, "Nex (docs completed)"))
s, a = paid_before(); b = past(s, C4, -100, "'docs_completed'"); su("select nex_lead_fu_refresh('%s')" % s); ok("an old unpaid course does not bring anyone to Leads", flags(s), "900 false false")
print("\nfollowups-docs-after-payment: all %d checks passed" % passed)

# ---------- followups-payment-when-docs-done.sql: documents in, not paid = still a lead, payment follow-ups ----------
runfile("followups-payment-when-docs-done.sql"); runfile("followups-payment-when-docs-done.sql")
ok("staff can still call only the same five", acl(), " ".join("%s:authenticated" % f for f in ["nex_done_followup", "nex_enrol_lead_open", "nex_lead_open", "nex_return_lead", "nex_start_lead_cycle"]))
def notes(e): return su("select coalesce(string_agg(note, '|' order by cycle, step), '') from nex_followups where enrolment_id='%s' and done_at is null" % e)
def onleads(s): return su("select on_leads from nex_student_paid where student_id='%s'" % s)
P3 = "1st follow-up: Payment|2nd follow-up: Payment|3rd follow-up: Payment"
s = student(); e = enrol(s, C3); stage(e, "docs_completed"); ok("documents in, not paid: the follow-ups turn into payment ones, still a lead", (steps(e), notes(e), onleads(s)), (OPEN, P3, "t"))
done(e, 1); done(e, 2); r = done(e, 3); ok("after the 3rd it asks for the next date", (r[0], "NEXT_DATE_NEEDED" in r[2]), (False, True)); done(e, 3, 5); ok("the next one is a payment one too", notes(e), "4th follow-up: Payment")
pay(s, 200, e); ok("$200: off Leads, the payment follow-up goes on to the placement minimum", (onleads(s), notes(e)), ("f", "4th follow-up: Payment")); pay(s, 300, e); ok("$500: closed", notes(e), "")
s = student(); e = enrol(s, C3); done(e, 1); su("update nex_followups set note='2nd follow-up: waiting on passport' where enrolment_id='%s' and step=2" % e); stage(e, "docs_completed"); ok("what staff typed is kept; done ones are not touched", (notes(e), su("select note from nex_followups where enrolment_id='%s' and step=1" % e)), ("2nd follow-up: Payment - waiting on passport|3rd follow-up: Payment", "1st follow-up"))
s = student(-30, -30); e = past(s, C3, -30); stage(e, "docs_completed"); ok("none open: one payment follow-up in 2 days", (notes(e), due(e)), ("1st follow-up: Payment", "2"))
s = student(-30, -30); e = past(s, C3, -30); pay(s, 200, e); stage(e, "docs_completed"); ok("paid already: none is made", steps(e), "")
s = student(); e = enrol(s, C3); pay(s, 500, e); stage(e, "docs_completed"); ok("paid, then the documents: closed", (steps(e), by(e)), (SHUT, "Nex (docs completed)"))
s = student(); e = enrol(s, C3); book(s, e); stage(e, "docs_completed"); ok("class booked, documents in, not paid: payment follow-ups", notes(e), P3); book(s, e); ok("another booking does not close them", notes(e), P3)
s = student(); e = enrol(s, C3, stage="'docs_completed'"); ok("added at Docs completed: a set of payment follow-ups, not marked as returning", (notes(e), back(s)), (P3, False))
s, a = paid_before(); b = enrol(s, C4, stage="'docs_completed'"); ok("back for another course: payment ones", (notes(b), flags(s)), (P3, "900 true true"))
pay(s, 100, b); ok("$1,000 in total but the new course not paid: they stay", (notes(b), flags(s)), (P3, "1000 true true")); pay(s, 100, b); ok("the new course paid: closed, off Leads", (notes(b), flags(s)), ("", "1100 false false"))
s = student(); e = enrol(s, C3); done(e, 1); done(e, 2); done(e, 3, 4); ok("documents missing: the next one is an ordinary one, as before", notes(e), "4th follow-up")
print("\nfollowups-payment-when-docs-done: all %d checks passed" % passed)
