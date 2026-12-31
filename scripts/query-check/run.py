#!/usr/bin/env python3
"""Query check: opens every Yatra page in a browser and sends its REAL requests to an empty copy of the live database.
A request the database refuses (a column, table, link or function that is not there, or a sort on something that was not read) fails the check.

  python3 scripts/query-check/run.py STRUCTURE.json [--only /payments] [--fast] [--verbose]

STRUCTURE.json is the answer of structure.sql, run on the live project (read only, no student details). Keep it outside the repo.
Needs PostgreSQL 16, the PostgREST program (POSTGREST=/path) and Playwright with Chrome. Made-up rows only: nothing here can reach the live database.
All pages: about 9 minutes. --fast (opens every page, presses nothing): about 1. --only: just the pages whose address starts like that."""
import base64, hashlib, hmac, http.server, json, os, re, shutil, socket, subprocess, sys, tempfile, threading, time, urllib.request, urllib.error
from functools import partial
from urllib.parse import unquote
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE)); sys.path.insert(0, HERE)
import build
from playwright.sync_api import sync_playwright

args = [a for a in sys.argv[1:] if not a.startswith('--')]; only = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else ''; fast = '--fast' in sys.argv
BIN = os.environ.get('PGBIN', '/usr/lib/postgresql/16/bin'); PGRST = os.environ.get('POSTGREST', '/opt/postgrest')
SECRET = 'only-for-the-empty-copy-0123456789abcdef'; U = build.U
def port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p
def b64(x): return base64.urlsafe_b64encode(x if isinstance(x, bytes) else json.dumps(x).encode()).rstrip(b'=').decode()
def jwt(n):
    h = b64({'alg': 'HS256', 'typ': 'JWT'}) + '.' + b64({'sub': U(n), 'role': 'authenticated', 'aal': 'aal2', 'session_id': U(n), 'exp': int(time.time()) + 86400})
    return h + '.' + b64(hmac.new(SECRET.encode(), h.encode(), hashlib.sha256).digest())

ROUTES = ['/', '/students', '/leads', '/search?q=Test1', '/students/' + U(1), '/payments?view=all', '/payments?view=drafts', '/payments?view=drafts&sub=ready', '/payments?view=processed', '/payments?view=verify', '/payments?view=cash', '/payments?view=unmatched',
          '/payments?view=transfers', '/payments?view=autoreview', '/firstaid', '/firstaid/' + U(1), '/visitors', '/placement', '/placement/aged-care/others', '/placement/aged-care/' + U(1), '/tasks', '/calls', '/documents', '/logbooks', '/teamreport',
          '/convreport', '/sentemails', '/cashemails', '/quizzes', '/achievements', '/profile', '/staff/Ben%20Test', '/admin']
PEOPLE = [(1, 'Asha Test', 'Accounts', True), (2, 'Ben Test', 'Enrolment', False)]
# refused = the request itself is wrong. PGRST1xx and 2xx: the server cannot read it or cannot find a table, link or function. 42xxx: the database cannot find or match something. 42501 is a "you may not do this", which is an answer.
def refused(status, body):
    try: c = str(json.loads(body).get('code') or '')
    except Exception: return status == 404
    return (c.startswith(('PGRST1', 'PGRST2')) and c not in ('PGRST116', 'PGRST103')) or (c.startswith('42') and c != '42501')

