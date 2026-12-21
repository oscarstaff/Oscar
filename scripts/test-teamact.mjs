// Tests: the "What the team has been up to" card on the Overview (pipeline/pl-teamact.js).
// The wording of each line, the card hiding itself until the SQL is in, the team choice going to the database only for admins, escaping, Show more and the person filter.
// Stubbed helpers and a tiny stand-in for the page, no network, no browser. The database side is checked by scripts/scratch-pg/run-team-activity.sh.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const src = fs.readFileSync('pipeline/pl-teamact.js', 'utf8');
const ctx = { Array, Set, Map, String, Number, Math, Date, Object, Promise, Error, JSON, console, encodeURIComponent };
vm.createContext(ctx);
vm.runInContext([
  'function esc(v){ return String(v == null ? "" : v).replace(/[&<>"\']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", \'"\': "&quot;", "\'": "&#39;" }[c])); }',
  'function ico(n){ return "<i>" + n + "</i>"; } function fmtDT(v){ return "DT:" + v; } function initials(s){ return String(s).split(" ").map(w => w[0]).join(""); }',
  'function ordinal(n){ return n + (n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"); }',
  'function empty(t, s){ return "<empty>" + esc(t) + "</empty>"; }',
  'var STATUS = { enrolment: { processed: "Processed" }, processing: { draft_made: "Draft made" }, payment_queue: {}, booking: { attended: "Attended" } };',
  'function statusLabel(c, k){ return (STATUS[c] || {})[k] || k; }',
  'var PLC_STATUS = [{ key: "plc_nyc", label: "Not decided" }, { key: "plc_interested", label: "Yes" }];',
  'var ME = { admin: false }, UNDO = { mute: 0 }, AFTER = [];',
  'function afterRender(f){ AFTER.push(f); }',
  /* the page: elements by id; innerHTML is kept as text; querySelectorAll finds the person buttons in it */
  'var DOM = {};',
  'function el(id){ const e = { id, innerHTML: "", gone: false, remove(){ e.gone = true; delete DOM[id]; }, querySelectorAll(sel){ if (sel !== ".nx-ta-person") return []; const out = []; const re = /data-who="([^"]*)"/g; let m; while ((m = re.exec(e.innerHTML))) out.push({ dataset: { who: m[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, \'"\') }, onclick: null }); e._people = out; return out; } }; DOM[id] = e; return e; }',
  'function $(sel){ const id = sel.replace(/^#/, ""); if (DOM[id]) return DOM[id]; if ((id === "taMore" || id === "taTeam") && DOM.taBody && DOM.taBody.innerHTML.includes(\'id="\' + id + \'"\')) return el(id); return null; }',
  'var CALLS = [], ANSWER = null, FAIL = null;',
  'async function api(path){ CALLS.push({ path, mute: UNDO.mute }); if (FAIL) { const e = new Error(FAIL.msg); e.status = FAIL.status; throw e; } return { json: async () => JSON.parse(JSON.stringify(ANSWER)) }; }',
  src.replace(/^'use strict';/, '').replace(/^const /gm, 'var ')
].join('\n'), ctx);
const R = s => vm.runInContext(s, ctx);
let n = 0; const ok = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const page = () => { R('DOM = {}; el("taCard"); el("taBody"); el("taPick");'); };
const item = o => Object.assign({ at: new Date().toISOString(), who: 'Ana Test', team: 'Processing', kind: 'lead_added', detail: null, student_id: 's1', student: 'Sita One', n: 1 }, o);
const phrase = o => R('taPhrase(' + JSON.stringify(item(o)) + ')');

