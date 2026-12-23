// Fast safety checks run on every PR: no merge-conflict markers, and every inline <script>
// in every .html and every .js file must parse. Catches the "one bad edit breaks the page" class.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';

const root = process.cwd();
const skip = new Set(['node_modules', '.git', 'supabase']);
let bad = 0;
const fail = (m) => { bad++; console.error('FAIL', m); };

function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (skip.has(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(html|js|mjs)$/.test(e.name)) check(p);
  }
}
function check(p) {
  const rel = path.relative(root, p);
  const src = fs.readFileSync(p, 'utf8');
  if (/^(<{7} |={7}$|>{7} )/m.test(src)) fail(`${rel}: merge-conflict markers`);
  if (p.endsWith('.html')) {
    const re = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
    let m, n = 0;
    while ((m = re.exec(src))) {
      const attrs = m[1];
      if (/\bsrc\s*=/.test(attrs)) continue;
      if (/type\s*=\s*["'](?!text\/javascript|module)/i.test(attrs)) continue; // json etc.
      n++;
      try { new vm.Script(m[2], { filename: `${rel}#script${n}` }); }
      catch (e) { fail(`${rel} inline script ${n}: ${e.message}`); }
    }
  } else if (!p.endsWith('.mjs') || true) {
    try { new vm.Script(src.replace(/^#!.*/, ''), { filename: rel }); }
    catch (e) {
      // ES modules (import/export) can't be parsed as scripts; accept those.
      if (!/import|export/.test(e.message + src.slice(0, 4000))) fail(`${rel}: ${e.message}`);
    }
  }
}
walk(root);

// An open Yatra reloads itself when yatra-version.json is higher than its own ?v=, so the two numbers must always move together.
{
  const want = (/nex\.html\?v=(\d+)/.exec(fs.readFileSync(path.join(root, 'index.html'), 'utf8')) || [])[1];
  let have = ''; try { have = String(JSON.parse(fs.readFileSync(path.join(root, 'yatra-version.json'), 'utf8')).v); } catch (e) { have = 'nothing readable'; }
  const code = (/const VR = \{ mine: (\d+),/.exec(fs.readFileSync(path.join(root, 'pipeline', 'pl-live.js'), 'utf8')) || [])[1];
  if (want !== code) fail(`pipeline/pl-live.js says VR.mine ${code} but index.html opens nex.html?v=${want}. Put the same number in both.`);
  if (want !== have) fail(`yatra-version.json says ${have} but index.html opens nex.html?v=${want}. Put the same number in both.`);
}

// YatraLine (nex.html): every inline script must be listed in its Content-Security-Policy by sha256, and the
// loader's file list must match the pl-*.js files on disk (pl-core first, pl-start last).
function checkPipeline() {
  const f = path.join(root, 'nex.html');
  if (!fs.existsSync(f)) return;
  const src = fs.readFileSync(f, 'utf8');
  const csp = (/Content-Security-Policy"\s+content="([^"]*)"/.exec(src) || [])[1] || '';
  const allowed = new Set((/script-src ([^;]*)/.exec(csp) || [, ''])[1].match(/'sha256-[^']+'/g) || []);
  const used = new Set();
  const re = /<script([^>]*)>([\s\S]*?)<\/script>/gi;
  let m, loader = '';
  while ((m = re.exec(src))) {
    if (/\bsrc\s*=/.test(m[1])) continue;
    const h = `'sha256-${crypto.createHash('sha256').update(m[2], 'utf8').digest('base64')}'`;
    used.add(h);
    if (!allowed.has(h)) fail(`nex.html: an inline script is not in the Content-Security-Policy. Its hash is ${h}`);
    if (m[2].includes('PL_FILES')) loader = m[2];
  }
  for (const h of allowed) if (!used.has(h)) fail(`nex.html: Content-Security-Policy lists ${h} but no inline script has that hash (old hash left behind)`);
  const list = ((/PL_FILES=\[([^\]]*)\]/.exec(loader) || [, ''])[1].match(/'([^']+)'/g) || []).map(x => x.slice(1, -1));
  if (!list.length) return fail('nex.html: loader PL_FILES not found');
  if (list[0] !== 'pl-core') fail('nex.html: pl-core must load first');
  if (list[list.length - 1] !== 'pl-start') fail('nex.html: pl-start must load last');
  for (const n of list) if (!fs.existsSync(path.join(root, 'pipeline', n + '.js'))) fail(`nex.html: ${n}.js is in PL_FILES but missing from the repo`);
  for (const n of fs.existsSync(path.join(root, 'pipeline')) ? fs.readdirSync(path.join(root, 'pipeline')) : []) if (/^pl-.*\.js$/.test(n) && !list.includes(n.slice(0, -3))) fail(`pipeline/${n} is in the repo but not in PL_FILES (it will never load)`);
}
// Inactivity sign-out (idleguard.js): all five pages must load it, with the SAME ?v= (a page left on an old copy would sign people out on a different clock).
function checkIdleGuard() {
  const pages = ['index.html', 'nex.html', 'shiftops.html', 'formcraft.html', 'slip.html'];
  const seen = new Map();
  for (const f of pages) {
    const p = path.join(root, f);
    if (!fs.existsSync(p)) { fail(`${f}: page is missing, so it cannot load idleguard.js`); continue; }
    const m = /<script[^>]*\bsrc\s*=\s*["']idleguard\.js\?v=([^"']+)["']/i.exec(fs.readFileSync(p, 'utf8'));
    if (!m) { fail(`${f}: no <script src="idleguard.js?v=N"> (every work app must load the inactivity sign-out)`); continue; }
    seen.set(f, m[1]);
  }
  if (new Set(seen.values()).size > 1) fail(`idleguard.js ?v= differs between pages: ${[...seen].map(([f, v]) => f + '=' + v).join(', ')}`);
  if (!fs.existsSync(path.join(root, 'idleguard.js'))) fail('idleguard.js is missing from the repo root');
}
// Scripts that share one page's global scope must not both declare the same top-level const, let or class:
// the second file then fails to load at all ("Identifier has already been declared"), as Yatra's Team report did on 20 Dec 2026.
function checkSharedScope(label, files) {
  const seen = new Map();
  for (const f of files) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    for (const m of src.matchAll(/^(?:const|let|class)\s+([A-Za-z_$][\w$]*)/gm)) {
      if (seen.has(m[1]) && seen.get(m[1]) !== f) fail(`${label}: top-level ${m[1]} is declared in both ${seen.get(m[1])} and ${f} (the later file will not load)`);
      else seen.set(m[1], f);
    }
  }
}
const inDir = (d, re) => fs.existsSync(path.join(root, d)) ? fs.readdirSync(path.join(root, d)).filter(n => re.test(n)).map(n => path.join(d, n)) : [];
// The help text (pipeline/pl-help.js) is downloaded and read as JSON by the edge function pip-ask, so it must be strict JSON and nothing may follow it.
// Every id is used once, every {{list.key}} is a status the code knows, and every link opens a real page.
function checkHelp() {
  const src = fs.readFileSync(path.join(root, 'pipeline', 'pl-help.js'), 'utf8'), m = /\nconst PIP_HELP = (\[\n[\s\S]*\n\]);\n$/.exec(src);
  if (!m) return fail('pipeline/pl-help.js: PIP_HELP must be the last thing in the file and end with "];"');
  let list; try { list = JSON.parse(m[1]); } catch (e) { return fail(`pipeline/pl-help.js: not strict JSON, so Pip cannot read it: ${e.message}`); }
  const code = inDir('pipeline', /^pl-.*\.js$/).filter(f => !f.endsWith('pl-help.js')).map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
  const routes = [...code.matchAll(/^route\(\/(.+?)\/, async/gm)].map(x => new RegExp(x[1])), seen = new Set(), lists = ['enrolment', 'placement_queue', 'payment_queue'];
  let group = ''; const groups = new Set();
  for (const h of list) {
    const at = `pipeline/pl-help.js (${h && h.id})`;
    if (!h || Object.keys(h).join() !== 'id,group,q,a,link' || !/^[a-z0-9-]+$/.test(h.id) || ![h.group, h.q, h.a].every(x => typeof x === 'string' && x.trim())) { fail(`${at}: needs id, group, q, a and link, in that order`); continue; }
    if (seen.has(h.id)) fail(`${at}: this id is used twice`); seen.add(h.id);
    if (h.group !== group && groups.has(h.group)) fail(`${at}: keep the entries of "${h.group}" together`); group = h.group; groups.add(group);
    for (const t of h.a.match(/\{\{.*?\}\}|[{}]/g) || []) { const k = /^\{\{(\w+)\.(\w+)\}\}$/.exec(t); if (!k || !lists.includes(k[1]) || !new RegExp(`\\b${k[2]}\\b`).test(code)) fail(`${at}: ${t} is not a status Yatra knows`); }
    if (/[{}]/.test(h.q)) fail(`${at}: a question cannot hold a status`);
    if (h.link !== null && !(Array.isArray(h.link) && h.link.length === 2 && typeof h.link[1] === 'string' && /^#\//.test(h.link[0]) && routes.some(r => r.test(h.link[0].slice(1))))) fail(`${at}: the link does not open a page`);
  }
}
checkHelp();
checkSharedScope('Yatra', inDir('pipeline', /^pl-.*\.js$/));
checkSharedScope('Nexus', inDir('.', /^nexus-.*\.js$/));
checkIdleGuard();
checkPipeline();
if (bad) { console.error(`\n${bad} problem(s)`); process.exit(1); }
console.log('check: all pages and scripts parse, no conflict markers');
