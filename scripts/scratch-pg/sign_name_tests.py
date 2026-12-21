"""Cases for scripts/sql/staff-sign-name.sql, run by run-sign-name.sh on a throwaway Postgres."""
import json, os, shlex, subprocess

PSQL = shlex.split(os.environ["PT_PSQL"])
HERE = os.path.dirname(os.path.abspath(__file__))
TMP = os.environ.get("PT_DIR", HERE)


def q(sql, role=None, ok=True):
    pre = f"set role {role};\n" if role else ""
    r = subprocess.run(PSQL + ["-At", "-c", pre + sql], capture_output=True, text=True)
    if ok and r.returncode != 0:
        raise AssertionError(f"failed: {sql}\n{r.stderr}")
    return r


def lit(v):
    return "null" if v is None else "'" + str(v).replace("'", "''") + "'"


n = 0
cases = json.load(open(os.path.join(TMP, "sign_name_cases.json")))
for c in cases:
    q("delete from public.staff_credentials")
    if c["name"].strip():
        q(f"insert into public.staff_credentials(staff_name, sign_style, sign_last_words) values ({lit(c['name'])}, {lit(c['style'])}, {lit(c['lw'])})")
    got = q(f"select coalesce(public.staff_sign_name({lit(c['name'])}), '')", role="authenticated").stdout.rstrip("\n")
    assert got == c["want"], f"{c}: got {got!r}"
    n += 1
print(f"ok  {n} sign-off name cases match the app")

# a name nobody has: the default style, built from the name given
q("delete from public.staff_credentials")
assert q("select public.staff_sign_name('Nobody Here')", role="authenticated").stdout.strip() == "N. Here"
# only the four styles and 1 or 2 last-name words are allowed
q("insert into public.staff_credentials(staff_name) values ('Testing Yuzu')")
assert q("update public.staff_credentials set sign_style = 'nickname'", ok=False).returncode != 0
assert q("update public.staff_credentials set sign_last_words = 3", ok=False).returncode != 0
# a signed-in person can read and change the two new columns, but still not the password hash
assert q("select sign_style, sign_last_words from public.staff_credentials", role="authenticated").returncode == 0
assert q("update public.staff_credentials set sign_style = 'first', sign_last_words = 2", role="authenticated").returncode == 0
assert q("select password_hash from public.staff_credentials", role="authenticated", ok=False).returncode != 0
# signed-out visitors cannot call it
assert q("select public.staff_sign_name('Testing Yuzu')", role="anon", ok=False).returncode != 0
print("ok  column checks, grants and who can call it")