await ok('wording of the lines', () => {
  assert.equal(phrase({}), 'added a lead');
  assert.equal(phrase({ kind: 'stage', detail: 'processed' }), 'moved an enrolment to Processed');
  assert.equal(phrase({ kind: 'processing', detail: 'draft_made' }), 'set processing to Draft made');
  assert.equal(phrase({ kind: 'placement_status', detail: 'plc_interested' }), 'set placement status to Yes');
  assert.equal(phrase({ kind: 'placement_status', detail: null }), 'set placement status to Not decided');
  assert.equal(phrase({ kind: 'payment_verified', detail: 'confirmed' }), 'verified a bank payment');
  assert.equal(phrase({ kind: 'payment_verified', detail: 'rejected' }), 'marked a payment not received');
  assert.equal(phrase({ kind: 'email', detail: 'lead_followup:2' }), 'sent the 2nd follow-up email');
  assert.equal(phrase({ kind: 'followup_done', detail: 'lead_cycle:1' }), 'did the 1st lead follow-up');
  assert.equal(phrase({ kind: 'followup_done', detail: 'class_followup' }), 'did a class follow-up');
  assert.equal(phrase({ kind: 'attendance', detail: 'attended' }), 'marked a class booking Attended');
  assert.equal(phrase({ kind: 'placement_plan', detail: 'no' }), 'set the placement plan to No');
  assert.equal(phrase({ kind: 'something_new' }), 'made a change');
  // bulk: several lines folded into one with no student
  assert.equal(phrase({ kind: 'payment_added', n: 312, student: null, student_id: null }), 'recorded 312 payments');
  assert.equal(phrase({ kind: 'stage', detail: 'processed', n: 7, student: null }), 'moved 7 enrolments to Processed');
  // the same person doing it twice to one student is not bulk wording
  assert.equal(phrase({ kind: 'payment_added', n: 2 }), 'recorded a payment');
  // every kind the database sends has its own words
  const sql = fs.readFileSync('scripts/sql/team-activity.sql', 'utf8');
  const kinds = new Set([...sql.matchAll(/array\['([a-z_]+)'/g)].map(m => m[1]).concat([...sql.matchAll(/'(followup_done|followup_added|note|call|email)'/g)].map(m => m[1])));
  assert.ok(kinds.size >= 30, 'kinds read from the SQL: ' + kinds.size);
  for (const k of kinds) assert.notEqual(phrase({ kind: k }), 'made a change', 'no words for ' + k);
});

await ok('the card hides itself until the SQL is in, and asks again after 5 minutes', async () => {
  page(); R('TA.off = false; FAIL = { status: 404, msg: "Could not find the function" }; CALLS = [];');
  await R('teamActLoad()');
  assert.equal(R('DOM.taCard'), undefined, 'card removed');
  assert.equal(R('TA.off'), true);
  assert.equal(R('teamActCard()'), '', 'not drawn again straight away');
  R('TA.offAt = Date.now() - 6 * 60000; AFTER = [];');
  assert.match(R('teamActCard()'), /What the team has been up to/);
  assert.equal(R('AFTER.length'), 1, 'loads after the page is up');
  R('FAIL = null');
});

await ok('a refusal shows its message in the card and does not hide it', async () => {
  page(); R('TA.off = false; FAIL = { status: 403, msg: "You don\'t have permission to do that." };');
  await R('teamActLoad()');
  assert.ok(R('DOM.taCard') && !R('DOM.taCard.gone'));
  assert.match(R('DOM.taBody.innerHTML'), /permission/);
  R('FAIL = null');
});

await ok('the team choice reaches the database only for admins; the read never counts as a save', async () => {
  R('ANSWER = { scope: "team", team: "Processing", teams: null, people: [], items: [] };');
  page(); R('ME.admin = false; TA.team = "Enrolment"; CALLS = [];');
  await R('teamActLoad()');
  assert.equal(R('CALLS[0].path'), 'rpc/nex_team_activity?p_days=7&p_limit=40');
  assert.equal(R('CALLS[0].mute'), 1, 'Undo stays on screen');
  assert.equal(R('UNDO.mute'), 0);
  page(); R('ME.admin = true; TA.team = "Evershine & Co"; CALLS = [];');
  await R('teamActLoad()');
  assert.equal(R('CALLS[0].path'), 'rpc/nex_team_activity?p_days=7&p_limit=40&p_team=Evershine%20%26%20Co');
  R('TA.team = ""; ME.admin = false;');
});

await ok('the feed: names escaped, student linked, scope said, Show more past 8, the person filter', async () => {
  const items = [item({ who: '<b>Eve</b> X', student: '<img src=x>', kind: 'note' })].concat(Array.from({ length: 11 }, (_, i) => item({ who: i % 2 ? 'Ben Test' : 'Ana Test', student_id: 's' + i, student: 'Stu ' + i })));
  items.push(item({ kind: 'payment_added', n: 40, student: null, student_id: null }));
  R('ANSWER = ' + JSON.stringify({ scope: 'team', team: 'Processing', teams: null, people: [{ who: 'Ana Test', today: 7, week: 9, last_at: '2026-12-20' }, { who: 'Ben Test', today: 0, week: 5, last_at: '2026-12-19' }, { who: '<b>Eve</b> X', today: 1, week: 1, last_at: '2026-12-18' }], items }) + ';');
  page(); R('TA.who = ""; TA.more = false;');
  await R('teamActLoad()');
  const h = R('DOM.taBody.innerHTML');
  assert.ok(!h.includes('<img src=x>') && !h.includes('<b>Eve</b>'), 'escaped');
  assert.match(h, /&lt;img src=x&gt;/);
  assert.match(h, /href="#\/students\/s0"/);
  assert.match(h, /Processing team · last 7 days/);
  assert.match(h, /7 today/); assert.match(h, /quiet today/);
  assert.equal((h.match(/<li>/g) || []).length, 8);
  assert.match(h, /Show 5 more/);
  assert.equal(R('DOM.taPick.innerHTML'), '', 'no team list for non-admins');
  R('TA.more = true; taPaint();');
  assert.equal((R('DOM.taBody.innerHTML').match(/<li>/g) || []).length, 13);
  assert.match(R('DOM.taBody.innerHTML'), /<b>Ana<\/b> recorded 40 payments<time/, 'bulk line, no student');
  assert.match(R('DOM.taBody.innerHTML'), /Show less/);
  R('TA.more = false; TA.who = "Ben Test"; taPaint();');
  const b = R('DOM.taBody.innerHTML');
  assert.equal((b.match(/<li>/g) || []).length, 5);
  assert.ok(!/Ana<\/b> added/.test(b));
  R('TA.who = "Nobody"; taPaint();');
  assert.match(R('DOM.taBody.innerHTML'), /Nothing from Nobody this week/);
  R('TA.who = "";');
});

await ok('admins: the team list, everyone, and each line says the team', async () => {
  R('ANSWER = ' + JSON.stringify({ scope: 'all', team: null, teams: ['Enrolment', 'Processing'], people: [{ who: 'Ana Test', team: 'Processing', today: 1, week: 1, last_at: 'x' }], items: [item({})] }) + ';');
  page(); R('ME.admin = true; TA.team = "";');
  await R('teamActLoad()');
  assert.match(R('DOM.taPick.innerHTML'), /<option value="">All teams<\/option><option value="Enrolment">/);
  assert.match(R('DOM.taBody.innerHTML'), /Everyone · last 7 days/);
  assert.match(R('DOM.taBody.innerHTML'), /ago · Processing<\/time>|just now · Processing<\/time>/);
  R('ME.admin = false;');
});

await ok('no team set: the card says it shows only you', async () => {
  R('ANSWER = { scope: "me", team: null, teams: null, people: [], items: [] };');
  page(); await R('teamActLoad()');
  assert.match(R('DOM.taBody.innerHTML'), /Just you \(no team set on your profile\)/);
  assert.match(R('DOM.taBody.innerHTML'), /Nothing yet this week/);
});

await ok('the Overview draws the card in its right-hand column and the loader lists the file before pl-start', () => {
  const st = fs.readFileSync('pipeline/pl-students.js', 'utf8'), html = fs.readFileSync('nex.html', 'utf8');
  assert.match(st, /'<\/div>' \+ teamActCard\(\) \+ '<\/div>'/);
  assert.match(html, /'pl-live','pl-teamact','pl-start'/);
});

console.log(n + ' team activity checks passed');
