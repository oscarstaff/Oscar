'use strict';
/* pl-piplook.js · Yatra · Pip looks up one person: is a question about a person, who is it, and the answer with its card.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* ---------- Pip's lookups ----------
   pipSort decides in the browser, before anything is sent, what a typed question is. Only a how-to question goes to Google (pl-faq.js), with the words that
   could be a name hidden (pipNoNames). A person is looked up here with the staff member's own sign-in: reads only, nothing stored, nothing logged.
   The money, class and document answers come from the same helpers as the record page, so the two always say the same. */
const pipSet = t => new Set(t.split(' '));
/* small words, and words for a person that are not a name */
const PIP_SMALL = pipSet("a an the i im i'm ive me my we our us you your u it its this that these those there who whom whose what when where why which how is isn't isnt are aren't was were be been am do does did didn't didnt don't dont doesn't doesnt has have had hasn't hasnt haven't havent can can't cant could should would to of in on at for from by with about and or but if not no yes so far yet still already now today yesterday tomorrow please pls just only also as then than into up out any all some new called named mr mrs ms miss last week month show see get tell know check find date much many total amount");
const PIP_ONE = pipSet("student student's lead lead's applicant client person he she they him her his hers them their theirs");
/* what can be asked about a person. The first that fits decides which sentence comes first */
const PIP_TOPICS = [['docs', 'doc docs document documents paperwork passport visa checklist'], ['pay', 'paid payed pay pays paying payment payments balance owe owes owed owing fee fees money left outstanding due instalment instalments refund refunds refunded deposit'],
  ['docs', 'missing sent'], ['class', 'class classes booked booking bookings attend attended attendance cpr first aid'], ['place', 'placement placements placed facility'], ['', 'status stage progress course enrolled enrolment qualification processed details record profile info information history']].map(([k, w]) => [k, pipSet(w)]);
