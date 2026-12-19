# Scratch-Postgres checks of yatra-admin-parity.sql. Run by run-admin-parity.sh. Fake names only. Never touches a real database.
import subprocess, sys, json, uuid, os
DIR = os.environ.get('PT_DIR', '/tmp/ptb')
B = '/usr/lib/postgresql/16/bin/psql'
BASE = [B, '-h', DIR, '-p', '5544', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1']

def su(sql):
    r = subprocess.run(['runuser', '-u', 'postgres', '--'] + BASE + ['-d', 'scratch', '-c', sql], capture_output=True, text=True)
    if r.returncode != 0: raise Exception('SU FAILED: ' + r.stderr + '\n' + sql)
    return r.stdout.strip()
U = {}
def mk(name, team, hub=False, yat=False, lead=False):
    u = str(uuid.uuid4()); U[name] = u
    su("insert into staff_credentials (staff_name, team, auth_uid, is_shift_admin) values ('%s','%s','%s',%s)" % (name, team, u, 'true' if lead else 'false'))
    su("insert into staff_settings values ('%s',%s,%s)" % (name, 'true' if hub else 'false', 'true' if yat else 'false'))
def call(user, sql):
    script = "set role authenticated;\nselect set_config('request.jwt.claim.sub','%s',false), set_config('request.jwt.claim.role','authenticated',false) \\g /dev/null\n%s\n" % (U[user], sql)
    r = subprocess.run(BASE + ['-U', 'authenticator', '-d', 'scratch'], input=script, capture_output=True, text=True)
    return r.returncode == 0, r.stdout.strip(), r.stderr.strip()
passed = 0
def ok(name, cond, extra=''):
    global passed
    if not cond: print('FAIL ' + name + ' ' + str(extra)); sys.exit(1)
    passed += 1; print('ok  ' + name)
def must_ok(user, sql, name):
    s, o, e = call(user, sql); ok(name, s, e); return o
def must_fail(user, sql, pattern, name):
    s, o, e = call(user, sql); ok(name, (not s) and pattern.lower() in e.lower(), 'wanted [%s] got ok=%s err=%s out=%s' % (pattern, s, e, o))
def jf(out, key): return json.loads(out.splitlines()[-1])[key]

su("truncate nex_payment_events, nex_payment_transfer_requests, nex_payment_queue, nex_refunds, nex_payments, nex_enrolments, nex_students, nex_student_paid, staff_credentials, staff_settings cascade")
mk('Test Hub', 'Processing', hub=True)
mk('Test YA One', 'Placement', yat=True, lead=True); mk('Test YA Two', 'Enrolment', yat=True)
mk('Test Proc', 'Processing'); mk('Test Enrol', 'Enrolment'); mk('Test Place Lead', 'Placement', lead=True)
S1, S2 = str(uuid.uuid4()), str(uuid.uuid4())
su("insert into nex_students (id, first_name, last_name) values ('%s','Test','Alpha'),('%s','Test','Beta')" % (S1, S2))
E1, E1b, E2 = [str(uuid.uuid4()) for _ in range(3)]
su("insert into nex_enrolments (id, student_id, stage) values ('%s','%s','docs_completed'),('%s','%s','docs_completed'),('%s','%s','docs_completed')" % (E1, S1, E1b, S1, E2, S2))
def pay(amount, student=S1, enrol=E1, status='confirmed', paid_on='2026-12-01', by=None, handover=None, method='Bank transfer'):
    pid = str(uuid.uuid4())
    su("insert into nex_payments (id, student_id, enrolment_id, amount, paid_on, verify_status, method, payer_name, created_uid, handover_status) values ('%s','%s','%s',%s,'%s','%s','%s','Test Payer',%s,%s)"
       % (pid, student, enrol, amount, paid_on, status, method, "'%s'" % U[by] if by else 'null', "'%s'" % handover if handover else 'null'))
    return pid
def rpc_req(p, to, force='false'): return "select nex_request_payment_transfer('%s','%s','Paid into the wrong student file',%s,false)" % (p, to, force)

# 1. void, restore, delete: Yatra admins now; Processing staff still not
P = pay(11)
must_fail('Test Proc', "select nex_void_payment('%s','Entered twice by mistake')" % P, 'only admins can void', 'Processing cannot void (new wording)')
must_ok('Test YA One', "select nex_void_payment('%s','Entered twice by mistake')" % P, 'a Yatra admin can void')
EV = su("select id from nex_payment_events where payment_id='%s' and kind='void'" % P)
must_fail('Test Proc', "select nex_undo_payment_event('%s','Voided the wrong one')" % EV, 'only admins can restore', 'Processing cannot restore')
must_ok('Test YA Two', "select nex_undo_payment_event('%s','Voided the wrong one')" % EV, 'a Yatra admin can restore')
ok('restored', su("select voided_at is null from nex_payments where id='%s'" % P) == 't')
P2 = pay(12, paid_on='2026-11-02')
must_fail('Test Enrol', "select nex_delete_payment('%s','Test row, never real')" % P2, 'only admins can delete', 'Enrolment cannot delete')
must_ok('Test YA One', "select nex_delete_payment('%s','Test row, never real')" % P2, 'a Yatra admin can delete')
ok('deleted', su("select count(*) from nex_payments where id='%s'" % P2) == '0')

# 2. transfers to another student: any other admin decides, never the requester
P3 = pay(13, paid_on='2026-11-03')
R = jf(must_ok('Test Proc', rpc_req(P3, E2), 'Processing asks'), 'request_id')
must_fail('Test Proc', "select nex_approve_payment_transfer('%s')" % R, 'only admins can approve', 'Processing cannot approve')
must_ok('Test YA One', "select nex_approve_payment_transfer('%s')" % R, 'a Yatra admin approves')
ok('moved to the other student', su("select student_id from nex_payments where id='%s'" % P3) == S2)
P4 = pay(14, paid_on='2026-11-04')
R2 = jf(must_ok('Test YA Two', rpc_req(P4, E2), 'a Yatra admin asks'), 'request_id')
must_fail('Test YA Two', "select nex_approve_payment_transfer('%s')" % R2, 'different admin', 'and cannot approve their own')
must_fail('Test YA Two', "select nex_decline_payment_transfer('%s','Not this one')" % R2, 'different admin', 'or decline their own')
must_ok('Test Hub', "select nex_decline_payment_transfer('%s','Not this one')" % R2, 'a hub admin declines it')
# the "another admin exists" rule counts Yatra admins: with only one hub admin, the hub admin can still send a request
P5 = pay(15, paid_on='2026-11-05')
must_ok('Test Hub', rpc_req(P5, E2), 'the only hub admin can ask, because Yatra admins can check it')
su("update staff_settings set is_yatra_admin = false")
P6 = pay(16, paid_on='2026-11-06')
must_fail('Test Hub', rpc_req(P6, E2), 'no other admin', 'with no other admin of either kind it is refused')
su("update staff_settings set is_yatra_admin = true where name in ('Test YA One','Test YA Two')")
# possible duplicate: Yatra admin may continue with the tick, Processing may not
D1 = pay(20, paid_on='2026-10-01'); D2 = pay(20, enrol=E1b, paid_on='2026-10-01')
must_fail('Test Proc', "select nex_move_payment('%s','%s','Wrong course picked at entry',true)" % (D1, E1b), 'only an admin can move a possible duplicate', 'Processing cannot move a duplicate')
must_ok('Test YA One', "select nex_move_payment('%s','%s','Wrong course picked at entry',true)" % (D1, E1b), 'a Yatra admin can move a duplicate with the tick')

# 3. own payment: not verified or handover-checked by the person who added it
B1 = pay(30, status='pending_verification', by='Test YA One')
must_fail('Test YA One', "select nex_verify_payment('%s','confirmed')" % B1, 'someone else has to verify', 'a Yatra admin cannot verify their own bank payment')
must_ok('Test YA Two', "select nex_verify_payment('%s','confirmed')" % B1, 'another admin can')
C1 = pay(40, status='confirmed', by='Test YA One', handover='awaiting', method='Cash')
must_fail('Test YA One', "select nex_verify_cash_handover('%s')" % C1, 'different admin has to check the handover', 'a Yatra admin cannot check their own cash')
must_ok('Test Hub', "select nex_verify_cash_handover('%s')" % C1, 'another admin can')
C2 = pay(41, status='confirmed', handover='awaiting', method='Cash')
must_ok('Test YA One', "select nex_verify_cash_handover('%s')" % C2, 'an imported cash payment (no creator) can still be checked')

# 3b. a payment changed to Cash after it was added waits for the handover check (it used to keep no handover status)
AG = str(uuid.uuid4())
must_ok('Test Proc', "insert into nex_payments (id, student_id, enrolment_id, amount, paid_on, method) values ('%s','%s','%s',50,'2026-12-03','Agent')" % (AG, S1, E1), 'Processing adds an Agent payment')
ok('an Agent payment has no handover', su("select coalesce(handover_status,'-') from nex_payments where id='%s'" % AG) == '-')
must_ok('Test Proc', "update nex_payments set method = 'Cash' where id = '%s'" % AG, 'and changes it to Cash')
ok('it now waits for the handover check', su("select handover_status from nex_payments where id='%s'" % AG) == 'awaiting')
must_ok('Test Proc', "update nex_payments set handover_status = 'verified', note = 'x' where id = '%s'" % AG, 'a direct update is accepted but')
ok('cannot mark it checked', su("select handover_status from nex_payments where id='%s'" % AG) == 'awaiting')
must_ok('Test Proc', "update nex_payments set method = 'Cash', note = 'y' where id = '%s'" % AG, 'saving it again as Cash')
ok('changes nothing', su("select handover_status from nex_payments where id='%s'" % AG) == 'awaiting')

# 4. weekly reports: hub admins any team, leads their own team only, Yatra admins no longer every team
must_ok('Test Hub', "insert into placement_weekly values ('Placement','2026-12-14','hub')", 'a hub admin writes any team')
must_ok('Test Place Lead', "update placement_weekly set notes='lead' where team='Placement'", 'the Placement lead writes their own team')
must_ok('Test YA One', "update placement_weekly set notes='ya lead' where team='Placement'", 'a Yatra admin who leads Placement writes Placement')
ok('that update landed', su("select notes from placement_weekly where team='Placement'") == 'ya lead')
must_fail('Test YA Two', "insert into placement_weekly values ('Placement','2026-12-21','x')", 'row-level security', 'a Yatra admin from another team cannot add a Placement week')
call('Test YA Two', "update placement_weekly set notes='hijack' where team='Placement'")
ok('nor change one', su("select notes from placement_weekly where team='Placement'") == 'ya lead')

# 5. the two delete rules
su("insert into nex_logbook_handouts (created_by, created_at) values ('Someone Else', now() - interval '1 day')"); su("insert into nex_placement_email_log default values")
call('Test Proc', "delete from nex_logbook_handouts"); ok('Processing cannot delete an old handout', su("select count(*) from nex_logbook_handouts") == '1')
must_ok('Test YA One', "delete from nex_logbook_handouts", 'a Yatra admin deletes it'); ok('gone', su("select count(*) from nex_logbook_handouts") == '0')
call('Test Proc', "delete from nex_placement_email_log"); ok('Processing cannot delete a placement email log row', su("select count(*) from nex_placement_email_log") == '1')
must_ok('Test YA Two', "delete from nex_placement_email_log", 'a Yatra admin can'); ok('gone too', su("select count(*) from nex_placement_email_log") == '0')

# 6. choosing admins is untouched by this file (guard_staff_admin_flags is not in it)
ok('backup holds 11 functions', su("select count(*) from zz_admin_parity_bak") == '11')
ok('authenticated cannot read the backup', not call('Test Hub', 'select count(*) from zz_admin_parity_bak')[0])
print('scratch checks passed: %d' % passed)
