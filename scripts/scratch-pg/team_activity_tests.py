# Scratch-Postgres checks of scripts/sql/team-activity.sql. Run by run-team-activity.sh. Fake names only. Never touches a real database.
import subprocess, sys, json, uuid, os

DIR = os.environ.get('PT_DIR', '/tmp/tab')
B = '/usr/lib/postgresql/16/bin/psql'
BASE = [B, '-h', DIR, '-p', '5544', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1']

def su(sql):
    r = subprocess.run(['runuser', '-u', 'postgres', '--'] + BASE + ['-d', 'scratch', '-c', sql], capture_output=True, text=True)
    if r.returncode != 0: raise Exception('SU FAILED: ' + r.stderr + '\n' + sql)
    return r.stdout.strip()

U = {}
def mk(name, team, hub=False, yat=False):
    u = str(uuid.uuid4()); U[name] = u
    su("insert into staff_credentials values ('%s',%s,'%s')" % (name, "'%s'" % team if team is not None else 'null', u))
    su("insert into staff_settings values ('%s',%s,%s)" % (name, 'true' if hub else 'false', 'true' if yat else 'false'))

def call(user, sql, role='authenticated'):
    sub = U.get(user, '')
    script = "set role %s;\nselect set_config('request.jwt.claim.sub','%s',false) \\g /dev/null\n%s\n" % (role, sub, sql)
    r = subprocess.run(BASE + ['-U', 'authenticator', '-d', 'scratch'], input=script, capture_output=True, text=True)
    return r.returncode == 0, r.stdout.strip(), r.stderr.strip()

def act(user, args=''):
    ok_, out, err = call(user, 'select public.nex_team_activity(%s);' % args)
    if not ok_: raise Exception(user + ': ' + err)
    return json.loads(out)

passed = 0
def ok(name, cond, extra=''):
    global passed
    if not cond:
        print('FAIL ' + name + ' ' + str(extra)); sys.exit(1)
    passed += 1

mk('Ana Test', 'Processing'); mk('Ben Test', ' processing '); mk('Cal Test', 'Enrolment'); mk('Dee Test', None)
mk('Adm Test', 'Enrolment', yat=True); mk('Hub Test', None, hub=True)

S = {k: str(uuid.uuid4()) for k in ['s1', 's2', 's3', 's4']}
E1 = str(uuid.uuid4())
su("insert into nex_students values ('%s','Sita','One',null),('%s','Ram','Two',null),('%s','Gone','Three',now()),('%s','Hari','Four',null)" % (S['s1'], S['s2'], S['s3'], S['s4']))
su("insert into nex_enrolments values ('%s','%s')" % (E1, S['s1']))

def aud(t, row, action, who, new=None, old=None, at="now()"):
    su("insert into nex_audit(table_name,row_id,action,changed_by,changed_at,old_row,new_row) values ('%s','%s','%s',%s,%s,%s,%s)" % (
        t, row, action, "'%s'" % who if who else 'null', at,
        "'%s'::jsonb" % json.dumps(old) if old is not None else 'null', "'%s'::jsonb" % json.dumps(new) if new is not None else 'null'))

# Ana adds a lead: the student and its enrolment in one save
aud('nex_students', S['s1'], 'INSERT', 'Ana Test', {'id': S['s1'], 'first_name': 'Sita'})
aud('nex_enrolments', E1, 'INSERT', 'Ana Test', {'id': E1, 'student_id': S['s1']})
# Ben moves the stage of that enrolment; the queue row has no student_id, only the enrolment
aud('nex_enrolments', E1, 'UPDATE', 'Ben Test', {'id': E1, 'student_id': S['s1'], 'stage': 'processed'}, {'id': E1, 'student_id': S['s1'], 'stage': 'docs_completed'}, at="now() - interval '10 minutes'")
# Ana processes it later: the queue step and the stage it moves are one line (processing)
aud('nex_payment_queue', q2 := str(uuid.uuid4()), 'UPDATE', 'Ana Test', {'id': q2, 'enrolment_id': E1, 'processing_step': 'processed'}, {'id': q2, 'enrolment_id': E1, 'processing_step': 'ready_to_process'}, at="now() - interval '30 minutes'")
aud('nex_enrolments', E1, 'UPDATE', 'Ana Test', {'id': E1, 'student_id': S['s1'], 'stage': 'processed'}, {'id': E1, 'student_id': S['s1'], 'stage': 'docs_completed'}, at="now() - interval '30 minutes' + interval '1 second'")
q = str(uuid.uuid4())
aud('nex_payment_queue', q, 'UPDATE', 'Ben Test', {'id': q, 'enrolment_id': E1, 'processing_step': 'draft_made'}, {'id': q, 'enrolment_id': E1, 'processing_step': 'draft_not_made'})
# an update that changes nothing we show (updated_at only on a table we skip) and a mail queue row we skip
aud('nex_welcome_mail', S['s1'], 'INSERT', 'Ana Test', {'student_id': S['s1']})
# Cal records a payment
p = str(uuid.uuid4())
aud('nex_payments', p, 'INSERT', 'Cal Test', {'id': p, 'student_id': S['s2'], 'amount': 987654.21})
# Ana imports 10 payments in one minute
for i in range(10):
    sid = str(uuid.uuid4()); su("insert into nex_students values ('%s','Imp','%d',null)" % (sid, i))
    pid = str(uuid.uuid4()); aud('nex_payments', pid, 'INSERT', 'Ana Test', {'id': pid, 'student_id': sid, 'amount': 1}, at="date_trunc('minute', now()) + interval '%d seconds'" % (i * 2))
# rows that must not show
aud('nex_payments', str(uuid.uuid4()), 'INSERT', None, {'student_id': S['s2']})                     # database rule / import by key
aud('nex_student_details', S['s2'], 'UPDATE', 'Ana Test', {'student_id': S['s2'], 'usi': 'B'}, {'student_id': S['s2'], 'usi': 'A'})   # personal details
aud('nex_students', S['s4'], 'INSERT', 'Ben Test', {'id': S['s4']}, at="now() - interval '10 days'")   # outside the week
# Ben archives a student who is now deleted: the line shows, the name does not
aud('nex_students', S['s3'], 'UPDATE', 'Ben Test', {'id': S['s3'], 'deleted_at': '2026-12-20T00:00:00Z'}, {'id': S['s3'], 'deleted_at': None})
# other sources
su("insert into nex_followups(student_id,kind,done_at,done_by) values ('%s','payment',now(),'Cal Test')" % S['s2'])
su("insert into nex_followups(student_id,kind,created_by) values ('%s','lead_cycle','Cal Test')" % S['s2'])       # automatic cycle: not shown as added
su("insert into nex_student_notes(student_id,body,created_by) values ('%s','private words','Dee Test')" % S['s2'])
su("insert into call_log(student_id,logged_by) values ('%s','Ben Test'),(null,'Ben Test')" % S['s4'])
su("insert into nex_email_log(student_id,kind,sent_by) values ('%s','followup','Adm Test')" % S['s4'])
# Cal sends a follow-up email that closes the follow-up: one line, the email, with its step
su("insert into nex_followups(student_id,kind,done_at,done_by) values ('%s','lead_cycle',now(),'Cal Test')" % S['s4'])
su("insert into nex_email_log(student_id,kind,step,sent_by) values ('%s','lead_followup',2,'Cal Test')" % S['s4'])
# automatic names are never shown
su("insert into nex_followups(student_id,kind,done_at,done_by) values ('%s','lead_cycle',now(),'Nex (now a student)')" % S['s4'])
aud('nex_students', S['s4'], 'UPDATE', 'Nex (form)', {'id': S['s4'], 'phone': '2'}, {'id': S['s4'], 'phone': '1'})

def whos(r): return sorted(set(i['who'] for i in r['items']))
def kinds(r, who=None): return [i['kind'] for i in r['items'] if who is None or i['who'] == who]

# --- Ana (Processing) sees Processing only, whatever she asks for
r = act('Ana Test')
ok('ana scope', r['scope'] == 'team' and r['team'] is not None and r['team'].strip().lower() == 'processing', r)
ok('ana people', whos(r) == ['Ana Test', 'Ben Test'], whos(r))
ok('ana no teams list', r['teams'] is None, r['teams'])
r2 = act('Ana Test', "'Enrolment'")
ok('ana cannot pick another team', whos(r2) == ['Ana Test', 'Ben Test'], whos(r2))
# one save, one line: the lead, not its enrolment
ana = [i for i in r['items'] if i['who'] == 'Ana Test']
ok('lead once', [i['kind'] for i in ana].count('lead_added') == 1 and 'enrolment_added' not in kinds(r), kinds(r))
lead = [i for i in ana if i['kind'] == 'lead_added'][0]
ok('lead names student', lead['student'] == 'Sita One' and lead['student_id'] == S['s1'], lead)
# bulk import is one line with no student
bulk = [i for i in ana if i['kind'] == 'payment_added']
ok('bulk one line', len(bulk) == 1 and bulk[0]['n'] == 10 and bulk[0]['student_id'] is None and bulk[0]['student'] is None, bulk)
# stage line carries the stage key and the student via the enrolment
st = [i for i in r['items'] if i['kind'] == 'stage']
ok('stage', len(st) == 1 and st[0]['detail'] == 'processed' and st[0]['student'] == 'Sita One', st)
pr = [i for i in r['items'] if i['kind'] == 'processing' and i['who'] == 'Ben Test']
ok('ana processing, no stage line of hers', [i['detail'] for i in r['items'] if i['who'] == 'Ana Test' and i['kind'] in ('processing', 'stage')] == ['processed'], r['items'])
ok('queue row resolves student through enrolment', len(pr) == 1 and pr[0]['student_id'] == S['s1'] and pr[0]['detail'] == 'draft_made', pr)
# skipped things
ok('no welcome mail line', 'welcome' not in json.dumps(r))
ok('no personal details', all(i['kind'] != 'record_updated' or i['who'] != 'Ana Test' for i in r['items']))
ok('no old rows', not any(i['kind'] == 'lead_added' and i['who'] == 'Ben Test' for i in r['items']))
arch = [i for i in r['items'] if i['kind'] == 'archived']
ok('deleted student shows no name', len(arch) == 1 and arch[0]['student'] is None and arch[0]['student_id'] is None, arch)
ok('student-linked call only', kinds(r, 'Ben Test').count('call') == 1, kinds(r, 'Ben Test'))
ok('no amounts or note text', '987654' not in json.dumps(r) and 'private words' not in json.dumps(r))
pp = {x['who']: x for x in r['people']}
ok('people counts', pp['Ana Test']['today'] == 12 and pp['Ben Test']['week'] >= 4, r['people'])

# --- Cal (Enrolment) sees Cal and Adm (also Enrolment), never Processing
r = act('Cal Test')
ok('cal people', whos(r) == ['Adm Test', 'Cal Test'], whos(r))
ok('cal follow-up done, cycle not added', kinds(r, 'Cal Test').count('followup_done') == 1 and 'followup_added' not in kinds(r), kinds(r))
em = [i for i in r['items'] if i['kind'] == 'email' and i['who'] == 'Cal Test']
ok('email absorbs the follow-up it closes', len(em) == 1 and em[0]['detail'] == 'lead_followup:2' and em[0]['student'] == 'Hari Four', em)
ok('processing absorbs stage', len([i for i in act('Ana Test')['items'] if i['kind'] == 'stage']) == 1)

# --- Dee (no team) sees only Dee
r = act('Dee Test')
ok('dee me only', r['scope'] == 'me' and whos(r) == ['Dee Test'], r)

# --- admins see everyone, or one team
r = act('Adm Test')
ok('no automatic names', not any(i['who'].startswith('Nex') for i in r['items']) and not any(x['who'].startswith('Nex') for x in r['people']), whos(r))
ok('admin all', r['scope'] == 'all' and whos(r) == ['Adm Test', 'Ana Test', 'Ben Test', 'Cal Test', 'Dee Test'], whos(r))
ok('admin teams list', isinstance(r['teams'], list) and 'Enrolment' in r['teams'], r['teams'])
r = act('Hub Test', "' Processing'")
ok('hub admin one team', r['scope'] == 'team' and whos(r) == ['Ana Test', 'Ben Test'], whos(r))
r = act('Adm Test', 'null, 7, 3')
ok('limit', len(r['items']) == 3)

# --- refused
o, out, err = call('Ana Test', 'select public.nex_team_activity();', role='anon')
ok('anon refused', not o and 'permission denied' in err, err)
su('update nex_config set open = false')
o, out, err = call('Ana Test', 'select public.nex_team_activity();')
ok('no Yatra access refused', not o and 'access' in err, err)
su('update nex_config set open = true')
o, out, err = call('Ana Test', 'select public.nex_activity_kind(\'a\',\'b\',null,null);')
ok('helper not callable', not o and 'permission denied' in err, err)
U['Nobody'] = str(uuid.uuid4())
o, out, err = call('Nobody', 'select public.nex_team_activity();')
ok('unknown login refused', not o, err)

print('team-activity: %d checks passed' % passed)