const pipTopic = w => PIP_TOPICS.find(t => t[1].has(w));
/* names that are also everyday words */
const PIP_NAMEY = pipSet('will may mark april june august richmond');
/* everyday words that are not in the help text. A word in neither is taken for a name */
const PIP_WORDS = "able pending verify verified hold mail mode everything morning afternoon turned picked weather wifi sydney australian college lunch job shift boss manager word words number numbers logo icon menu menus link links tick access account across address allowed almost already always anymore anything apply arrive arrived australia bank because behind better big bigger blank broken browser came cash certificate chose clicked clicking code colour color company confirming confusing correct correctly crash create created credit cv dark deal detail diff disappeared down dropdown dropped duplicates easy else empty enough enrol enroll enrolling error exactly expiry export extra fail failed fast faster fee file files fill finger finish finished fixed font forgot forgotten found freeze full gives gone got happen happened hard hello help helps hi huge hw icon id important include incorrect information instead invoice job keep keeps kicked laptop late leave letter level light like loading login logout lost main many match maybe meaning mess messed misspelt misspelled mistake mistyped money more most much name names near necessary needs new nothing number off okay online open opened option overpaid part partly password payed people permission phone picture play please possible pressed previous proof properly pull pulled put quickly quit re really refresh refused rejected remember renewal repeat replace reply reserve roster rule safe scan section seems select sent setup shift show showing sick simple sit slow small smaller someone sometimes somewhere soon spelled spelling spelt spot staff stop stuck submit sure swap switch system system's teacher text thank thanks thing things think times trainer tried trouble try trying turn turnup twice typo u unable unpaid update updated upload uploaded useful user username usi visa want wants weird wen went whats wheres whole within without wont worked wrongly year years zoom january february march july september october november december monday tuesday wednesday thursday friday saturday sunday don't dont doesn't doesnt didn't didnt can't cant won't isn't isnt im i'm ive wasn't hasn't hasnt haven't havent couldn't";
let PIP_KNOWN = null;
const pipSplit = t => String(t || '').toLowerCase().replace(/[’‘`]/g, "'").match(/[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}']*/gu) || [];
function pipKnown(w) {
  if (!PIP_KNOWN) PIP_KNOWN = new Set([...PIP_HELP.flatMap(h => pipSplit(h.q + ' ' + h.a + ' ' + h.group)), ...PIP_WORDS.split(' '), ...PIP_SMALL, ...PIP_ONE, ...PIP_TOPICS.flatMap(t => [...t[1]])]);
  return PIP_KNOWN.has(w) || PIP_KNOWN.has(w.replace(/'s?$/, '')) || /^\p{Nd}+(st|nd|rd|th)?$/u.test(w);
}
/* how many letters apart two words are (two swapped letters count as one) */
function pipApart(a, b) {
  const d = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) { d[i] = [i]; for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  } }
  return d[a.length][b.length];
}
/* a known word with a slip in it. Never one with a capital letter: that is more likely a name */
function pipSlip(raw) {
  const w = raw.toLowerCase(), max = w.length > 7 ? 2 : w.length > 4 ? 1 : 0;
  return !!max && raw[0] === w[0] && !pipKnown(w) && [...PIP_KNOWN].some(k => k[0] === w[0] && Math.abs(k.length - w.length) <= max && pipApart(k, w) <= max);
}
/* a how-to question before it is sent: every word that is not a known one becomes [name], and so does a slip or an everyday-word name beside one */
function pipNoNames(text) {
  const part = String(text).split(/(\[\w+\]|[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}'’‘-]*)/u), odd = [], at = part.map((p, i) => i).filter(i => i % 2);
  at.forEach(i => { const p = part[i]; if (p[0] !== '[' && !pipSplit(p).every(pipKnown) && !pipSlip(p)) odd[i] = true; });
  at.forEach((i, n) => {   /* "Mark Sample", or Grace and Will written with a capital in the middle */
    const p = part[i], w = p.toLowerCase().replace(/['’]s$/, ''), prev = (part[at[n - 1]] || '').toLowerCase(), next = at[n + 1];
    if (odd[i] || p[0] === '[') return;
    if (PIP_NAMEY.has(w) ? n && ((odd[next] && !/^(i|to|we|you|can|and)$/.test(prev)) || (/^\p{Lu}\p{Ll}/u.test(p))) : (odd[at[n - 1]] || odd[next]) && pipSlip(p)) odd[i] = 'x';
  });
  return part.map((p, i) => odd[i] ? '[name]' : p).join('').replace(/\[name\](?: \[name\])+/g, '[name]').replace(/\s+/g, ' ').trim();
}
const PIP_VERB = "(?:paid|payed|pay|pays|paying|owe|owes|owing|left|booked|booking|book|attended|attend|come|came|turned|sent|send|submitted|given|provided|started|start|starting|finished|finish|completed|complete|done|enrolled|enrol|got|get|have|had|made|make|missing|still|already|yet|on|in|at|up|going|doing|a|ready|confirmed|approved|need|needs|for|to|not|passed|allocated|placed|been|withdrawn|refunded|processed|overdue|due|waiting)";
const PIP_VERB_END = new RegExp('^' + PIP_VERB + '$');
/* the words where a name should be. A name; 'ask' for someone who is not named ("my student"); '' when it is not a person at all ("the payment") */
function pipSlot(t) {
  let w = String(t || '').trim().split(/\s+/); const low = x => (pipSplit(x)[0] || ''), one = w.some(x => PIP_ONE.has(low(x))) && !/^an? /i.test(t);
  const skip = x => { const l = low(x).replace(/'s$/, ''); return !l || PIP_SMALL.has(l) || PIP_ONE.has(l) || !!pipTopic(l); };
  while (w.length && skip(w[0])) w.shift();
  while (w.length && (skip(w[w.length - 1]) || (w.length > 1 && PIP_VERB_END.test(low(w[w.length - 1]))))) w.pop();
  const name = w.some(x => { const l = low(x).replace(/'s$/, ''); return PIP_NAMEY.has(l) || !pipKnown(l); });
  if (!w.length || !name || w.length > 5 || w.some(x => PIP_SMALL.has(low(x)))) return one ? 'ask' : '';
  return w.join(' ').replace(/['’]s?$/, '').replace(/[?!,;:"]+/g, '').trim();
}
const PIP_LINKED = [   /* where the name is, in the ways people ask */
  new RegExp("^(?:(?:how|what|which|when|where|why)(?: (?!is |are |was |has |have |did |does )[\\w']+){0,2} )?(?:is|are|was|has|have|had|does|do|did|can|isn'?t|hasn'?t|didn'?t|doesn'?t) (.+?) " + PIP_VERB + "\\b", 'i'),
  new RegExp('^(?:when|what|where) will (.+?) ' + PIP_VERB + '\\b', 'i'),
  /^how much (?:money )?(.+?) (?:(?:has|have|is|still|already) )*(?:paid|payed|pay|pays|owes?|owing|left)\b/i,
  /^(?:where|how|who|what about|how about)(?: is| are)? (.+)$/i
];
/* what a typed question is: { kind: 'how' } a how-to, for Google; 'who' one person (name, mail or phone; about: what they want to know; guess: it was only a short phrase);
   'ask' a person without a name; 'many' a count over many people; 'hi', 'thanks', 'ok', 'can' small talk; 'close' none of these */
function pipSort(raw) {
  let s = String(raw || '').normalize('NFKC').replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim().replace(/[\s?!.,;:]+$/, '');
  if (/^(hi|hey|hello|hiya|good (morning|afternoon|evening)|namaste)( there| pip)*$/i.test(s)) return { kind: 'hi' };
  if (/^(thanks|thank you|thankyou|thx|ty|cheers)( so much| very much| a lot| pip)*$/i.test(s)) return { kind: 'thanks' };
  if (/^(ok|okay|k|yes|no|yep|nope|cool|great|good|nice|sure)( thanks| thank you| pip)*$/i.test(s)) return { kind: 'ok' };
  if (/^(help|(what|who) (can|are|do) you( do| answer| help( me)? with| know)?|what can i ask( you| pip)?|what (is|does) pip( do)?|who is pip)$/i.test(s)) return { kind: 'can' };
  for (let was = ''; was !== s;) { was = s; s = s.replace(/^(?:hi|hey|hello|ok|okay|please|pls|pip|and|so)[ ,]+(?=\S)/i, '').replace(/^(?:can|could|would) (?:you|u) /i, '').replace(/^can i (?:see|know|check|get) (?=how much|if|whether|what)/i, '')
    .replace(/^(?:i (?:need|want|would like|wanna)(?: to)? (?:know|see|check|find)|check|tell me|show me|send me|give me|find(?: me)?|look ?up|search(?: for)?|do you know)(?: (?:if|whether|about|out))? (?=\S)/i, '').replace(/^(?:if|whether) (?=\S+ \S)/i, ''); }
  s = s.replace(/^(what|where|when|who|how)'?s /i, '$1 is ');
  const low = s.toLowerCase(), words = pipSplit(s);
  if (/^(how|hw|hwo) (do|does|can|could|to|should|would|will|i|we|you)\b|\b(how|where|what|when|which \w+) (do|can|should) (i|we|you)\b|\bhow to\b/.test(low) || /^(who|what|which \w+) (can|may|should)\b/.test(low) || /^(can|may|could|should|am) (i|we|an?|the|anyone|staff|someone)\b/.test(low) ||
    /^what (does|do) .+ mean$|^what (is|are) an? |^what happens\b|\bdifference between\b/.test(low) || /^why (can'?t|cannot|can|do|don'?t|did|am|is|are) (i|we|my|the|there|it|yatra|you)\b/.test(low) ||
    /^(add|record|move|refund|void|send|delete|remove|change|update|edit|upload|book|cancel|withdraw|undo|reserve|print|export)\b(?!.*\b(status|balance)$)/.test(low)) return { kind: 'how' };
  const about = name => { const rest = pipSplit(s.replace(name, ' ')), t = PIP_TOPICS.find(x => rest.some(w => x[1].has(w))); return t ? t[0] : ''; };
  const mail = /[^\s@<>(),;]+@[^\s@<>(),;]+\.[^\s@<>(),;']+/.exec(s); if (mail) return { kind: 'who', mail: mail[0].toLowerCase(), about: about(mail[0]) };
  const tel = /(?:^|[^\d$])(\+?\(?\d[\d ()-]{5,}\d)/.exec(s); if (tel && !/^\d{1,4}[-/ ]\d{1,2}[-/ ]\d{1,4}$/.test(tel[1]) && cleanPhone(tel[1]).length >= 8) return { kind: 'who', phone: cleanPhone(tel[1]), about: about(tel[1]) };
  let ask = false;
  const slot = (t, no) => { const n = pipSlot(t); if (n === 'ask') ask = true; return n && n !== 'ask' && !(no && no.test(n)) ? { kind: 'who', name: n, about: about(n) } : null; };
  const own = s.split(/'s? /);   /* "is Hope Sample's placement confirmed" */
  if (own.length > 1) {
    const rest = pipSplit(own[own.length - 1]), was = ask, r = rest.length <= 6 && (rest.every(pipKnown) || pipTopic(rest[0])) && slot(own.slice(0, -1).join("' ").replace(/^.*\b(?:is|are|was|has|of|for|about|the)\s+(?=\S)/i, '')); if (r) return r;
    if (!pipTopic(rest[0] || '')) ask = was;
  }
  for (const re of PIP_LINKED) { const m = re.exec(s), r = m && slot(m[1]); if (r) return r; }
  const of = /^(.*) (?:by|for|from|of|about) (.+)$/i.exec(s); if (of && pipSplit(of[1]).length <= 7 && pipSplit(of[1]).every(pipKnown)) { const was = ask, r = slot(of[2]); if (r) return Object.assign(r, { guess: !pipSplit(of[1]).some(pipTopic) }); if (!pipSplit(of[1]).some(pipTopic)) ask = was; }
  const i = words.findIndex(w => pipTopic(w)), short = words.length <= 7;
  if (short && i >= 0) {   /* "robin sample paid", "balance robin sample" */
    const was = ask, no = /^(mark|will|may)$/i, r = (words.slice(i).every(pipKnown) && slot(s.split(' ').slice(0, i).join(' '), no)) || slot(s, no); if (r) return r;
    ask = was;
  }
  if (ask) return { kind: 'ask' };
  if (/^(how (much|many)|who|list|total|everyone|every|all|number of)\b/.test(low) && /\b(paid|pay|unpaid|owes?|owing|enrol\w*|booked|attended|students|leads|people|payments|received|collected)\b/.test(low)) return { kind: 'many' };
  if (words.length && words.length <= 4) { const n = pipSlot(s); if (n && n !== 'ask' && (pipSplit(n).some(w => !pipKnown(w)) || words.every(w => PIP_NAMEY.has(w)))) return { kind: 'who', name: n, about: about(n), guess: true }; }
  if (/^\p{Lu}\p{Ll}+(?: \p{Lu}\p{Ll}+){1,2}$/u.test(s) && !words.some(w => PIP_SMALL.has(w) || PIP_ONE.has(w) || pipTopic(w))) return { kind: 'who', name: s, about: '', guess: true };   /* "Page Small": a name made of everyday words */
  if (words.length && words.every(w => PIP_SMALL.has(w) || PIP_ONE.has(w) || pipTopic(w))) return { kind: words.some(w => pipTopic(w) || PIP_ONE.has(w)) && words.length <= 4 ? 'ask' : words.length > 4 ? 'how' : 'close' };
  return { kind: words.length && (s.match(/[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}']*/gu) || []).every(w => pipKnown(w.toLowerCase()) || pipSlip(w)) ? 'how' : 'close' };
}
/* up to 3 quick questions close to what was typed: shared words, the rarer the better, in the question first and then in its answer */
function pipClose(text) {
  const stem = w => w.replace(/'s$/, '').replace(/(ments?|ings?|ed|es|s)$/, '').slice(0, 7), bag = t => new Set(pipSplit(t).filter(w => w.length > 2 && !PIP_SMALL.has(w)).map(stem));
  const all = PIP_HELP.map(h => ({ id: h.id, q: bag(h.q), a: bag(h.a) })), want = [...bag(String(text).replace(/\[\w+\]/g, ' '))].map(w => ({ w, n: all.filter(h => h.q.has(w) || h.a.has(w)).length })).filter(x => x.n);
  return all.map(h => ({ id: h.id, n: want.reduce((t, x) => t + (h.q.has(x.w) ? 3 : h.a.has(x.w) ? 1 : 0) * Math.log(1 + all.length / x.n), 0) })).filter(h => h.n >= 2.5).sort((a, b) => b.n - a.n).slice(0, 3).map(h => h.id);
}

/* ---------- who is it ---------- */
const PIP_SHOW = 6, PIP_ROWS = 1000;
const pipFold = w => w.replace(/sh/g, 's').replace(/v/g, 'b').replace(/ee/g, 'i').replace(/^bahadur$/, 'bdr');   /* spellings that are often mixed up */
const pipNameOf = r => pipSplit(fullName(r));
function pipPeople(or) { return sel('nex_students', 'select=id,student_no,first_name,last_name,email,phone' + (CT.ready ? ',email2' : '') + '&deleted_at=is.null&or=(' + or + ')&order=first_name,last_name,id&limit=' + PIP_ROWS); }
/* { id }: one person whose name has every word typed (or whose email or phone it is). { pick, total, near }: some to choose from. {}: nobody */
async function pipFind(l) {
  await ctReady();
  const q = safeQ(l.mail || l.phone || l.name), low = q.toLowerCase(), toks = pipSplit(q); if (q.length < 2) return {};
  const rows = await pipPeople(personSearchParts(q, l.phone || '').join(','));
  const hit = rows.filter(r => l.mail ? [r.email, r.email2].some(m => ctLow(m) === low) : l.phone ? cleanPhone(r.phone) === l.phone : toks.length && toks.every(t => pipNameOf(r).includes(t)));
  if (hit.length === 1 && rows.length < PIP_ROWS) return { id: hit[0].id };
  if (rows.length) { const list = hit.length ? hit : rows; return { pick: list.slice(0, PIP_SHOW), total: list.length, near: !hit.length }; }
  if (l.mail || l.phone) return {};
  const some = toks.filter(t => !pipKnown(t));   /* "robin asked": the name on its own */
  for (const ts of some.length && some.length < toks.length ? [toks, some] : [toks]) { const near = await pipNear(ts); if (near.length) return { pick: near.slice(0, PIP_SHOW), total: 0, near: true }; }
  return {};
}
/* nobody has that name: the people whose name is spelled nearly like it, closest first */
async function pipNear(toks) {
  const swap = t => [t, t.replace(/ee/g, 'i'), t.replace(/i/g, 'ee'), t.replace(/sh/g, 's'), t.replace(/s(?!h)/g, 'sh'), t.replace(/v/g, 'b'), t.replace(/b/g, 'v'), t === 'bdr' ? 'bahadur' : t === 'bahadur' ? 'bdr' : t];
  const part = t => 'or(' + [...new Set(swap(t).flatMap(x => [x.slice(0, 3), x.slice(-3)]))].flatMap(x => ['first_name.ilike.*' + x + '*', 'last_name.ilike.*' + x + '*']).join(',') + ')';
  const use = toks.filter(t => t.length > 1); if (!use.length) return [];
  const rows = await pipPeople(use.length > 1 ? 'and(' + use.map(part).join(',') + ')' : part(use[0]));
  const far = (t, r) => Math.min(...pipNameOf(r).map(n => { const a = pipFold(t), b = pipFold(n), d = pipApart(a, b); return d <= (Math.max(a.length, b.length) > 5 ? 2 : 1) ? d : 99; }));
  return rows.map(r => ({ r, n: use.reduce((s, t) => s + far(t, r), 0) })).filter(x => x.n < 99).sort((a, b) => a.n - b.n).map(x => x.r);
}

/* ---------- one person's record: the same reads as the record page, but only what the card shows ---------- */
async function pipRecord(id) {
  await Promise.all([loadRef(), psReady(), cwReady(), dsReady()]);
  const [stu, enr, pays, books] = await Promise.all([
    sel('nex_students', 'select=id,student_no,first_name,last_name&deleted_at=is.null&id=eq.' + id),
    sel('nex_enrolments', 'select=*&student_id=eq.' + id + '&deleted_at=is.null&order=enrolled_on.desc.nullslast,created_at.desc'),
    sel('nex_payments', 'select=*&student_id=eq.' + id),
    sel('nex_class_bookings', 'select=status,session_id,nex_class_sessions(class_date,kind)&student_id=eq.' + id)
  ]);
  if (!stu[0]) return null;
  const at = 'enrolment_id=in.' + inList(enr.map(e => e.id)), of = (t, q) => enr.length ? sel(t, q) : [];
  const [refunds, plcs, docs, problems] = await Promise.all([
    of('nex_refunds', 'select=enrolment_id,amount&' + at),
    of('nex_placements', 'select=status,start_date,facility_text,nex_facilities(name)&archived_at=is.null&' + at + '&order=created_at.desc'),
    of('nex_enrolment_docs', 'select=enrolment_id,doc_type_id,received_on&' + at),
    DS.ready ? of('nex_doc_problems', 'select=enrolment_id,doc_type_id&' + at) : []
  ]);
  return { s: stu[0], enr, pays, books, refunds, plcs, docs, problems };
}
/* the money, as the record page counts it: confirmed payments less refunds. Voided and rejected payments never count; pending ones are said apart */
function pipMoney(c) {
  const live = new Set(c.enr.map(e => e.id)), fees = c.enr.map(e => Number(e.fee || 0));
  const rows = c.enr.map((e, i) => { const paid = pmPaidOn(c.pays, c.refunds, e.id); return { e, fee: fees[i], paid, bal: payCents(fees[i] - paid), pend: payCents(sumPending(c.pays.filter(p => p.enrolment_id === e.id))) }; });
  const total = payCents(sumPaid(c.pays) - c.refunds.reduce((t, r) => t + Number(r.amount), 0)), fee = payCents(fees.reduce((t, f) => t + f, 0));
  return { rows, total, fee, loose: sumPaid(c.pays.filter(p => !live.has(p.enrolment_id))), pend: payCents(sumPending(c.pays)), allFees: fees.length > 0 && fees.every(f => f > 0) };
}
const pipPaid = r => money(r.paid) + (r.fee ? ' of ' + money(r.fee) + '. Balance ' + money(r.bal) + '.' : '. No agreed fee set.') + (r.pend ? ' ' + money(r.pend) + ' pending verification.' : '');
/* what is missing from the course lists (the rule of docsBadge, with the names), and how many placement documents */
function pipDocs(c) {
  const names = c.enr.flatMap(e => docTypesFor(e).filter(t => { const bad = docOf(c.problems, e.id, t.id); return (docNeed(t, e) === 'need' || bad) && !docOf(c.docs, e.id, t.id); }).map(t => t.name.trim() + (docOf(c.problems, e.id, t.id) ? ' (problem)' : '')));
  return { word: docsBadge(c).replace(/^ · /, ''), names: [...new Set(names)], n: names.length, plc: c.enr.reduce((t, e) => t + placementDocState(c, e).miss, 0) };
}
const pipPlaceOf = p => (p.nex_facilities || {}).name || p.facility_text || '';
const pipPlcWord = c => PS.plc && c.enr.length ? [...new Set(c.enr.map(e => e.placement_status ? statusLabel('placement_queue', e.placement_status) : 'Not decided'))].join(', ') : '';
function pipClass(c) {
  const b = bkListPick(c.books, sydToday()); if (!b) return { word: c.enr.length && c.enr.every(e => e.class_needed === 'none') ? 'No class needed' : 'Not booked' };
  const ss_ = b.nex_class_sessions, day = fmtDate(ss_.class_date), kind = ss_.kind === 'renewal' ? 'renewal class' : 'class';
  return { b, day, kind, on: b.status === 'attended' ? 'attended' : ss_.class_date >= sydToday() ? 'booked' : 'was', word: day + (ss_.kind === 'renewal' ? ' · Renewal' : '') };
}
/* the answer in one plain sentence: what they asked about first */
function pipSentence(c, about) {
  const N = fullName(c.s), m = pipMoney(c), n = c.enr.length;
  if (about === 'pay') {
    const more = (m.loose && n ? ' ' + money(m.loose) + ' of it is not linked to an enrolment.' : '') + (m.pend ? ' ' + money(m.pend) + ' more is pending verification.' : '');
    if (n === 1 && !m.loose) return N + ' has paid ' + money(m.total) + (m.fee ? ' of ' + money(m.fee) + '. Balance ' + money(m.rows[0].bal) + '.' : '. No agreed fee set.') + more;
    return N + ' has paid ' + money(m.total) + (n > 1 && m.allFees && !m.loose ? ' of ' + money(m.fee) + ' for ' + n + ' courses. Balance ' + money(payCents(m.fee - m.total)) + '.' : ' in total.') + (n ? '' : ' There is no enrolment yet.') + more;
  }
  if (about === 'class') { const k = pipClass(c); return N + (!k.b ? k.word === 'Not booked' ? ' is not booked for a class.' : ' does not need a class.' : k.on === 'attended' ? ' attended a ' + k.kind + ' on ' + k.day + '.' : k.on === 'booked' ? ' is booked for a ' + k.kind + ' on ' + k.day + '.' : ' was booked for a ' + k.kind + ' on ' + k.day + '. Attendance is not marked.'); }
  if (about === 'place') { const p = c.plcs.find(btLive) || c.plcs[0], w = pipPlcWord(c);
    return p ? N + ' has a placement' + (pipPlaceOf(p) ? ' at ' + pipPlaceOf(p) : '') + '. Status: ' + (statusLabel('placement_stage', p.status) || 'not set') + '.' + (p.start_date ? ' Start date: ' + fmtDate(p.start_date) + '.' : '') : N + ' has no placement yet.' + (w ? ' Placement status: ' + w + '.' : ''); }
  if (about === 'docs') { const d = pipDocs(c); return (!d.word ? N + ' has no course document list.' : d.n ? N + ' is missing ' + d.n + (d.n === 1 ? ' document: ' : ' documents: ') + d.names.join(', ') + '.' : 'All course documents are in for ' + N + '.') + (d.plc ? ' Placement documents: ' + d.plc + ' missing.' : ''); }
  return N + ' is a ' + pmKindWord(sumPaid(c.pays)).toLowerCase() + '. ' + (n ? 'Status: ' + c.enr.map(e => (statusLabel('enrolment', e.stage) || 'Not set') + (qualShort(e.qualification_id) ? ' (' + qualShort(e.qualification_id) + ')' : '')).join(', ') + '.' : 'There is no enrolment yet.');
}
/* the card under it. The name opens the record */
function pipCard(c) {
  const m = pipMoney(c), k = pipClass(c), d = pipDocs(c), p = c.plcs.find(btLive) || c.plcs[0], w = pipPlcWord(c), row = (t, v) => '<div><dt>' + t + '</dt><dd>' + v + '</dd></div>', kind = pmKindWord(sumPaid(c.pays));
  return '<div class="nx-pipcard"><div class="nx-piphead"><a data-go href="#/students/' + esc(c.s.id) + '">' + esc(fullName(c.s)) + '</a><span class="nx-pill ' + (kind === 'Student' ? 'accent' : 'info') + '">' + kind + '</span></div><dl>' +
    m.rows.map(r => row('Course', '<div class="nx-pipcourse"><b>' + esc(qualShort(r.e.qualification_id) || 'No course yet') + '</b> ' + (r.e.stage ? pill('enrolment', r.e.stage) : '') + '</div><div>Paid ' + esc(pipPaid(r)) + '</div>')).join('') + (c.enr.length ? '' : row('Course', 'No enrolment yet')) +
    (c.enr.length !== 1 || m.loose ? row('Total paid', esc([money(m.total), m.loose && c.enr.length ? money(m.loose) + ' not linked to an enrolment' : '', m.pend ? money(m.pend) + ' pending verification' : ''].filter(Boolean).join('. '))) : '') +
    row('Class', esc(k.word) + (k.b ? ' ' + pill('booking', k.b.status) : '')) +
    row('Placement', p ? esc([pipPlaceOf(p), p.start_date ? 'starts ' + fmtDate(p.start_date) : ''].filter(Boolean).join(', ')) + ' ' + pill('placement_stage', p.status) : 'None yet' + (w ? '. Status: ' + esc(w) : '')) +
    row('Documents', !d.word ? 'No course list' : d.n ? esc(d.word + ': ' + d.names.slice(0, 4).join(', ') + (d.names.length > 4 ? ' and ' + (d.names.length - 4) + ' more' : '')) : 'Complete') + '</dl></div>';
}

/* ---------- one lookup in the chat ---------- */
const PIP_NOBODY = "I couldn't find that person. Check the spelling, or use Search.", PIP_NOREAD = 'Pip could not read that from Yatra. Check your connection and try again.';
/* fills x in and never throws. false: they signed out or the lock came on meanwhile, so the result is dropped */
async function pipLook(x) {
  const gen = PIPQ.gen, l = x.look; let t = 0, r;
  PIPQ.busy = true; Object.assign(x, { st: 'wait', a: '', card: '', pick: null, all: '', code: '', near: [] });
  const read = async () => {
    const f = l.id ? l : await pipFind(l); if (gen !== PIPQ.gen) return {};
    if (f.pick) return { st: 'ok', a: f.near ? 'No exact match. Did you mean:' : f.total > PIP_SHOW ? f.total + ' people match. Here are the first ' + PIP_SHOW + '. Who do you mean?' : f.total + ' people match. Who do you mean?', pick: f.pick, all: f.total > PIP_SHOW ? l.name || l.mail || l.phone : '' };
    const c = f.id && await pipRecord(f.id);
    return c ? { st: 'ok', a: pipSentence(c, l.about), card: pipCard(c) } : { st: 'ok', a: PIP_NOBODY, all: l.name || l.mail || l.phone, near: l.guess ? pipClose(x.q) : [] };
  };
  try { r = await Promise.race([read(), new Promise((_, no) => { t = setTimeout(() => no(new Error('slow')), PIP_WAIT_MS); })]); }
  catch (e) { r = { st: 'err', code: 'other', a: PIP_NOREAD }; }   /* one read failed: no card at all, never a wrong $0 */
  clearTimeout(t); if (gen !== PIPQ.gen) return false;
  PIPQ.busy = false; Object.assign(x, r); return true;
}
/* the answers that need no lookup and no Google */
function pipTalk(kind, raw) {
  const can = PIP_HELP.find(h => h.id === 'pip');
  return kind === 'can' ? { a: pipFill(can.a) } : kind === 'hi' ? { a: 'Hi! Ask how to do something, or type a student’s name.' } : kind === 'thanks' ? { a: 'You’re welcome.' } : kind === 'ok' ? { a: 'OK. Ask me anything else about Yatra, or type a student’s name.' }
    : kind === 'ask' ? { a: 'Who is it about? Each question stands alone, so type the name, email or phone too, like “Robin Sample balance”.', near: pipClose(raw) }
    : kind === 'many' ? { a: 'I can look up one person at a time, not count many. For totals, use the Conversion report or Payments.', links: [['#/convreport', 'Open Conversion report'], ['#/payments', 'Open Payments']] }
    : { a: 'I’m not sure what you mean. Ask how to do something, or type only the student’s name.', near: pipClose(raw) };
}
/* the search page with what was typed, set there directly so no name goes in the address */
function pipSearch(q) { Object.assign(SL, { kind: 'all', view: 'all', page: 0, stage: '', qual: '', year: '', unf: '', out: '', fu: '', from: '', to: '', sort: 'newest', q }); go('#/search'); }
