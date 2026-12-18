# Scratch-Postgres checks of lead-same-contact-guard-2.sql. Run by run-contact-guard.sh. Fake names only. Never touches a real database.
import os, subprocess, sys, threading, time

DIR = os.environ['PT_DIR']
BASE = ['runuser', '-u', 'postgres', '--', '/usr/lib/postgresql/16/bin/psql', '-h', DIR, '-p', '5545', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1', '-d', 'scratch']

def run(sql):
    r = subprocess.run(BASE + ['-c', sql], capture_output=True, text=True)
    return r.returncode == 0, r.stdout.strip(), r.stderr.strip()

def runfile(f):
    r = subprocess.run(BASE + ['-f', os.path.join(DIR, f)], capture_output=True, text=True)
    if r.returncode != 0: print('FAIL applying ' + f + ': ' + r.stderr); sys.exit(1)

passed = 0
def ok(name, cond, extra=''):
    global passed
    if not cond: print('FAIL ' + name + ' ' + str(extra)); sys.exit(1)
    passed += 1; print('ok  ' + name)

def ins(fn, email=None, phone=None, email2=None, phone2=None, deleted=False):
    v = lambda x: 'null' if x is None else "'" + x + "'"
    return run("insert into nex_students(first_name, email, phone, email2, phone2, deleted_at) values ('%s', %s, %s, %s, %s, %s) returning id"
               % (fn, v(email), v(phone), v(email2), v(phone2), 'now()' if deleted else 'null'))

def refused(res): return (not res[0]) and 'already in Yatra' in res[2]

# the live version first, with two pairs made before it existed (as on the live project)
ins('PairA1', 'pa@x.com', '0400000001'); ins('PairA2', 'pa@x.com', '0400000001')
runfile('lead-same-contact-guard.sql')
runfile('lead-same-contact-guard-2.sql')
runfile('lead-same-contact-guard-2.sql')   # safe to run twice
ok('trigger now fires on insert and on contact edits', 'INSERT OR UPDATE OF email, email2, phone, phone2, deleted_at' in run("select pg_get_triggerdef(oid) from pg_trigger where tgname='t_same_contact_guard'")[1])

# inserts: same rules as before
ok('new lead, nobody like them: added', ins('Ann', 'ann@x.com', '0411 111 111')[0])
r = ins('Ann2', 'ANN@x.com ', '+61411111111'); ok('same email and phone (case, spaces, +61): refused', refused(r), r)
ok('the detail names the email that clashed', 'Email: ann@x.com' in r[2], r[2])
ok('same email, other phone: added (family, agents)', ins('Sib', 'ann@x.com', '0422222222')[0])
ok('same phone, other email: added', ins('Sib2', 'other@x.com', '0411111111')[0])
ok('their second email and second phone count', refused(ins('Ann3', 'zz@x.com', '0499999999', 'ann@x.com', '0411111111')))
ok('no phone: not checked', ins('NoPhone', 'ann@x.com')[0])
ok('a removed record can be added with any contact', ins('Gone', 'ann@x.com', '0411111111', deleted=True)[0])

# edits
ok('ordinary edit with no contact change: saved', run("update nex_students set note='x' where first_name='Ann'")[0])
ok('editing the name only: saved', run("update nex_students set last_name='Lee' where first_name='Ann'")[0])
ins('Bob', 'bob@x.com', '0433333333')
r = run("update nex_students set email='ann@x.com', phone='0411111111' where first_name='Bob'")
ok("edit that copies someone else's email and phone: refused", refused(r), r)
ok('edit that adds a second email making a match: refused', refused(run("update nex_students set email2='ann@x.com', phone2='0411 111 111' where first_name='Bob'")))
ok('edit to a different new phone with no match: saved', run("update nex_students set phone='0433333334' where first_name='Bob'")[0])

# the old pairs stay editable
ok('old pair: editing a note is fine', run("update nex_students set note='y' where first_name='PairA1'")[0])
ok('old pair: changing the phone format only is fine', run("update nex_students set phone='0400 000 001' where first_name='PairA1'")[0])
ok('old pair: adding a second phone is fine', run("update nex_students set phone2='0455555555' where first_name='PairA1'")[0])
ok('old pair: removing one of them is fine', run("update nex_students set deleted_at=now() where first_name='PairA2'")[0])

# restores
r = run("update nex_students set deleted_at=null where first_name='Gone'")
ok('restoring a removed record whose contact is now taken: refused', refused(r), r)
ok('restoring the removed half of an old pair: refused (the other is live)', refused(run("update nex_students set deleted_at=null where first_name='PairA2'")))
run("update nex_students set deleted_at=now() where first_name='PairA1'")
ok('restoring when nobody live has the contact: saved', run("update nex_students set deleted_at=null where first_name='PairA2'")[0])

# two saves at the same moment: the second waits for the first, then is refused
results = {}
def slow_insert():
    results['a'] = run("begin; insert into nex_students(first_name, email, phone) values ('RaceA', 'race@x.com', '0466666666'); select pg_sleep(1.5); commit;")
t = threading.Thread(target=slow_insert); t.start(); time.sleep(0.4)
t0 = time.time(); results['b'] = ins('RaceB', 'race@x.com', '0466666666'); waited = time.time() - t0
t.join()
ok('race: the first save goes in', results['a'][0], results['a'])
ok('race: the second waits for it and is refused', refused(results['b']) and waited > 0.7, (results['b'], waited))
ok('race: only one record exists', run("select count(*) from nex_students where email='race@x.com' and deleted_at is null")[1] == '1')

r = run("insert into nex_students(first_name, email, phone) select 'Imp' || g, 'imp' || g || '@x.com', '05' || lpad(g::text, 8, '0') from generate_series(1, 15000) g")
ok('a 15,000-row import in one statement goes through (the locks are capped)', r[0], r[2][:300])
ok('signed-in users cannot call the function directly', run("select has_function_privilege('authenticated', 'public.nex_block_same_contact()', 'execute')")[1] == 'f')
print('%d passed' % passed)