def main():
    j = build.load(args[0]); tmp = tempfile.mkdtemp(prefix='qc.'); os.chmod(tmp, 0o777); procs = []
    as_pg = ['runuser', '-u', 'postgres', '--'] if os.geteuid() == 0 else []
    pp, rp, wp = port(), port(), port(); fails, other, asked = {}, {}, set()
    try:
        subprocess.run(as_pg + [BIN + '/initdb', '-D', tmp + '/d', '-A', 'trust', '-U', 'postgres'], check=True, stdout=subprocess.DEVNULL)
        subprocess.run(as_pg + [BIN + '/pg_ctl', '-D', tmp + '/d', '-o', f"-p {pp} -k {tmp} -c listen_addresses='127.0.0.1' -c fsync=off", '-l', tmp + '/log', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
        for n, sql in (('schema', build.schema(j)), ('seed', build.seed(j))):
            r = subprocess.run([BIN + '/psql', '-h', '127.0.0.1', '-p', str(pp), '-U', 'postgres', '-d', 'postgres', '-q'], input=sql, text=True, capture_output=True)
            bad = sorted({l.split('ERROR:', 1)[1].strip()[:160] for l in r.stderr.splitlines() if 'ERROR:' in l and 'already exists' not in l})
            if bad: print(f'copy, {n}: {len(bad)} not loaded'); [print('   ', b) for b in bad[:12]]
        env = dict(os.environ, PGRST_DB_URI=f'postgres://postgres@127.0.0.1:{pp}/postgres', PGRST_DB_SCHEMAS='public', PGRST_DB_EXTRA_SEARCH_PATH='public,extensions', PGRST_DB_ANON_ROLE='anon', PGRST_JWT_SECRET=SECRET, PGRST_SERVER_PORT=str(rp), PGRST_SERVER_HOST='127.0.0.1', PGRST_DB_MAX_ROWS='1000', PGRST_LOG_LEVEL='crit')
        procs.append(subprocess.Popen([PGRST], env=env, stdout=subprocess.DEVNULL, stderr=open(tmp + '/rest.log', 'w')))
        class Q(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *a): pass
        web = http.server.ThreadingHTTPServer(('127.0.0.1', wp), partial(Q, directory=ROOT)); threading.Thread(target=web.serve_forever, daemon=True).start()
        tok = {1: jwt(1), 2: jwt(2)}
        def ask(method, path, headers, data):
            q = urllib.request.Request(f'http://127.0.0.1:{rp}{path}', data=data, method=method, headers=headers)
            try:
                with urllib.request.urlopen(q, timeout=20) as r: return r.status, dict(r.headers), r.read()
            except urllib.error.HTTPError as e: return e.code, dict(e.headers), e.read()
        for _ in range(100):
            try:
                if ask('GET', '/nex_students?limit=1', {'Authorization': 'Bearer ' + tok[1]}, None)[0] == 200: break
            except Exception: pass
            time.sleep(.2)
        else: sys.exit('The request server did not start: ' + open(tmp + '/rest.log').read()[-600:])
        assert refused(*ask('GET', '/nex_payment_queue?select=id,nex_payments!inner(id)&order=nex_payments(created_at).desc', {'Authorization': 'Bearer ' + tok[1]}, None)[::2]), 'the check does not notice a known mistake'
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'))
            for n, who, team, admin in PEOPLE:
                g = b.new_context(viewport={'width': 1440, 'height': 900}, timezone_id='Australia/Sydney').new_page(); g.set_default_timeout(0)
                boot = f"ME.name={json.dumps(who)};ME.admin={json.dumps(admin)};ME.hub={json.dumps(admin)};ME.team={json.dumps(team)};"
                def handle(r):
                    u, q = r.request.url, r.request
                    if u.startswith(f'http://127.0.0.1:{wp}/'):
                        f = u.split('?')[0]
                        if f.endswith(('oldsession.js', 'idleguard.js', 'sessionlimit.js', 'appsession.js')): return r.fulfill(body='', content_type='text/javascript')
                        if f.endswith('pl-start.js'): return r.fulfill(body=boot, content_type='text/javascript')
                        return r.continue_()
                    cors = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*'}
                    m = re.search(r'supabase\.co/rest/v1(/.*)$', u)
                    if not m: return r.fulfill(status=200, headers=cors, body='{}', content_type='application/json') if 'supabase.co' in u else r.abort()
                    if q.method == 'OPTIONS': return r.fulfill(status=200, headers=cors)
                    H = {k: v for k, v in q.headers.items() if k in ('accept', 'content-type', 'prefer', 'range', 'range-unit')}; H['Authorization'] = 'Bearer ' + tok[n]
                    st, rh, body = ask(q.method, m[1], H, q.post_data_buffer)
                    path = unquote(m[1]); asked.add(q.method + ' ' + re.sub(r'[0-9a-f]{8}-[0-9a-f-]{27}', 'ID', path)[:400])
                    if st >= 400:
                        try: e = json.loads(body); why = f"{e.get('code')} {e.get('message')}"
                        except Exception: why = str(st)
                        (fails if refused(st, body) else other).setdefault((path.split('?')[0], re.sub(r'[0-9a-f]{8}-[0-9a-f-]{27}', 'ID', why)[:220]), (who, AT[0], q.method + ' ' + path[:700]))
                    r.fulfill(status=st, headers={**{k: v for k, v in rh.items() if k.lower() in ('content-range', 'content-type')}, **cors}, body=body)
                AT = ['']; g.expose_function('__qcAt', lambda v: AT.__setitem__(0, v)); g.route('**/*', handle)
                ss = json.dumps({'ngate_nex': '1', 'nex_mode': 'own', 'nex_sb_at': tok[n], 'nex_sb_rt': 'r', 'nex_user': who, 'nex_is_admin': '1' if admin else '', 'nex_t0': str(int(time.time() * 1000))})
                g.add_init_script("for(const [k,v] of Object.entries(" + ss + "))sessionStorage.setItem(k,v);localStorage.setItem('nex_tips_v1','1');window.open=()=>null;window.print=()=>{};"
                    "window.__qc={open:0,n:0,_at:'',get at(){return this._at},set at(v){this._at=v;window.__qcAt&&window.__qcAt(v)}};{const f=window.fetch;window.fetch=async(...a)=>{__qc.open++;__qc.n++;try{return await f(...a)}finally{__qc.open--}}}")
                g.goto(f'http://127.0.0.1:{wp}/nex.html'); g.wait_for_timeout(1500)
                g.evaluate("async()=>{document.querySelector('#app').hidden=false;for(const i of ['__gate','lock'])document.getElementById(i)?.remove();try{await loadRef(true)}catch(e){}}")
                js = open(HERE + '/crawl.js').read()
                for u in ROUTES:
                    if only and not u.startswith(only): continue
                    t0, b0 = time.time(), len(asked)
                    try: k = g.evaluate(js, {'route': u, 'depth': 0 if fast else 1, 'max': 0 if fast else 70})
                    except Exception as e: k = 'stopped: ' + str(e)[:120]; g.goto(f'http://127.0.0.1:{wp}/nex.html'); g.wait_for_timeout(1500); g.evaluate("async()=>{document.querySelector('#app').hidden=false;for(const i of ['__gate','lock'])document.getElementById(i)?.remove();try{await loadRef(true)}catch(e){}}")
                    print(f'{who:9} {u[:60]:60} pressed {k}, {len(asked) - b0} new requests, {time.time() - t0:.0f}s', flush=True)
            b.close()
    finally:
        for x in procs: x.terminate()
        subprocess.run(as_pg + [BIN + '/pg_ctl', '-D', tmp + '/d', '-m', 'immediate', 'stop'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); shutil.rmtree(tmp, ignore_errors=True)
    if '--verbose' in sys.argv:
        print(f'\nAnswered no, which can be right (made-up rows): {len(other)}'); [print('  ', k[0], '|', k[1]) for k in other]
    print(f'\n{len(asked)} different requests sent.')
    for (t, why), (who, at, full) in fails.items(): print(f'\nREFUSED {t}\n   {why}\n   where: {at} (as {who})\n   {full}')
    print(f'\nquery check, {PEOPLE[0][1]}: ' + (f'{len(fails)} REFUSED. Do not release.' if fails else 'every request was accepted')); return 1 if fails or len(asked) < (20 if only or fast else 200) else 0

if __name__ == '__main__':
    if not args: sys.exit(__doc__)
    who = os.environ.get('QC_WHO')
    if who: PEOPLE = [x for x in PEOPLE if str(x[0]) == who]; sys.exit(main())
    kids = [subprocess.Popen([sys.executable, __file__] + sys.argv[1:], env=dict(os.environ, QC_WHO=str(x[0]))) for x in PEOPLE]   # an admin and an Enrolment login, side by side
    bad = [k.wait() for k in kids]; print('\nALL: ' + ('REFUSED. Do not release.' if any(bad) else 'passed for both logins')); sys.exit(1 if any(bad) else 0)
