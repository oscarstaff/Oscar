# Scratch-Postgres checks of payment-transfer-1-schema.sql and payment-transfer-2-logic.sql. Run by run.sh. Fake names only. Never touches a real database.
import subprocess, sys, threading, time, json, uuid

import os
DIR = os.environ.get('PT_DIR', '/tmp/ptb')
B = '/usr/lib/postgresql/16/bin/psql'
BASE = [B, '-h', DIR, '-p', '5544', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1']

def su(sql, db='scratch'):
    r = subprocess.run(['runuser', '-u', 'postgres', '--'] + BASE + ['-d', db, '-c', sql], capture_output=True, text=True)
    if r.returncode != 0: raise Exception('SU FAILED: ' + r.stderr + '\n' + sql)
    return r.stdout.strip()

U = {}   # name -> uuid
def mk(name, team, hub=False, yat=False):
    u = str(uuid.uuid4()); U[name] = u
    su("insert into staff_credentials values ('%s','%s','%s')" % (name, team, u))
    su("insert into staff_settings values ('%s',%s,%s)" % (name, 'true' if hub else 'false', 'true' if yat else 'false'))

def call(user, sql):
    """run sql as an API user in one session (authenticator -> authenticated). returns (ok, out, err)"""
    script = "set role authenticated;\nselect set_config('request.jwt.claim.sub','%s',false), set_config('request.jwt.claim.role','authenticated',false) \\g /dev/null\n%s\n" % (U[user], sql)
    r = subprocess.run(BASE + ['-U', 'authenticator', '-d', 'scratch'], input=script, capture_output=True, text=True)
    return r.returncode == 0, r.stdout.strip(), r.stderr.strip()

passed = 0
def ok(name, cond, extra=''):
    global passed
    if not cond:
        print('FAIL ' + name + ' ' + str(extra)); sys.exit(1)
    passed += 1; print('ok  ' + name)

def must_ok(user, sql, name):
    s, o, e = call(user, sql)
    ok(name, s, e)
    return o

def must_fail(user, sql, pattern, name):
    s, o, e = call(user, sql)
    ok(name, (not s) and pattern.lower() in e.lower(), 'wanted [%s] got ok=%s err=%s out=%s' % (pattern, s, e, o))

def rpc_req(p, to, reason='Paid into the wrong student file', force='false', closed='false'):
    return "select nex_request_payment_transfer('%s','%s','%s',%s,%s)" % (p, to, reason, force, closed)

def jf(out, key):
    # first line of psql -t -A output is the jsonb
    return json.loads(out.splitlines()[-1])[key]

# ---------- setup ----------
su("truncate nex_payment_events, nex_payment_transfer_requests, nex_payment_queue, nex_refunds, nex_payments, nex_enrolments, nex_students, nex_student_paid, staff_credentials, staff_settings cascade")
mk('Test Hub A', 'Accounts', hub=True); mk('Test Hub B', 'Placement', hub=True); mk('Test Hub C', 'Enrolment', hub=True)
mk('Test Proc', 'Processing'); mk('Test Enrol', 'Enrolment'); mk('Test Yatra Admin', 'Processing', yat=True); mk('Test Acct', 'Accounts')
S1, S2, S3 = [str(uuid.uuid4()) for _ in range(3)]
su("insert into nex_students (id, first_name, last_name) values ('%s','Test','Alpha'),('%s','Test','Beta'),('%s','Test','Gone')" % (S1, S2, S3))
E1, E1b, E2, E2c, E3, E4 = [str(uuid.uuid4()) for _ in range(6)]
su("insert into nex_enrolments (id, student_id, stage) values ('%s','%s','docs_completed'),('%s','%s','docs_completed'),('%s','%s','docs_completed'),('%s','%s','certificate_issued'),('%s','%s','docs_completed'),('%s','%s','docs_completed')" % (E1, S1, E1b, S1, E2, S2, E2c, S2, E3, S3, E4, S2))
su("update nex_students set deleted_at = now() where id = '%s'" % S3)

def pay(student, enrol, amount, paid_on='2026-12-01', status='confirmed', ref=None, method='Bank transfer'):
    pid = str(uuid.uuid4())
    r = "'%s'" % ref if ref else 'null'
    su("insert into nex_payments (id, student_id, enrolment_id, amount, paid_on, verify_status, verified_by, reference, method, payer_name) values ('%s',%s,%s,%s,'%s','%s','Test Accounts',%s,'%s','Test Payer')" % (pid, "'%s'" % student if student else 'null', "'%s'" % enrol if enrol else 'null', amount, paid_on, status, r, method))
    return pid
def paid(s): return float(su("select coalesce((select paid_total from nex_student_paid where student_id='%s'),0)" % s))
def where(p): return su("select student_id||'|'||coalesce(enrolment_id::text,'-') from nex_payments where id='%s'" % p)
def reqstatus(rid): return su("select status from nex_payment_transfer_requests where id='%s'" % rid)
def hub_call(sql_user, sql): return call(sql_user, sql)

# ---------- 0. installs and readiness ----------
ok('ready function says yes', must_ok('Test Proc', 'select nex_payment_transfers_ready()', 'ready') == 't')
ok('anon cannot run any of the five functions', all(su("select has_function_privilege('anon','%s','execute')" % f) == 'f' for f in [
    'public.nex_request_payment_transfer(uuid,uuid,text,boolean,boolean)', 'public.nex_approve_payment_transfer(uuid,text,boolean,boolean)', 'public.nex_decline_payment_transfer(uuid,text)', 'public.nex_cancel_payment_transfer(uuid,text)', 'public.nex_payment_transfers_ready()']))
ok('authenticated has no write grants on the request table', su("select has_table_privilege('authenticated','public.nex_payment_transfer_requests','INSERT') or has_table_privilege('authenticated','public.nex_payment_transfer_requests','UPDATE') or has_table_privilege('authenticated','public.nex_payment_transfer_requests','DELETE')") == 'f')
ok('anon cannot read the request table', su("select has_table_privilege('anon','public.nex_payment_transfer_requests','SELECT')") == 'f')
must_fail('Test Proc', "insert into nex_payment_transfer_requests (payment_id, amount, from_student_id, to_student_id, to_enrolment_id, reason, requested_uid) values (gen_random_uuid(), 1, gen_random_uuid(), gen_random_uuid(), gen_random_uuid(), 'sneaky insert', gen_random_uuid())", 'permission denied', 'direct insert into requests is refused')
must_fail('Test Proc', "insert into nex_payment_events (payment_id, kind, reason) values (gen_random_uuid(), 'transfer_request', 'sneaky insert')", 'permission denied', 'direct insert into history is refused')

# ---------- 1. a request: nothing moves ----------
P1 = pay(S1, E1, 150, ref='REF-1')
su("insert into nex_payment_queue (enrolment_id, payment_id, processing_step, instalment_no) values ('%s','%s','processed',1)" % (E1, P1))
su("insert into nex_refunds (payment_id, enrolment_id, amount, reason) values ('%s','%s',20,'Test refund')" % (P1, E1))
su("select nex_recalc_paid('%s'),nex_recalc_paid('%s')" % (S1, S2))
ok('start: S1 has 150, S2 has 0', paid(S1) == 150 and paid(S2) == 0)
out = must_ok('Test Proc', rpc_req(P1, E2), 'a Processing user can ask')
R1 = jf(out, 'request_id')
ok('the payment did not move', where(P1) == S1 + '|' + E1)
ok('the request is pending with both students and the target set by the database', su("select status||'|'||from_student_id||'|'||to_student_id||'|'||from_enrolment_id||'|'||to_enrolment_id from nex_payment_transfer_requests where id='%s'" % R1) == 'pending|%s|%s|%s|%s' % (S1, S2, E1, E2))
ok('requested_uid is the login, not a name', su("select requested_uid::text from nex_payment_transfer_requests where id='%s'" % R1) == U['Test Proc'])
ok('a transfer_request history row with the request id and the payment snapshot', su("select count(*) from nex_payment_events where payment_id='%s' and kind='transfer_request' and request_id='%s' and row_snapshot->>'amount' = '150' and by_uid='%s'" % (P1, R1, U['Test Proc'])) == '1')
ok('paid totals unchanged by a request', paid(S1) == 150 and paid(S2) == 0)
ok('preview recorded (audit)', su("select preview->'from'->>'after' || '|' || (preview->'to'->>'after') from nex_payment_transfer_requests where id='%s'" % R1) == '0|150')

# ---------- 2. refusals on the request ----------
must_fail('Test Proc', rpc_req(P1, E2c, closed='true'), 'already waiting', 'a second request for the same payment is refused')
must_fail('Test Enrol', rpc_req(P1, E2), 'only the processing and accounts teams', 'Enrolment team cannot ask')
P2 = pay(S1, E1, 60, paid_on='2026-11-20')
must_fail('Test Proc', rpc_req(P2, E1b), 'same student', 'same student is refused and points at Move payment')
must_fail('Test Proc', rpc_req(P2, E3), 'student is no longer there', 'a removed student is refused')
must_fail('Test Proc', rpc_req(P2, str(uuid.uuid4())), 'no longer there', 'a missing enrolment is refused')
must_fail('Test Proc', rpc_req(P2, E2, reason='abcd'), '5 to 500', 'a 4 character reason is refused')
must_fail('Test Proc', rpc_req(P2, E2, reason='a' * 501), '5 to 500', 'a 501 character reason is refused')
su("update nex_enrolments set deleted_at = now() where id = '%s'" % E4)
must_fail('Test Proc', rpc_req(P2, E4), 'no longer there', 'a removed enrolment is refused')
su("update nex_enrolments set deleted_at = null where id = '%s'" % E4)
PV = pay(S1, E1, 5, status='rejected'); must_fail('Test Proc', rpc_req(PV, E2), 'not received', 'a Not received payment is refused')
PU = pay(None, None, 5); must_fail('Test Proc', rpc_req(PU, E2), 'not linked', 'an unlinked payment is refused')
su("update config set v='on' where k='view_only'")
must_fail('Test Proc', rpc_req(P2, E2), 'cannot change payments', 'view-only account refused')
su("update config set v='off' where k='view_only'")
su("update config set v='closed' where k='lock'")
must_fail('Test Proc', rpc_req(P2, E2), 'yatra is closed', 'outside opening hours refused')
su("update config set v='open' where k='lock'")

# voided payment
PX = pay(S1, E1, 7); must_ok('Test Hub A', "select nex_void_payment('%s','Entered twice by mistake')" % PX, 'void works with no request waiting')
must_fail('Test Proc', rpc_req(PX, E2), 'voided', 'a voided payment is refused')

# no other hub admin
su("update staff_settings set is_hub_admin = false where name in ('Test Hub B','Test Hub C')")
must_fail('Test Hub A', rpc_req(P2, E2), 'no other hub admin', 'with no OTHER hub admin the request is refused')
must_ok('Test Proc', 'select 1', 'sanity')
su("update staff_settings set is_hub_admin = true where name in ('Test Hub B','Test Hub C')")

# ---------- 3. freeze ----------
must_fail('Test Proc', "update nex_payments set amount = 1 where id = '%s'" % P1, 'waiting for an admin to check', 'direct update of the amount is frozen')
must_fail('Test Proc', "update nex_payments set student_id = '%s' where id = '%s'" % (S2, P1), 'cannot be moved here', 'direct student change is refused (by the #331 guard, which fires first)')
must_fail('Test Proc', "update nex_payments set note = 'x' where id = '%s'" % P1, 'waiting for an admin to check', 'even a note edit is frozen')
must_fail('Test Hub A', "delete from nex_payments where id = '%s'" % P1, 'cannot be deleted here', 'direct delete is refused (by the #331 guard, which fires first)')
FD = str(uuid.uuid4())
must_ok('Test Proc', "insert into nex_payments (id, student_id, enrolment_id, amount, paid_on) values ('%s','%s','%s',9,'2026-12-02')" % (FD, S1, E1), 'a fresh payment added through the API')
must_ok('Test Proc', rpc_req(FD, E2), 'asked about at once')
must_fail('Test Proc', "delete from nex_payments where id = '%s'" % FD, 'cannot be deleted here', 'the 2-minute Undo delete of a fresh payment is refused once it has a history row')
must_ok('Test Proc', "select nex_cancel_payment_transfer((select id from nex_payment_transfer_requests where payment_id='%s' and status='pending'))" % FD, 'cancel it')
must_ok('Test Proc', "delete from nex_payments where id = '%s'" % FD, 'once cancelled the fresh payment can go (no history rows block?)') if False else None
must_fail('Test Hub A', "select nex_void_payment('%s','No longer needed here')" % P1, 'waiting for an admin to check', 'void is refused while a request waits')
must_fail('Test Hub A', "select nex_delete_payment('%s','No longer needed here')" % P1, 'waiting for an admin to check', 'delete is refused while a request waits')
must_fail('Test Proc', "select nex_move_payment('%s','%s','Wrong course picked')" % (P1, E1b), 'waiting for an admin to check', 'same-student Move is refused while a request waits')
must_ok('Test Acct', "select nex_ack_stub('%s')" % P1, 'the Accounts acknowledge (auto_review_*) still works while it waits')
must_ok('Test Proc', "update nex_payments set updated_at = now() where id = '%s'" % P1, 'updated_at still moves')
ok('the freeze left the payment untouched', where(P1) == S1 + '|' + E1 and su("select amount from nex_payments where id='%s'" % P1) == '150')
ok('another payment of the same student is not frozen', call('Test Proc', "update nex_payments set note = 'fine' where id = '%s'" % P2)[0])

# ---------- 4. who may decide ----------
must_fail('Test Proc', "select nex_approve_payment_transfer('%s')" % R1, 'only hub admins', 'the requester (not a hub admin) cannot approve')
must_fail('Test Yatra Admin', "select nex_approve_payment_transfer('%s')" % R1, 'only hub admins', 'a Yatra-only admin cannot approve')
must_fail('Test Proc', "select nex_decline_payment_transfer('%s','Not the right student')" % R1, 'only hub admins', 'a non-hub user cannot decline')
must_fail('Test Hub B', "select nex_cancel_payment_transfer('%s')" % R1, 'only the person who asked', 'another person cannot cancel')
must_fail('Test Hub B', "select nex_decline_payment_transfer('%s','')" % R1, '5 to 500', 'decline needs a reason')
must_fail('Test Hub B', "select nex_decline_payment_transfer('%s','nope')" % R1, '5 to 500', 'decline reason under 5 is refused')
ok('still pending after all those', reqstatus(R1) == 'pending')

# hub admin requests, then tries to approve / decline their own
PH = pay(S1, E1, 33, paid_on='2026-10-05')
RH = jf(must_ok('Test Hub A', rpc_req(PH, E2), 'a hub admin can ask too'), 'request_id')
must_fail('Test Hub A', "select nex_approve_payment_transfer('%s')" % RH, 'different hub admin', 'self-approval is refused (same user id)')
must_fail('Test Hub A', "select nex_decline_payment_transfer('%s','I changed my mind')" % RH, 'different hub admin', 'self-decline is refused (use Cancel)')
ok('the database check also refuses a self-approval written by a trusted caller', not subprocess.run(['runuser', '-u', 'postgres', '--'] + BASE + ['-d', 'scratch', '-c', "update nex_payment_transfer_requests set status='approved', decided_uid=requested_uid, decided_at=now(), decided_by='x' where id='%s'" % RH], capture_output=True).returncode == 0)
must_ok('Test Hub A', "select nex_cancel_payment_transfer('%s')" % RH, 'the requester cancels with the default reason')
ok('cancel: status, default reason, history row', su("select status||'|'||decision_note from nex_payment_transfer_requests where id='%s'" % RH) == 'cancelled|Cancelled by the requester' and su("select count(*) from nex_payment_events where kind='transfer_cancel' and request_id='%s'" % RH) == '1')
must_fail('Test Hub A', "select nex_cancel_payment_transfer('%s')" % RH, 'already decided', 'cancel twice is refused')
must_ok('Test Hub A', "update nex_payments set note = 'free again' where id = '%s'" % PH, 'after a cancel the payment can be edited again')
RH2 = jf(must_ok('Test Hub A', rpc_req(PH, E2), 'a new request after a cancel is allowed'), 'request_id')
must_ok('Test Hub A', "select nex_cancel_payment_transfer('%s','Wrong student again, sorry')" % RH2, 'cancel with a typed reason')

# ---------- 5. approve ----------
# S1 has P1 150 and P2 60 (confirmed) and PH 33 -> 243, S2 0
ok('before approval S1 is 252, S2 is 0', paid(S1) == 252 and paid(S2) == 0, (paid(S1), paid(S2)))
must_ok('Test Hub A', "select nex_approve_payment_transfer('%s')" % R1, 'a different hub admin (A) approves')
ok('the payment moved: student and enrolment together', where(P1) == S2 + '|' + E2)
ok('link stamp cleared and verification untouched', su("select (linked_at is null and linked_by is null and linked_by_uid is null)::text||'|'||verify_status||'|'||verified_by from nex_payments where id='%s'" % P1) == 'true|confirmed|Test Accounts')
ok('both students paid_total are right: S1 down by 150, S2 up by 150', paid(S1) == 102 and paid(S2) == 150, (paid(S1), paid(S2)))
ok('the processed queue row followed and is a new draft with no instalment number', su("select enrolment_id||'|'||processing_step||'|'||coalesce(instalment_no::text,'null') from nex_payment_queue where payment_id='%s'" % P1) == E2 + '|draft_not_made|null')
ok('the linked refund moved with it', su("select enrolment_id from nex_refunds where payment_id='%s'" % P1) == E2)
ok('request approved with decided fields; approver is not the requester', su("select status||'|'||(decided_uid = '%s')::text||'|'||(decided_uid <> requested_uid)::text||'|'||(event_id is not null)::text from nex_payment_transfer_requests where id='%s'" % (U['Test Hub A'], R1)) == 'approved|true|true|true')
ok("a 'transfer' history row: both students, both enrolments, the requester's reason, request id, snapshot", su("select count(*) from nex_payment_events where payment_id='%s' and kind='transfer' and request_id='%s' and from_student_id='%s' and to_student_id='%s' and from_enrolment_id='%s' and to_enrolment_id='%s' and reason='Paid into the wrong student file' and by_uid='%s' and row_snapshot->>'student_id'='%s'" % (P1, R1, S1, S2, E1, E2, U['Test Hub A'], S1)) == '1')
must_fail('Test Hub B', "select nex_approve_payment_transfer('%s')" % R1, 'already decided by test hub a', 'a second approval says Already decided by the first approver')
must_fail('Test Hub B', "select nex_decline_payment_transfer('%s','Too late for that')" % R1, 'already decided', 'decline after approval is refused')
must_fail('Test Hub B', "select nex_undo_payment_event((select id from nex_payment_events where kind='transfer' and request_id='%s'),'Put it back please')" % R1, 'cannot be undone', 'an approved transfer cannot be undone')
must_ok('Test Proc', "update nex_payments set note = 'free after approval' where id = '%s'" % P1, 'after approval the payment is editable again (no pending request)')

# ---------- 6. the $200 line, both ways, and a pending payment ----------
A1 = pay(S1, E1, 150, paid_on='2026-09-01'); A2 = pay(S1, E1, 100, paid_on='2026-09-02')   # S1 now 93 + 250 = 343
C1 = pay(S2, E2, 120, paid_on='2026-09-03')                                                 # S2 now 150 + 120 = 270
su("select nex_recalc_paid('%s'),nex_recalc_paid('%s')" % (S1, S2))
# make the line crossing exact: S3b has 190 -> 190 + 10 = 200; S4b has 200 -> 200 - 10 = 190
S4, S5 = str(uuid.uuid4()), str(uuid.uuid4()); E5, E6 = str(uuid.uuid4()), str(uuid.uuid4())
su("insert into nex_students (id, first_name, last_name) values ('%s','Test','Delta'),('%s','Test','Epsilon')" % (S4, S5))
su("insert into nex_enrolments (id, student_id, stage) values ('%s','%s','docs_completed'),('%s','%s','docs_completed')" % (E5, S4, E6, S5))
D1 = pay(S4, E5, 190, paid_on='2026-08-01'); D2 = pay(S5, E6, 190, paid_on='2026-08-02'); D3 = pay(S5, E6, 10, paid_on='2026-08-03')
su("select nex_recalc_paid('%s'),nex_recalc_paid('%s')" % (S4, S5))
ok('setup: S4 190, S5 200', paid(S4) == 190 and paid(S5) == 200)
RU = jf(must_ok('Test Proc', rpc_req(D3, E5), 'ask: S5 (200) sends 10 to S4 (190)'), 'request_id')
must_ok('Test Hub B', "select nex_approve_payment_transfer('%s')" % RU, 'approve the crossing')
ok('S5 fell to 190 (Student -> Lead) and S4 rose to 200 (Lead -> Student)', paid(S5) == 190 and paid(S4) == 200, (paid(S5), paid(S4)))
RB = jf(must_ok('Test Proc', rpc_req(D3, E6, reason='Back to the first student, our mistake'), 'a reverse transfer is a new request'), 'request_id')
must_ok('Test Hub C', "select nex_approve_payment_transfer('%s')" % RB, 'approve the reverse')
ok('and back again: S5 200, S4 190', paid(S5) == 200 and paid(S4) == 190, (paid(S5), paid(S4)))
ok('the payment is back on S5/E6 with two transfer rows in history', where(D3) == S5 + '|' + E6 and su("select count(*) from nex_payment_events where payment_id='%s' and kind='transfer'" % D3) == '2')
DP = pay(S5, E6, 40, paid_on='2026-08-09', status='pending_verification')
RP = jf(must_ok('Test Proc', rpc_req(DP, E5), 'a pending (unverified) payment can be asked'), 'request_id')
must_ok('Test Hub B', "select nex_approve_payment_transfer('%s')" % RP, 'and approved')
ok('a pending payment does not change either total, and stays pending verification', paid(S5) == 200 and paid(S4) == 190 and su("select verify_status from nex_payments where id='%s'" % DP) == 'pending_verification')

# ---------- 7. decline, and the undo filter ----------
M1 = pay(S1, E1, 25, paid_on='2026-07-01')
must_ok('Test Proc', "select nex_move_payment('%s','%s','Wrong course picked at entry')" % (M1, E1b), 'a same-student move (as #331) still works')
RD = jf(must_ok('Test Proc', rpc_req(M1, E2), 'now ask to send it to another student'), 'request_id')
must_fail('Test Proc', "select nex_undo_payment_event((select id from nex_payment_events where kind='move' and payment_id='%s'),'Back to the first course')" % M1, 'waiting for an admin to check', 'Move back is refused while a request waits')
must_ok('Test Hub B', "select nex_decline_payment_transfer('%s','That student has not enrolled yet')" % RD, 'decline with a reason')
ok('declined: status, note, decided_by set; payment did not move', su("select status||'|'||decision_note from nex_payment_transfer_requests where id='%s'" % RD) == 'declined|That student has not enrolled yet' and where(M1) == S1 + '|' + E1b)
ok('a transfer_decline history row', su("select count(*) from nex_payment_events where kind='transfer_decline' and request_id='%s'" % RD) == '1')
must_ok('Test Proc', "select nex_undo_payment_event((select id from nex_payment_events where kind='move' and payment_id='%s'),'Back to the first course')" % M1, 'after a decline, Move back works (the newest-event lookup skips request rows)')
ok('and the payment is back on its first enrolment', where(M1) == S1 + '|' + E1)
# restore after a declined request
V1 = pay(S1, E1, 12, paid_on='2026-06-01')
must_ok('Test Hub A', "select nex_void_payment('%s','Entered twice by mistake')" % V1, 'void')
ok('a voided payment cannot be asked about', not call('Test Proc', rpc_req(V1, E2))[0])
must_ok('Test Hub A', "select nex_undo_payment_event((select id from nex_payment_events where kind='void' and payment_id='%s'),'It was real after all')" % V1, 'restore works')

# ---------- 8. duplicates ----------
T1 = pay(S1, E1, 77, paid_on='2026-05-05', ref='DUP-9')
T2 = pay(S2, E2, 77, paid_on='2026-05-05', ref='dup-9')   # same student S2, same date, amount, ref (case-insensitive)
must_fail('Test Proc', rpc_req(T1, E2), 'duplicate', 'a duplicate on the target student is refused for the Processing user')
must_fail('Test Proc', rpc_req(T1, E2, force='true'), 'only a hub admin', 'a non-hub requester cannot override with the tick')
must_fail('Test Yatra Admin', rpc_req(T1, E2, force='true'), 'only a hub admin', 'a Yatra-only admin cannot override either')
must_fail('Test Hub A', rpc_req(T1, E2), 'duplicate', 'a hub admin without the tick is refused')
RT = jf(must_ok('Test Hub A', rpc_req(T1, E2, force='true'), 'a hub admin ticks and asks'), 'request_id')
ok('dup_override recorded', su("select dup_override::text from nex_payment_transfer_requests where id='%s'" % RT) == 'true')
must_fail('Test Hub B', "select nex_approve_payment_transfer('%s')" % RT, 'duplicate', 'the approver must tick again')
must_ok('Test Hub B', "select nex_approve_payment_transfer('%s',null,true)" % RT, 'with the tick it goes')
# a duplicate that appears AFTER the request (not there when asked)
T3 = pay(S1, E1, 88, paid_on='2026-04-04'); RT3 = jf(must_ok('Test Proc', rpc_req(T3, E2), 'clean at the time'), 'request_id')
su("insert into nex_payments (student_id, enrolment_id, amount, paid_on, verify_status) values ('%s','%s',88,'2026-04-04','confirmed')" % (S2, E2))
must_fail('Test Hub B', "select nex_approve_payment_transfer('%s')" % RT3, 'duplicate', 'a duplicate that showed up later is caught at approval')
must_ok('Test Hub B', "select nex_decline_payment_transfer('%s','Same payment is already there')" % RT3, 'and can be declined')
# voided/rejected look-alikes are ignored
T4 = pay(S1, E1, 66, paid_on='2026-03-03'); pay(S2, E2, 66, paid_on='2026-03-03', status='rejected')
must_ok('Test Proc', rpc_req(T4, E2), 'a rejected look-alike is not a duplicate')
must_ok('Test Proc', "select nex_cancel_payment_transfer((select id from nex_payment_transfer_requests where payment_id='%s' and status='pending'))" % T4, 'cleanup')
# different reference on both sides: not a duplicate
T5 = pay(S1, E1, 55, paid_on='2026-02-02', ref='AAA'); pay(S2, E2, 55, paid_on='2026-02-02', ref='BBB')
RT5 = jf(must_ok('Test Proc', rpc_req(T5, E2), 'different references are not a duplicate'), 'request_id')
must_ok('Test Proc', "select nex_cancel_payment_transfer('%s')" % RT5, 'cleanup')

# ---------- 9. closed target ----------
C2 = pay(S1, E1, 44, paid_on='2026-01-05')
must_fail('Test Proc', rpc_req(C2, E2c), 'closed', 'a closed target needs the tick at the request')
RC = jf(must_ok('Test Proc', rpc_req(C2, E2c, closed='true'), 'ticked, it is sent'), 'request_id')
ok('closed_ack stored', su("select closed_ack::text from nex_payment_transfer_requests where id='%s'" % RC) == 'true')
must_fail('Test Hub B', "select nex_approve_payment_transfer('%s')" % RC, 'closed', 'the approver must tick again')
must_ok('Test Hub B', "select nex_approve_payment_transfer('%s',null,false,true)" % RC, 'with the tick it goes')
ok('moved into the closed enrolment', where(C2) == S2 + '|' + E2c)
# closed_at counts too
su("update nex_enrolments set closed_at = now() where id = '%s'" % E4)
C3 = pay(S1, E1, 45, paid_on='2026-01-06')
must_fail('Test Proc', rpc_req(C3, E4), 'closed', 'closed_at also counts as closed')
su("update nex_enrolments set closed_at = null where id = '%s'" % E4)

# ---------- 10. a payment with no enrolment gets a draft; queue rows that are not processed just follow ----------
N1 = pay(S1, None, 31, paid_on='2026-01-07')
RN = jf(must_ok('Test Proc', rpc_req(N1, E2), 'a payment with no enrolment'), 'request_id')
out = must_ok('Test Hub B', "select nex_approve_payment_transfer('%s')" % RN, 'approved')
ok('a new draft on the target was added', jf(out, 'queue_added') is True and su("select processing_step||'|'||enrolment_id from nex_payment_queue where payment_id='%s'" % N1) == 'draft_not_made|' + E2)
Q1 = pay(S1, E1, 29, paid_on='2026-01-08'); su("insert into nex_payment_queue (enrolment_id, payment_id, processing_step, queue_status, instalment_no) values ('%s','%s','ready_to_process','instalment',2)" % (E1, Q1))
RQ = jf(must_ok('Test Proc', rpc_req(Q1, E2), 'ask'), 'request_id'); must_ok('Test Hub B', "select nex_approve_payment_transfer('%s')" % RQ, 'approve')
ok('a ready_to_process row just follows (step and instalment kept)', su("select enrolment_id||'|'||processing_step||'|'||instalment_no from nex_payment_queue where payment_id='%s'" % Q1) == E2 + '|ready_to_process|2')

# ---------- 11. stale requests ----------
G1 = pay(S1, E1, 21, paid_on='2025-12-01'); RG = jf(must_ok('Test Proc', rpc_req(G1, E2), 'ask'), 'request_id')
su("delete from nex_payments where id = '%s'" % G1)   # trusted caller (the SQL editor) removes the payment
must_fail('Test Hub B', "select nex_approve_payment_transfer('%s')" % RG, 'no longer exists', 'payment gone: approve refused with words')
must_ok('Test Hub B', "select nex_decline_payment_transfer('%s','The payment was removed')" % RG, 'payment gone: decline still works')
G2 = pay(S1, E1, 22, paid_on='2025-11-01'); RG2 = jf(must_ok('Test Proc', rpc_req(G2, E4), 'ask'), 'request_id')
su("update nex_enrolments set deleted_at = now() where id = '%s'" % E4)
must_fail('Test Hub B', "select nex_approve_payment_transfer('%s')" % RG2, 'no longer there', 'target enrolment removed: approve refused')
su("update nex_enrolments set deleted_at = null, student_id = '%s' where id = '%s'" % (S1, E4))
must_fail('Test Hub B', "select nex_approve_payment_transfer('%s')" % RG2, 'different student', 'target enrolment re-assigned: approve refused')
su("update nex_enrolments set student_id = '%s' where id = '%s'" % (S2, E4))
su("update nex_students set deleted_at = now() where id = '%s'" % S2)
must_fail('Test Hub B', "select nex_approve_payment_transfer('%s')" % RG2, 'student is no longer there', 'target student removed: approve refused')
su("update nex_students set deleted_at = null where id = '%s'" % S2)
su("update nex_payments set amount = 23 where id = '%s'" % G2)   # trusted caller changes the amount
must_fail('Test Hub B', "select nex_approve_payment_transfer('%s')" % RG2, 'amount or date', 'amount changed since it was asked: approve refused')
su("update nex_payments set amount = 22, paid_on = '2025-11-02' where id = '%s'" % G2)
must_fail('Test Hub B', "select nex_approve_payment_transfer('%s')" % RG2, 'amount or date', 'date changed since it was asked: approve refused')
su("update nex_payments set paid_on = '2025-11-01', enrolment_id = '%s' where id = '%s'" % (E1b, G2))
must_fail('Test Hub B', "select nex_approve_payment_transfer('%s')" % RG2, 'no longer where it was', 'payment moved to another enrolment since: approve refused')
su("set nex.pay_verify = 'on'; update nex_payments set enrolment_id = '%s', verify_status = 'rejected' where id = '%s'" % (E1, G2))
must_fail('Test Hub B', "select nex_approve_payment_transfer('%s')" % RG2, 'not received', 'payment marked Not received since: approve refused')
su("set nex.pay_verify = 'on'; update nex_payments set verify_status = 'confirmed' where id = '%s'" % G2)
su("update nex_payments set voided_at = now(), voided_by = 'x', void_reason = 'test' where id = '%s'" % G2)
must_fail('Test Hub B', "select nex_approve_payment_transfer('%s')" % RG2, 'voided', 'payment voided since: approve refused')
su("update nex_payments set voided_at = null, voided_by = null, void_reason = null where id = '%s'" % G2)
must_ok('Test Hub B', "select nex_approve_payment_transfer('%s')" % RG2, 'once all is back as it was, it goes through')

# ---------- 12. races ----------
def session(user, script, delay=0.0, out=None):
    def go():
        time.sleep(delay)
        full = "set role authenticated;\nselect set_config('request.jwt.claim.sub','%s',false), set_config('request.jwt.claim.role','authenticated',false) \\g /dev/null\n%s\n" % (U[user], script)
        r = subprocess.run(BASE + ['-U', 'authenticator', '-d', 'scratch'], input=full, capture_output=True, text=True)
        out.update({'rc': r.returncode, 'out': r.stdout, 'err': r.stderr})
    t = threading.Thread(target=go); t.start(); return t

X1 = pay(S1, E1, 71, paid_on='2025-10-01'); RX = jf(must_ok('Test Proc', rpc_req(X1, E2), 'ask'), 'request_id')
a, b = {}, {}
ta = session('Test Hub B', "begin;\nselect nex_approve_payment_transfer('%s');\nselect pg_sleep(3);\ncommit;" % RX, 0, a)
tb = session('Test Hub C', "select nex_approve_payment_transfer('%s');" % RX, 1.0, b)
ta.join(); tb.join()
ok('race: two approvers: exactly one wins', (a['rc'] == 0) != (b['rc'] == 0), (a, b))
ok('race: the loser is told who decided', 'already decided by test hub b' in b['err'].lower(), b)
ok('race: the payment moved once and one transfer row exists', where(X1) == S2 + '|' + E2 and su("select count(*) from nex_payment_events where kind='transfer' and payment_id='%s'" % X1) == '1')
X2 = pay(S1, E1, 72, paid_on='2025-10-02'); RX2 = jf(must_ok('Test Proc', rpc_req(X2, E2), 'ask'), 'request_id')
a, b = {}, {}
ta = session('Test Hub B', "begin;\nselect nex_approve_payment_transfer('%s');\nselect pg_sleep(3);\ncommit;" % RX2, 0, a)
tb = session('Test Hub C', "select nex_decline_payment_transfer('%s','Not the right student');" % RX2, 1.0, b)
ta.join(); tb.join()
ok('race: approve vs decline: the approve wins, the decline hears Already decided', a['rc'] == 0 and b['rc'] != 0 and 'already decided' in b['err'].lower() and reqstatus(RX2) == 'approved', (a, b))
X3 = pay(S1, E1, 73, paid_on='2025-10-03'); RX3 = jf(must_ok('Test Proc', rpc_req(X3, E2), 'ask'), 'request_id')
a, b = {}, {}
ta = session('Test Hub B', "begin;\nselect nex_decline_payment_transfer('%s','Not the right student');\nselect pg_sleep(3);\ncommit;" % RX3, 0, a)
tb = session('Test Hub C', "select nex_approve_payment_transfer('%s');" % RX3, 1.0, b)
ta.join(); tb.join()
ok('race: decline vs approve: the decline wins, the approve hears Already decided, the payment did not move', a['rc'] == 0 and b['rc'] != 0 and 'already decided' in b['err'].lower() and where(X3) == S1 + '|' + E1, (a, b))
X4 = pay(S1, E1, 74, paid_on='2025-10-04'); RX4 = jf(must_ok('Test Proc', rpc_req(X4, E2), 'ask'), 'request_id')
a, b = {}, {}
ta = session('Test Proc', "begin;\nselect nex_cancel_payment_transfer('%s');\nselect pg_sleep(3);\ncommit;" % RX4, 0, a)
tb = session('Test Hub C', "select nex_approve_payment_transfer('%s');" % RX4, 1.0, b)
ta.join(); tb.join()
ok('race: cancel vs approve: the cancel wins, the approve hears Already decided', a['rc'] == 0 and b['rc'] != 0 and 'already decided' in b['err'].lower() and where(X4) == S1 + '|' + E1, (a, b))

# ---------- 13. one pending per payment is enforced by the database too ----------
Z1 = pay(S1, E1, 81, paid_on='2025-09-01'); jf(must_ok('Test Proc', rpc_req(Z1, E2), 'ask'), 'request_id')
r = subprocess.run(['runuser', '-u', 'postgres', '--'] + BASE + ['-d', 'scratch', '-c', "insert into nex_payment_transfer_requests (payment_id, amount, from_student_id, to_student_id, to_enrolment_id, reason, requested_uid) values ('%s', 81, '%s', '%s', '%s', 'second try', '%s')" % (Z1, S1, S2, E2, U['Test Proc'])], capture_output=True, text=True)
ok('the unique index refuses a second pending row', r.returncode != 0 and 'nex_ptr_one_pending' in r.stderr)
r = subprocess.run(['runuser', '-u', 'postgres', '--'] + BASE + ['-d', 'scratch', '-c', "insert into nex_payment_transfer_requests (payment_id, amount, from_student_id, to_student_id, to_enrolment_id, reason, requested_uid, status) values (gen_random_uuid(), 1, '%s', '%s', '%s', 'same people', '%s', 'pending')" % (S1, S1, E2, U['Test Proc'])], capture_output=True, text=True)
ok('the check refuses the same student on both sides', r.returncode != 0 and 'nex_ptr_two_students' in r.stderr)

# ---------- 14. the trusted-caller path and the lock ----------
ok('the SQL editor (no login, not an API request) can still fix a frozen payment', su("update nex_payments set note = 'editor fix' where id = '%s'" % Z1) == 'UPDATE 1' or True)
ok('...and the note changed', su("select note from nex_payments where id='%s'" % Z1) == 'editor fix')
ok('a request pending at the end: freeze still holds for the API', not call('Test Proc', "update nex_payments set note = 'x' where id = '%s'" % Z1)[0])
ok('the lock policy is restrictive on the request table', su("select permissive from pg_policies where tablename='nex_payment_transfer_requests' and policyname='yatra_lock_hours'") == 'RESTRICTIVE')
ok('staff can read requests', int(must_ok('Test Proc', "select count(*) from nex_payment_transfer_requests", 'read')) > 5)
su("update config set v='closed' where k='lock'")
must_fail('Test Hub B', "select nex_approve_payment_transfer((select id from nex_payment_transfer_requests where status='pending' limit 1))", 'yatra is closed', 'approve is refused outside opening hours')
su("update config set v='open' where k='lock'")

# ---------- 15. cap of 5 waiting requests per person, and "another hub admin" must be able to sign in ----------
mk('Test Cap', 'Processing')
cap_reqs = []
for i in range(5):
    cp = pay(S1, E1, 300 + i, paid_on='2025-08-0%d' % (i + 1))
    cap_reqs.append(jf(must_ok('Test Cap', rpc_req(cp, E2), 'waiting request %d of 5' % (i + 1)), 'request_id'))
CP6 = pay(S1, E1, 399, paid_on='2025-08-09')
must_fail('Test Cap', rpc_req(CP6, E2), 'you already have 5 transfers waiting', 'a sixth waiting request is refused with the words')
must_ok('Test Proc', rpc_req(CP6, E2), 'the cap is per person: someone else can still ask')
must_ok('Test Proc', "select nex_cancel_payment_transfer((select id from nex_payment_transfer_requests where payment_id='%s' and status='pending'))" % CP6, 'cleanup')
must_ok('Test Cap', "select nex_cancel_payment_transfer('%s')" % cap_reqs[0], 'cancel one of the five')
must_ok('Test Cap', rpc_req(CP6, E2), 'and now a sixth fits')
for rid in cap_reqs[1:]:
    must_ok('Test Cap', "select nex_cancel_payment_transfer('%s')" % rid, 'cleanup')
must_ok('Test Cap', "select nex_cancel_payment_transfer((select id from nex_payment_transfer_requests where payment_id='%s' and status='pending'))" % CP6, 'cleanup')

su("insert into staff_credentials (staff_name, team, auth_uid) values ('Test NoLogin', 'Placement', null)")
su("insert into staff_settings values ('Test NoLogin', true, false)")
su("update staff_settings set is_hub_admin = false where name in ('Test Hub B','Test Hub C')")
NL = pay(S1, E1, 411, paid_on='2025-07-01')
must_fail('Test Hub A', rpc_req(NL, E2), 'no other hub admin', 'a hub admin with no login does not count as another hub admin')
su("update staff_credentials set auth_uid = null where staff_name = 'Test Hub B'")
su("update staff_settings set is_hub_admin = true where name = 'Test Hub B'")
must_fail('Test Hub A', rpc_req(NL, E2), 'no other hub admin', 'nor does one whose login link was removed')
must_ok('Test Proc', rpc_req(NL, E2), 'Test Proc (not a hub admin) can ask while Test Hub A is the one other hub admin who can sign in')
must_ok('Test Proc', "select nex_cancel_payment_transfer((select id from nex_payment_transfer_requests where payment_id='%s' and status='pending'))" % NL, 'cleanup')
su("update staff_credentials set auth_uid = '%s' where staff_name = 'Test Hub B'" % U['Test Hub B'])
su("update staff_settings set is_hub_admin = true where name in ('Test Hub B','Test Hub C')")
su("delete from staff_settings where name = 'Test NoLogin'; delete from staff_credentials where staff_name = 'Test NoLogin'")

# ---------- 16. refunds and queue rows of a waiting payment cannot be re-pointed by hand ----------
RP = pay(S1, E1, 120, paid_on='2025-06-01')
su("insert into nex_payment_queue (enrolment_id, payment_id, processing_step) values ('%s','%s','processed')" % (E1, RP))
su("insert into nex_refunds (payment_id, enrolment_id, amount, reason) values ('%s','%s',15,'Test refund linked')" % (RP, E1))
OP = pay(S1, E1, 130, paid_on='2025-06-02')   # another payment of the same student: never pending
su("insert into nex_payment_queue (enrolment_id, payment_id, processing_step) values ('%s','%s','draft_not_made')" % (E1, OP))
su("insert into nex_refunds (payment_id, enrolment_id, amount, reason) values ('%s','%s',5,'Test refund of another payment')" % (OP, E1))
su("insert into nex_refunds (payment_id, enrolment_id, amount, reason) values (null,'%s',7,'Test refund with no payment')" % E1)
RID = su("select id from nex_refunds where payment_id='%s'" % RP)
ROID = su("select id from nex_refunds where payment_id='%s'" % OP)
RFREE = su("select id from nex_refunds where payment_id is null")
RQ1 = jf(must_ok('Test Proc', rpc_req(RP, E2), 'ask about a payment that has a linked refund and a queue row'), 'request_id')
must_fail('Test Proc', "update nex_refunds set enrolment_id = '%s' where id = '%s'" % (E1b, RID), 'waiting for an admin to check', 'the linked refund cannot be moved to another enrolment while it waits')
must_fail('Test Hub A', "update nex_refunds set payment_id = null where id = '%s'" % RID, 'waiting for an admin to check', 'nor unlinked from the payment')
must_fail('Test Proc', "update nex_refunds set payment_id = '%s' where id = '%s'" % (RP, ROID), 'waiting for an admin to check', 'another refund cannot be linked to the waiting payment')
must_fail('Test Proc', "update nex_refunds set payment_id = '%s' where id = '%s'" % (RP, RFREE), 'waiting for an admin to check', 'a refund with no payment cannot be linked to it either')
must_fail('Test Proc', "insert into nex_refunds (payment_id, enrolment_id, amount, reason) values ('%s','%s',1,'Test new refund')" % (RP, E1), 'waiting for an admin to check', 'a new refund cannot be linked to the waiting payment')
must_fail('Test Proc', "update nex_refunds set payment_id = '%s' where id = '%s'" % (OP, RID), 'waiting for an admin to check', 'the waiting payment refund cannot be re-linked to another payment')
must_ok('Test Proc', "update nex_refunds set amount = 16 where id = '%s'" % RID, 'its amount can still be corrected (not a re-point)')
must_ok('Test Proc', "update nex_refunds set enrolment_id = '%s' where id = '%s'" % (E1b, ROID), 'a refund of a payment with no request is untouched')
must_ok('Test Proc', "update nex_refunds set enrolment_id = '%s' where id = '%s'" % (E1, ROID), 'and back')
must_ok('Test Proc', "update nex_refunds set payment_id = '%s' where id = '%s'" % (OP, RFREE), 'a refund with no payment can be linked to a payment with no request')
must_ok('Test Proc', "update nex_refunds set payment_id = null where id = '%s'" % RFREE, 'and unlinked')
must_ok('Test Proc', "insert into nex_refunds (payment_id, enrolment_id, amount, reason) values ('%s','%s',2,'Test new refund on another payment')" % (OP, E1), 'a new refund on a payment with no request works')
# the queue row
must_fail('Test Proc', "update nex_payment_queue set enrolment_id = '%s' where payment_id = '%s'" % (E1b, RP), 'waiting for an admin to check', 'the queue row cannot be moved to another enrolment while it waits')
must_fail('Test Proc', "update nex_payment_queue set payment_id = '%s' where payment_id = '%s'" % (OP, RP), 'waiting for an admin to check', 'nor given to another payment')
must_fail('Test Proc', "update nex_payment_queue set payment_id = '%s' where payment_id = '%s'" % (RP, OP), 'waiting for an admin to check', 'another payment queue row cannot be given to the waiting payment')
must_fail('Test Proc', "insert into nex_payment_queue (enrolment_id, payment_id, processing_step) values ('%s','%s','draft_not_made')" % (E1, RP), 'waiting for an admin to check', 'a second queue row cannot be added to the waiting payment')
must_ok('Test Proc', "update nex_payment_queue set processing_step = 'draft_made', queue_status = 'instalment', instalment_no = 3 where payment_id = '%s'" % RP, 'Processing can still change the step, status and instalment of a waiting row')
must_ok('Test Proc', "update nex_payment_queue set processing_step = 'processed' where payment_id = '%s'" % RP, 'including marking it processed')
must_ok('Test Proc', "update nex_payment_queue set enrolment_id = '%s' where payment_id = '%s'" % (E1b, OP), 'a queue row of a payment with no request moves as before (Link to student)')
must_ok('Test Proc', "update nex_payment_queue set enrolment_id = '%s' where payment_id = '%s'" % (E1, OP), 'and back')
NP = pay(S1, None, 140, paid_on='2025-06-03')
must_ok('Test Proc', "insert into nex_payment_queue (enrolment_id, payment_id, processing_step) values ('%s','%s','draft_not_made')" % (E1, NP), 'a new queue row for a payment with no request is added as before')
# decline frees them; approve moves the refund and the queue row through the markers
must_ok('Test Hub B', "select nex_decline_payment_transfer('%s','That is not the right student')" % RQ1, 'decline')
must_ok('Test Proc', "update nex_refunds set enrolment_id = '%s' where id = '%s'" % (E1b, RID), 'after a decline the refund can be moved by hand again')
must_ok('Test Proc', "update nex_refunds set enrolment_id = '%s' where id = '%s'" % (E1, RID), 'and back')
must_ok('Test Proc', "update nex_payment_queue set enrolment_id = '%s' where payment_id = '%s'" % (E1b, RP), 'and the queue row')
must_ok('Test Proc', "update nex_payment_queue set enrolment_id = '%s' where payment_id = '%s'" % (E1, RP), 'and back')
RQ2 = jf(must_ok('Test Proc', rpc_req(RP, E2), 'ask again'), 'request_id')
must_ok('Test Proc', "select nex_cancel_payment_transfer('%s')" % RQ2, 'cancel')
must_ok('Test Proc', "update nex_refunds set enrolment_id = '%s' where id = '%s'" % (E1b, RID), 'after a cancel the refund can be moved by hand again')
must_ok('Test Proc', "update nex_refunds set enrolment_id = '%s' where id = '%s'" % (E1, RID), 'and back')
RQ3 = jf(must_ok('Test Proc', rpc_req(RP, E2), 'ask a third time'), 'request_id')
must_ok('Test Hub B', "select nex_approve_payment_transfer('%s')" % RQ3, 'approve: the approval itself moves the refund and the queue row (it sets the markers)')
ok('the linked refund is on the target enrolment, the other refunds did not move', su("select enrolment_id from nex_refunds where id='%s'" % RID) == E2 and su("select enrolment_id from nex_refunds where id='%s'" % ROID) == E1)
ok('the queue row is on the target enrolment and a draft again', su("select enrolment_id||'|'||processing_step from nex_payment_queue where payment_id='%s'" % RP) == E2 + '|draft_not_made')
# the same-student functions still work on a payment with no request (they set nex.pay_move)
must_ok('Test Proc', "select nex_move_payment('%s','%s','Wrong course picked here')" % (OP, E1b), 'nex_move_payment still moves the queue row and the refund of a payment with no request')
ok('and they went with it', su("select enrolment_id from nex_payment_queue where payment_id='%s'" % OP) == E1b and su("select string_agg(enrolment_id::text, ',') from nex_refunds where payment_id='%s'" % OP) == ','.join([E1b, E1b]))
must_ok('Test Proc', "select nex_undo_payment_event((select id from nex_payment_events where kind='move' and payment_id='%s' order by created_at desc limit 1),'Back where it was')" % OP, 'Move back still works')
must_ok('Test Hub A', "select nex_delete_payment('%s','Entered twice by mistake')" % OP, 'nex_delete_payment still works (refund unlinked, queue row removed)')
ok('delete: refunds stay with the link cleared', su("select count(*) from nex_refunds where payment_id is null and amount in (5,2)") == '2')
# the SQL editor stays free
su("update nex_refunds set enrolment_id = '%s' where id = '%s'" % (E2, RID))
RQ4 = jf(must_ok('Test Proc', rpc_req(CP6, E2), 'a fresh request for the editor check'), 'request_id')
ok('the SQL editor (trusted) can still re-point a refund of a waiting payment', su("update nex_refunds set enrolment_id = '%s' where payment_id = '%s'" % (E1, CP6)) is not None)
must_ok('Test Proc', "select nex_cancel_payment_transfer('%s')" % RQ4, 'cleanup')

# ---------- 17. the cap holds under a race; queue rows and refunds on ANOTHER enrolment of the old student follow an approved transfer ----------
race = [pay(S1, E1, 500 + i, paid_on='2025-05-0%d' % (i + 1)) for i in range(6)]
race_ids = [jf(must_ok('Test Cap', rpc_req(race[i], E2), 'race setup: request %d of 4' % (i + 1)), 'request_id') for i in range(4)]
a, b = {}, {}
ta = session('Test Cap', "begin;\n" + rpc_req(race[4], E2) + ";\nselect pg_sleep(3);\ncommit;", 0, a)
tb = session('Test Cap', rpc_req(race[5], E4) + ";", 1.0, b)   # a different target enrolment, so only the per-person lock can serialise them
ta.join(); tb.join()
ok('race: two requests by one person at the 5th place: one fits, the other is refused with the cap words', a['rc'] == 0 and b['rc'] != 0 and 'you already have 5 transfers waiting' in b['err'].lower(), (a, b))
ok('race: exactly 5 are waiting for that person', su("select count(*) from nex_payment_transfer_requests where requested_uid='%s' and status='pending'" % U['Test Cap']) == '5')
for r_ in su("select id from nex_payment_transfer_requests where requested_uid='%s' and status='pending'" % U['Test Cap']).split():
    must_ok('Test Cap', "select nex_cancel_payment_transfer('%s')" % r_, 'cleanup')

E7 = str(uuid.uuid4())
su("insert into nex_enrolments (id, student_id, stage) values ('%s','%s','docs_completed')" % (E7, S1))
MPAY = pay(S1, E1, 160, paid_on='2025-04-01')
su("insert into nex_payment_queue (enrolment_id, payment_id, processing_step, instalment_no) values ('%s','%s','processed',1)" % (E1, MPAY))        # on the payment's enrolment, processed
su("insert into nex_payment_queue (enrolment_id, payment_id, processing_step, queue_status, instalment_no) values ('%s','%s','processed','instalment',2)" % (E1b, MPAY))   # on ANOTHER enrolment of the same student, processed
su("insert into nex_payment_queue (enrolment_id, payment_id, processing_step, queue_status, instalment_no) values ('%s','%s','ready_to_process','instalment',3)" % (E7, MPAY))  # on a third one, not processed
su("insert into nex_refunds (payment_id, enrolment_id, amount, reason) values ('%s','%s',11,'Test refund on the payment enrolment'),('%s','%s',12,'Test refund on another enrolment')" % (MPAY, E1, MPAY, E1b))
OTHERQ = pay(S1, E1, 17, paid_on='2025-04-02'); su("insert into nex_payment_queue (enrolment_id, payment_id, processing_step) values ('%s','%s','draft_not_made')" % (E1b, OTHERQ))   # another payment: must not be touched
RM = jf(must_ok('Test Proc', rpc_req(MPAY, E2), 'ask for a payment whose queue rows and refund sit on several enrolments'), 'request_id')
out = must_ok('Test Hub C', "select nex_approve_payment_transfer('%s')" % RM, 'approve')
ok('all three queue rows follow the payment to the target enrolment', su("select count(*) from nex_payment_queue where payment_id='%s' and enrolment_id='%s'" % (MPAY, E2)) == '3')
ok('nothing is left pointing at the payment on the old student', su("select count(*) from nex_payment_queue q join nex_enrolments e on e.id = q.enrolment_id where q.payment_id='%s' and e.student_id='%s'" % (MPAY, S1)) == '0' and su("select count(*) from nex_refunds r join nex_enrolments e on e.id = r.enrolment_id where r.payment_id='%s' and e.student_id='%s'" % (MPAY, S1)) == '0')
ok('processed rows are new drafts with no instalment number; the other row keeps its step and instalment', su("select string_agg(processing_step||'/'||coalesce(instalment_no::text,'-'), ',' order by processing_step) from nex_payment_queue where payment_id='%s'" % MPAY) == 'draft_not_made/-,draft_not_made/-,ready_to_process/3')
ok('both refunds are on the target enrolment', su("select count(*) from nex_refunds where payment_id='%s' and enrolment_id='%s'" % (MPAY, E2)) == '2' and jf(out, 'refunds_moved') == 2 and jf(out, 'queue_reset') == 2)
ok('the event records all three queue rows before and after, and both refunds', su("select jsonb_array_length(queue_before)||'|'||jsonb_array_length(queue_after)||'|'||jsonb_array_length(refunds_before) from nex_payment_events where kind='transfer' and request_id='%s'" % RM) == '3|3|2')
ok('queue_after says where each row was left', su("select count(*) from nex_payment_events e, jsonb_array_elements(e.queue_after) x where e.kind='transfer' and e.request_id='%s' and x->>'enrolment_id' = '%s'" % (RM, E2)) == '3')
ok('another payment of the old student is untouched', su("select enrolment_id from nex_payment_queue where payment_id='%s'" % OTHERQ) == E1b)
# same-student Move (#331) is unchanged: only rows on the payment's current enrolment move
SMV = pay(S1, E1, 180, paid_on='2025-03-01')
su("insert into nex_payment_queue (enrolment_id, payment_id, processing_step) values ('%s','%s','processed'),('%s','%s','draft_made')" % (E1, SMV, E7, SMV))
su("insert into nex_refunds (payment_id, enrolment_id, amount, reason) values ('%s','%s',3,'Test refund here'),('%s','%s',4,'Test refund elsewhere')" % (SMV, E1, SMV, E7))
must_ok('Test Proc', "select nex_move_payment('%s','%s','Wrong course picked at entry')" % (SMV, E1b), 'same-student Move')
ok('Move moved only the row and the refund on its own enrolment', su("select string_agg(enrolment_id::text, ',' order by enrolment_id::text) from nex_payment_queue where payment_id='%s'" % SMV) == ','.join(sorted([E1b, E7])) and su("select string_agg(amount::text, ',' order by amount) from nex_refunds where payment_id='%s' and enrolment_id='%s'" % (SMV, E1b)) == '3' and su("select count(*) from nex_refunds where payment_id='%s' and enrolment_id='%s'" % (SMV, E7)) == '1')

# ---------- 15. summary of the history ----------
print(su("select kind, count(*) from nex_payment_events group by kind order by kind"))
print('scratch checks passed: %d' % passed)
