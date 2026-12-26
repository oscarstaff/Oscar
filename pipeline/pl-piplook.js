'use strict';
/* pl-piplook.js · Yatra · Pip looks up one person: is a question about a person, who is it, and the answer with its card.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* ---------- Pip's lookups ----------
   pipSort decides in the browser, before anything is sent, what a typed question is. Only a how-to question goes to Google (pl-faq.js), with the words that
   could be a name hidden (pipNoNames). A person is looked up here with the staff member's own sign-in: reads only, nothing stored, nothing logged.
   The money, class and document answers come from the same helpers as the record page, so the two always say the same. */
const pipSet = t => new Set(t.split(' '));
/* small words, and words for a person that are not a name */
const PIP_SMALL = pipSet("a an the i im i'm ive me my we our us you your u it its this that these those there who whom whose what when where why which how is isn't isnt are aren't was wasn't were be been am do does did didn't didnt don't dont doesn't doesnt has have had hasn't hasnt haven't havent can can't cant could should would to of in on at for from by with about and n or but if not no yes so far yet still already now today yesterday tomorrow please pls just only also as then than into up out any all some new called named name mr mrs ms miss last week month show see get tell know check find date much many total amount one till until");
const PIP_ONE = pipSet("student lead applicant client person he she they him her his hers them their theirs");
/* what can be asked about a person. The first that fits decides which sentence comes first */
const PIP_TOPICS = [['docs', 'doc docs document documents paperwork passport visa checklist'], ['pay', 'paid payed pay pays paying payment payments balance owe owes owed owing fee fees money left outstanding due instalment instalments refund refunds refunded deposit kiti kati paisa baki tiryo'],
  ['docs', 'missing sent'], ['class', 'class classes booked booking bookings attend attended attendance cpr first aid'], ['place', 'placement placements placed'], ['', 'status stage progress course enrolled enrolment qualification application processed details record file profile info information history'], ['contact', 'phone mobile contact email']].map(([k, w]) => [k, pipSet(w)]);
const pipTopic = w => PIP_TOPICS.find(t => t[1].has(w));
/* words around a name that are never part of it */
const PIP_BESIDE = pipSet("booked book attend come came coming turn turned send submit submitted given give provided start started starting finish finished complete completed done enrol got make made ready confirmed confirm approved need needs passed allocated been withdrawn overdue waiting going doing happening want wants received receive clear cleared fully full half second third remaining remain pending verified number account more twice wrong again back happened really cha chha bhayo ko after before next ok thanks thank hold with");
/* names that are also everyday words: people first, then things */
const PIP_PEOPLE = pipSet('will mark may june april august march amber grace hope rose joy faith rich sunny summer young king'), PIP_THINGS = pipSet('page small day green bank boss price long best case star prince list field light');
/* everyday words that are not in the help text. What is sent to Google is only ever a word from the help text or from these lists */
const PIP_WORDS = "able mail mode everything morning afternoon picked weather wifi college lunch job manager word words numbers logo icon menu menus link links tick access across address allowed almost always anymore anything apply arrive arrived because behind better big bigger blank broken browser cash certificate chose clicked clicking code colour color company confirming confusing correct correctly crash create created credit cv dark deal detail diff disappeared down dropdown dropped duplicates easy else empty enough enroll enrolling error exactly expiry export extra fail failed fast faster files fill finger fixed font forgot forgotten found freeze gives gone happen hard hello help helps hi huge hw id important include incorrect instead invoice keep keeps kicked laptop late leave letter level light like loading login logout lost main match maybe meaning mess messed misspelt misspelled mistake mistyped most near necessary nothing number off okay online open opened option overpaid part partly password people permission picture play possible pressed previous proof properly pull pulled put quickly quit re refresh refused rejected remember renewal repeat replace reply reserve roster rule let allow wait safe scan filter cancels section seems select setup shift showing sick simple sit slow smaller someone sometimes somewhere soon spelled spelling spelt spot staff stop stuck submit sure swap switch system teacher text thing things think times trainer tried trouble try trying turnup typo unable unpaid update updated upload uploaded useful user username usi verify weird wen went whats wheres whole within without wont worked wrongly year years zoom january february july september october november december monday tuesday wednesday thursday friday saturday sunday won't couldn't brother sister husband wife mother father friend steps step where's what's that's it's merge log card cards team wanted trying had";
const PIP_NOT_WORDS = pipSet('sydney australia australian richmond penrith berowra campbelltown heathcote wollondilly wollongong sample');   /* places in the help text, which are names too. Only "outside Sydney" and "Greater Sydney" are kept */
let PIP_KNOWN = null;
const pipSplit = t => String(t || '').toLowerCase().replace(/[’‘`]/g, "'").match(/[\p{L}\p{Nd}][\p{L}\p{M}\p{Nd}']*/gu) || [];
const pipBase = w => w.replace(/'s?$/, '');
function pipKnown(w) {
  if (!PIP_KNOWN) { PIP_KNOWN = new Set([...PIP_HELP.flatMap(h => pipSplit(h.q + ' ' + h.a + ' ' + h.group)), ...PIP_WORDS.split(' '), ...PIP_SMALL, ...PIP_ONE, ...PIP_BESIDE, 'will', 'mark', 'may', 'june', 'april', 'august', 'march', 'amber', ...PIP_THINGS, ...PIP_TOPICS.flatMap(t => [...t[1]])]); PIP_NOT_WORDS.forEach(x => PIP_KNOWN.delete(x)); }
  return PIP_KNOWN.has(w) || PIP_KNOWN.has(pipBase(w)) || /^\d{1,3}(st|nd|rd|th)?$/.test(w);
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
/* the list word that a misspelt one stands for, or '' */
function pipSlip(w) {
  const max = w.length > 7 ? 2 : w.length > 4 ? 1 : 0; let best = '', n = max + 1;
  if (max) for (const k of PIP_KNOWN) if (k[0] === w[0] && k.length > 3 && Math.abs(k.length - w.length) <= max) { const d = pipApart(k, w); if (d < n) { n = d; best = k; } }
  return best;
}
const PIP_TAG = '\\[(?:name|link|email|date|address|USI|number)\\]';
const PIP_ACTS = pipSet("did didn't didnt does doesn't doesnt has hasn't hasnt is isn't isnt was paid payed pays pay owes wants want needs came sent joined called booked attended enrolled left dropped finished missed got lost cancels cancelled");
const PIP_AFTER = pipSet("refund book add find for from by delete called named mr mrs ms miss remove withdraw void cancel archive merge give enrol invoice email of booked added moved marked refunded put sent is isn't was has hasn't have did didn't does doesn't if when send change move mark tell ask call help why with let open search see check take transfer because that");
const PIP_WE = pipSet('i we you it they he she this that there my the a an yatra u'), PIP_MARKED = pipSet("attendance attended as who them someone a an the student students documents document docs doc present absent no class it payment payments my this each all received done complete not off");
/* where an everyday word that is also a name is only the everyday word: after these, or before the ones listed for it. Anywhere else it is taken for a name */
const PIP_DET = /^(the|a|an|this|that|these|those|my|our|your|which|what|each|every|any|some|per|one|no|first|second|next|last|start|wrong|right|same|new|other|another|help|too|very|so|how)$/, PIP_PLAIN = { page: [/^(payments|student|admin|search|leads|profile|record|placement|home|overview|on|refresh|report|ups|team|tasks|class|calls)$/, /^$/], day: [/^(class|all)$/, /^(of|or|before|after)$/], green: [/^(in|turns?|turned)$/, /^(edge|flag|row|line|box|colour|color|button|tick)$/], small: [/^(text|be)$/, /^(text|size|mistake|medium|or|screen)$/],
  bank: [/^$/, /^(transfer|transfers|account|statement|details|payment|payments)$/], price: [/^$/, /^(of|for|list)$/], long: [/^(as|no)$/, /^time$/], case: [/^(in|just)$/, /^$/], best: [/^$/, /^(way|place)$/], amber: [/^(in|turns?|turned)$/, /^(mean|means|edge|flag|row|box|line|colour|color)$/], star: [/^$/, /^$/], field: [/^(name|email|phone|text)$/, /^$/], light: [/^(in|or)$/, /^(mode|or|theme)$/] };
/* every word of a text: t as typed, w the list word it is or stands for, name: true when it is or could be a person's name. This one reading decides both what is hidden before a how-to
   is sent and who a lookup is about, so the two never disagree */
function pipRead(text) {
  const out = [], re = new RegExp(PIP_TAG + '|[\\p{L}\\p{Nd}][\\p{L}\\p{M}\\p{Nd}\'’‘`]*', 'gu'); let m, end = 0;
  while ((m = re.exec(text))) {
    const x = { t: m[0], pre: text.slice(end, m.index), at: out.length }; end = m.index + m[0].length;
    if (m[0][0] === '[') { x.tag = true; x.w = ''; } else {
      const low = pipSplit(m[0])[0] || ''; x.low = pipBase(low); x.own = low !== x.low; x.cap = /^\p{Lu}\p{Ll}/u.test(m[0]);
      x.w = pipKnown(low) ? x.low : ''; x.start = !x.at || /[.?!]\s*$/.test(x.pre);
      if (!x.w && !PIP_NOT_WORDS.has(x.low) && (!x.cap || x.start)) { x.w = pipSlip(low); x.slip = !!x.w; }
      if (low === 'sydney' && /^(outside|greater)$/.test((out[out.length - 1] || {}).low)) x.w = low;
      x.name = !x.w;
    }
    out.push(x);
  }
  out.forEach((x, i) => { if (x.slip && !PIP_BESIDE.has(x.w) && !pipTopic(x.w) && [out[i - 1], out[i + 1]].some(y => y && y.name && !y.slip)) x.name = true; });   /* "robin smple": more likely the rest of the name */
  const W = i => (out[i] || {}).w || '', named = i => !!(out[i] && (out[i].name || out[i].t === '[name]')), title = out.filter(x => x.cap).length > out.length * 0.7 && out.length > 3;
  for (let turn = 0, more = true; more && turn < 6; turn++) {
    more = false;
    out.forEach((x, i) => {
      if (x.name || x.tag || !(PIP_PEOPLE.has(x.w) || PIP_THINGS.has(x.w))) return;
      const w = x.w, p = W(i - 1), n = W(i + 1), after = PIP_AFTER.has(p) && !x.start, acts = PIP_ACTS.has(n); let hit;
      if (out.length === 1) hit = PIP_PEOPLE.has(w);
      else if (x.cap && !x.start && !title) hit = true;
      else if (w === 'list') hit = named(i - 1) && PIP_AFTER.has(W(i - 2));
      else if (w === 'mark') {   /* "how do i mark attendance" and "mark Hari as no show", not "refund mark" or "mark did not come" */
        const run = out.findIndex((y, k) => k > i && !named(k)), verb = !x.own && (PIP_MARKED.has(n) || (named(i + 1) && /^(as|present|absent|no|attended)$/.test(W(run))));
        const told = !!out[i + 1] && !acts && (/^(i|we|you|can|can't|cant|not|please|and|or|then|cannot)$/.test(p) || (p === 'to' && /^(how|want|wants|need|trying|where|like|have|able|used|button)$/.test(W(i - 2))));
        hit = !told && !(verb && (x.start || p === 'to')) || named(i - 1);
      } else if (w === 'will') hit = x.own || (after && !(/^(when|if|that|because)$/.test(p) && PIP_WE.has(n))) || acts || !out[i + 1] || !(PIP_WE.has(n) || !PIP_SMALL.has(n) || /^(not|be|have|do|get|show|see|know|still|also)$/.test(n)) || (named(i + 1) && !/^(how|what|when|where)$/.test(p)) || (x.start && !PIP_WE.has(n) && !/^(class|payment|placement|refund|student|students|someone)$/.test(n));
      else if (/^(may|june|april|august|march)$/.test(w)) {
        const month = /^(in|on|since|until|till|before|after|last|next|this|early|late|and|or|every|end|start)$/.test(p) || /^\d/.test(p) || /^\d/.test(n), can = w === 'may' && !!out[i + 1] && !/^(owes|paid|pays|wants|came)$/.test(n) && (PIP_WE.has(p) || /^(i|we|you|he|she|they|it)$/.test(n) || /^(who|what|student|students|someone|anyone|staff)$/.test(p));
        hit = !can && !(month && !acts && !named(i + 1) && !named(i - 1));
      } else { const [l, m] = PIP_PLAIN[w] || [/^$/, /^$/]; hit = !((PIP_DET.test(p) || (l.test(p) && !x.start) || m.test(n) && !!n) && !named(i - 1) && !(!/^(the|a|this)$/.test(p) && (/^(paid|pays|owes|wants|came|attended|enrolled)$/.test(n) || (named(i + 1) && !/^(how|what|which|every|each)$/.test(p))))); }
      if (hit) { x.name = more = true; }
    });
  }
  out.forEach((x, i) => { if (!x.name && ((/^(an|my)$/.test(x.w) && named(i + 1)) || (x.w === 'do' && named(i - 1) && !/^(i|we|you|not)$/.test(W(i + 1))))) x.small = true; });   /* An Nguyen, My Tran, Linh Do */
  out.end = text.slice(end); return out;
}
/* a how-to question as it is sent: words from the lists only. A misspelt one goes as the word it stands for, anything that could be a name as [name], a number of 4 or more digits as [number] */
function pipNoNames(text) {
  const say = t => t.replace(/[^\s.,?!$%&()\/:;"+-]/g, ' '), r = pipRead(String(text).replace(/\d(?:[\d,. /-]*\d)?/g, d => d.replace(/\D/g, '').length > 3 ? '[number]' : d));
  return (r.map(x => say(x.pre) + (x.tag ? x.t : x.name || x.small ? '[name]' : x.slip ? x.w : x.t)).join('') + say(r.end)).replace(/\[name\](?:[\s,.\/&-]*\[name\])+/g, '[name]').replace(/\s+/g, ' ').trim();
}
const PIP_HOW = [   /* a clear how-to, wherever a name stands in it */
  /^(how|hw|hwo) (?!much\b|many\b|long\b|is\b|are\b|was\b|has\b|have\b|had\b|did\b|about\b|come\b)\w/, /\b(how|where|what|when|which \w+) (do|can|should) (i|we|you)\b|\bhow to\b|\bhow (do|can) \w+ (fix|undo|change)\b/, /^(who|what|which \w+) (can|may|should)\b/, /^(can|may|could|should|am) (i|we|an?|the|anyone|staff|someone)\b/,
  /^what (does|do) .+ mean$|^what (is|are) an? |^what happens\b|\bdifference between\b|\bwhat (now|to do)$/, /^(where|how|when) (i|we) \w/, /^why (can'?t|cannot|can|do|don'?t|did|am|is|are) (i|we|my|the|there|it|yatra|you)\b/, /^why (is|did|does|has) .+ (on|in|get|got|locked|showing)\b/, /^(can'?t|cannot|unable to|could ?n[o']?t)\b/, /^(i |we )?(want|wants|need|trying|wanted|have|had)( to)? (?!to know|a refund)(add|refund|move|book|change|void|delete|remove|send|cancel|record|mark|edit|update|upload|correct|fix|put|transfer|withdraw|merge|make|set|undo|do)\b/, /^(i|we) (added|booked|put|sent|recorded|marked|moved|deleted|voided|refunded|saved|picked|chose|entered)\b/, /^(steps|step) (to|for)\b/, /^can someone\b/,
  /^(add|record|move|refund|void|send|delete|remove|change|update|edit|upload|book|cancel|withdraw|undo|reserve|print|export|email(?! address| of| for)|merge|archive|enrol|give|transfer|assign|tick|invoice)\b(?!.*\b(status|balance|paid)$)/];
const PIP_MAYBE = pipSet("my an le ha him her"), PIP_EDGE = pipSet("do to in on up so no at as by all sent new le one mr total last"), PIP_AUX = pipSet("is was has had did does can will isn't hasn't didn't do have");
/* what a typed question is: { kind: 'how' } a how-to, for Google; 'who' one person (name, and mail or phone; about: what they want to know; guess: it may have been a how-to after all;
   more: words beside the name that could belong to it; two: other names in the same question. With more or two the person is only ever offered, never opened);
   'ask' a person without a name; 'many' a count over many people; 'hi', 'thanks', 'ok', 'can' small talk; 'close' none of these */
function pipSort(raw) {
  let s = String(raw || '').normalize('NFKC').replace(/[\u00ad\u200b-\u200f\u2060\ufeff]/g, '').replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim().replace(/[\s?!.,;:]+$/, '').replace(/(^|[^\p{L}\p{M}])(\p{L})\.\s?(\p{L})(?![\p{L}\p{M}])\.?/gu, '$1$2$3');   /* K.C. is one word */
  if (/^(hi|hey|hello|hiya|good (morning|afternoon|evening)|namaste)( there| pip)*$/i.test(s)) return { kind: 'hi' };
  if (/^(thanks|thank you|thankyou|thx|ty|cheers)( so much| very much| a lot| pip)*$/i.test(s)) return { kind: 'thanks' };
  if (/^(ok|okay|k|yes|no|yep|nope|cool|great|good|nice|sure)( thanks| thank you| pip)*$/i.test(s)) return { kind: 'ok' };
  if (/^(help|(what|who) (can|are|do) you( do| answer| help( me)? with| know)?|what can i ask( you| pip)?|what (is|does) pip( do)?|who is pip)$/i.test(s)) return { kind: 'can' };
  for (let was = ''; was !== s;) { was = s; s = s.replace(/^(?:hi|hey|hello|ok|okay|please|pls|pip|and|so)[ ,]+(?=\S)/i, '').replace(/^(?:can|could|would) (?:you|u) /i, '').replace(/^can i (?:see|know|check|get) (?=how much|if|whether|what)/i, '').replace(/^i (?:asked|want|need|wanted)(?: (?:you|pip))? (?=to (?:check|see|know|find)\b)/i, '').replace(/^to (?=(?:check|see|know|find) )/i, '')
    .replace(/^(?:i (?:need|want|would like|wanna)(?: to)? (?:know|see|check|find)|check|tell me|show me|send me|give me|see|know|open|need(?! to\b)|find(?: me)?|look ?up|search(?: for)?|do you know)(?: (?:if|whether|about|out))? (?=\S)/i, '').replace(/^(?:if|whether) (?=\S+ \S)/i, ''); }
  s = s.replace(/^(what|where|when|who|how)'?s /i, '$1 is ');
  const low = s.toLowerCase(), r = pipRead(s), words = r.map(x => x.low), n = words.length;
  if (n <= 4) r.forEach(x => { if (x.slip && !PIP_BESIDE.has(x.w) && !pipTopic(x.w)) x.name = true; });   /* "sitar" on its own is a name before it is a slip for "star" */
  const mail = /[^\s@<>(),;]+@[^\s@<>(),;]+\.[^\s@<>(),;']+/.exec(s), tel = !mail && /(?:^|[^\d$])([+(]?\d[\d ().-]{5,}\d)/.exec(s), phone = tel && !/^\d{1,4}[-/. ]\d{1,2}[-/. ]\d{1,4}$/.test(tel[1]) && pipTel(tel[1]).length >= 8 ? pipTel(tel[1]) : '';
  /* the names in it, one after the other; "Hari's" ends one */
  const runs = []; r.forEach((x, i) => { if (!x.name || /^\d+$/.test(x.low)) return; const l = runs[runs.length - 1]; if (l && l.to === i - 1 && !r[i - 1].own && !/[,;/&+]/.test(x.pre)) l.to = i; else runs.push({ from: i, to: i }); });
  const text = l => r.slice(l.from, l.to + 1).map(x => x.low).join(' '), findOnly = /^(can'?t|cannot|could ?n[o']?t) (find|see|open) \S+( \S+)?$/.test(low) && runs.length;
  if (!findOnly && PIP_HOW.some(re => re.test(low))) return { kind: 'how' };
  const inName = i => runs.some(l => i >= l.from && i <= l.to), rest = words.filter((w, i) => !inName(i)), came = /\b(did ?n[o']?t|did not|never|not) (come|show|turn|attend)\b|\bcame\b|\bcoming to class\b/.test(low);
  const topic = PIP_TOPICS.find(t => rest.some(w => t[1].has(w))), about = came ? 'class' : topic ? topic[0] : '', strong = came || /^(pay|class|docs|place)$/.test(about);
  if (mail || phone) {
    const own = pipSort(s.replace(mail ? mail[0] : tel[1], ' '));
    return Object.assign({ kind: 'who', about }, mail ? { mail: mail[0].toLowerCase() } : { phone }, own.kind === 'who' && own.name ? { name: own.name } : {});
  }
  if (/\b(student|lead) (number |no )?\d+\b/.test(low) && !runs.length) return { kind: 'ask' };   /* Pip does not search by student number */
  const asks = /^(is|are|was|has|have|had|did|does|do|where|when|what|which|how|who|why|any|isn't|hasn't|didn't)\b/.test(low);
  if (runs.length && !(runs.every(l => PIP_NOT_WORDS.has(text(l))) && n > 2) && runs.every(l => l.to - l.from < 5) && (strong || asks || n <= 4 || (!runs[0].from && n <= 6))) {
    const l = runs[0], a = r[l.from - 1], b = r[l.to + 1], more = [], aux = r.slice(0, l.from).some(x => PIP_AUX.has(x.low));
    const plain = x => PIP_SMALL.has(x.low) || PIP_ONE.has(x.low) || PIP_BESIDE.has(x.low) || !!pipTopic(x.low) || /^\d/.test(x.low);
    if (a && !a.own && (PIP_MAYBE.has(a.low) || (PIP_EDGE.has(a.low) && (!a.at || PIP_AUX.has((r[a.at - 1] || {}).low)) && !/^(mr|new|one|total|last)$/.test(a.low)) || !plain(a) || (!a.at && PIP_BESIDE.has(a.low)))) more[0] = a.low;
    if (b && (r[l.to].own ? !plain(b) : PIP_MAYBE.has(b.low) && !/^h/.test(b.low) || (b.low === 'do' && !aux) || !plain(b))) more[1] = b.low;
    const x = { kind: 'who', name: text(l), about }; if (more.length) x.more = more; if (runs.length > 1) x.two = runs.slice(1).map(text); if (!strong || n > 6) x.guess = true; return x;
  }
  const one = r.some((x, i) => PIP_ONE.has(x.low) && !/^an?$/.test(words[i - 1] || '')) || /\bhow much\b.*\b(student|lead|person)\b/.test(low), small = words.every(w => PIP_SMALL.has(w) || PIP_ONE.has(w) || pipTopic(w));
  if (!runs.length && one && strong && asks && !/\bneeds?\b/.test(low)) return { kind: 'ask' };
  if (/^(how (much|many)|who|list|total|everyone|every|all|number of)\b/.test(low) && /\b(paid|pay|unpaid|owes?|owing|enrol\w*|booked|attended|students|leads|people|payments|received|collected)\b/.test(low)) return { kind: 'many' };
  if (n && small) return { kind: words.some(w => pipTopic(w) || PIP_ONE.has(w)) && n <= 4 ? 'ask' : n > 4 ? 'how' : 'close' };
  return { kind: n && !runs.length && (n > 1 || !/^\d/.test(low)) ? 'how' : 'close' };
}
/* up to 3 quick questions close to what was typed: shared words, the rarer the better, in the question first and then in its answer */
function pipClose(text) {
  const stem = w => w.replace(/'s$/, '').replace(/(ments?|ings?|ed|es|s)$/, '').slice(0, 7), bag = t => new Set(pipSplit(t).filter(w => w.length > 2 && !PIP_SMALL.has(w)).map(stem));
  const all = PIP_HELP.map(h => ({ id: h.id, q: bag(h.q), a: bag(h.a) })), want = [...bag(String(text).replace(/\[\w+\]/g, ' '))].map(w => ({ w, n: all.filter(h => h.q.has(w) || h.a.has(w)).length })).filter(x => x.n);
  return all.map(h => ({ id: h.id, n: want.reduce((t, x) => t + (h.q.has(x.w) ? 3 : h.a.has(x.w) ? 1 : 0) * Math.log(1 + all.length / x.n), 0) })).filter(h => h.n >= 2.5).sort((a, b) => b.n - a.n).slice(0, 3).map(h => h.id);
}

/* ---------- who is it ---------- */
const PIP_SHOW = 6, PIP_ROWS = 1000;
/* spellings that are often mixed up: Laxmi and Lakshmi, Shrestha and Shresta, Vikash and Bikas, Poudel and Paudel */
const pipFold = w => w.replace(/^bahadur$/, 'bdr').replace(/x/g, 'ks').replace(/ksh/g, 'ks').replace(/ch+h/g, 'ch').replace(/([sbdgkpt])h/g, '$1').replace(/[vw]/g, 'b').replace(/ee|y/g, 'i').replace(/oo/g, 'u').replace(/ou/g, 'au').replace(/aa/g, 'a');
const pipNameOf = r => pipSplit(fullName(r).replace(/(^|[^\p{L}\p{M}])(\p{L})\.\s?(\p{L})(?![\p{L}\p{M}])\.?/gu, '$1$2$3'));
/* a phone number without spaces, dots, +61, (0) or its first 0, however it was typed or stored */
function pipTel(v) { return String(v || '').replace(/\D/g, '').replace(/^(?:00)?61(?=0?\d{9}$)/, '').replace(/^0(?=\d{9}$)/, ''); }
async function pipPeople(or) { return sel('nex_students', 'select=id,student_no,first_name,last_name,email,phone,phone2' + (CT.ready ? ',email2' : '') + '&deleted_at=is.null&or=(' + or + ')&order=first_name,last_name,id&limit=' + PIP_ROWS); }
/* everyone found for a name, and those whose name has every word of it */
async function pipNamed(name) {
  const q = safeQ(name), toks = pipSplit(q); if (q.length < 2 || !toks.length) return { rows: [], hit: [] };
  let rows = await pipPeople(personSearchParts(q, '').join(',')), near = false; const all = l => l.filter(r => toks.every(t => pipNameOf(r).includes(t)));
  if (!rows.length) { near = true; rows = await pipNear(toks); }
  return { rows, hit: all(rows), near, cut: rows.length >= PIP_ROWS };
}
/* { id }: one person, whose name has every word typed that could be part of it (or whose email or phone it is). { pick, total, near }: some to choose from. {}: nobody */
async function pipFind(l) {
  await ctReady();
  const some = (list, near) => { const u = [...new Map(list.map(r => [r.id, r])).values()]; return u.length ? { pick: u.slice(0, PIP_SHOW), total: u.length, near } : {}; };
  if (l.mail || l.phone) {
    const cols = l.mail ? ['email'].concat(CT.ready ? 'email2' : []) : ['phone', 'phone2'], find = l.mail ? l.mail.replace(/[^\p{L}\p{Nd}@.-]/gu, '*') : l.phone.split('').join('*');   /* between the digits anything may stand: numbers are stored in many ways */
    const rows = await pipPeople(cols.map(c => c + '.ilike.*' + find + '*').join(',')), hit = rows.filter(r => cols.some(c => l.mail ? ctLow(r[c]) === l.mail : pipTel(r[c]) === l.phone));
    if (!l.name) return hit.length === 1 ? { id: hit[0].id } : some(hit.length ? hit : l.mail ? rows : rows.filter(r => cols.some(c => pipTel(r[c]).endsWith(l.phone))), !hit.length);
    const by = await pipNamed(l.name), both = hit.filter(r => by.hit.some(x => x.id === r.id));
    return both.length === 1 ? { id: both[0].id } : some(both.length ? both : hit.concat(by.hit.length ? by.hit : by.rows), true);   /* the name and the number are two different people: never a guess */
  }
  const by = await pipNamed(l.name), sure = !l.more && !l.two;
  if (sure && by.hit.length === 1 && !by.cut) return { id: by.hit[0].id };
  for (const t of l.more && !l.two ? [[l.more[0], l.name, l.more[1]], [l.more[0], l.name], [l.name, l.more[1]]] : []) {   /* "My Tran": the small word may be part of the name */
    if (t.length === 2 && !(t[0] && t[1])) continue; const x = await pipNamed(t.filter(Boolean).join(' ')); if (x.hit.length === 1 && !x.near && !x.cut) return { id: x.hit[0].id };
  }
  let list = by.hit.length ? by.hit : by.rows;
  for (const t of l.two || []) { const x = await pipNamed(t); list = list.concat(x.hit.length ? x.hit : x.rows); }
  if (!list.length) for (const t of pipSplit(l.name).filter(t => !pipKnown(t) && t !== l.name)) { const x = await pipNamed(t); list = list.concat(x.hit); }   /* nobody has all of it: whoever has a part */
  return some(list, !sure || !by.hit.length);
}
/* nobody has that name: the people whose name is spelled nearly like it, closest first */
async function pipNear(toks) {
  const swap = t => [t, ...[[/ee/g, 'i'], [/i/g, 'ee'], [/sh/g, 's'], [/s(?!h)/g, 'sh'], [/v|w/g, 'b'], [/b/g, 'v'], [/ksh?/g, 'x'], [/x/g, 'ksh'], [/x/g, 'ks'], [/th/g, 't'], [/t(?!h)/g, 'th'], [/dh/g, 'd'], [/d(?!h)/g, 'dh'], [/ou/g, 'au'], [/au/g, 'ou'], [/^bdr$/, 'bahadur'], [/^bahadur$/, 'bdr']].map(([a, b]) => t.replace(a, b))];
  const part = t => 'or(' + (t.length < 3 ? [t.split('').join('*')] : [...new Set(swap(t).flatMap(x => [x.slice(0, 3), x.slice(-3)]))]).flatMap(x => ['first_name.ilike.*' + x + '*', 'last_name.ilike.*' + x + '*']).join(',') + ')';
  const use = toks.filter(t => t.length > 1); if (!use.length) return [];
  const rows = await pipPeople(use.length > 1 ? 'and(' + use.map(part).join(',') + ')' : part(use[0]));
  const far = (t, r) => Math.min(...pipNameOf(r).map(n => { const a = pipFold(t), b = pipFold(n), d = pipApart(a, b); return d <= (Math.max(a.length, b.length) > 5 ? 2 : Math.max(a.length, b.length) > 2 ? 1 : 0) ? d : 99; }));
  return rows.map(r => ({ r, n: use.reduce((s, t) => s + far(t, r), 0) })).filter(x => x.n < 99).sort((a, b) => a.n - b.n).map(x => x.r);
}

/* ---------- one person's record: the same reads as the record page, but only what the card shows ---------- */
async function pipRecord(id) {
  await Promise.all([loadRef(), psReady(), cwReady(), dsReady()]);
  const [stu, enr, pays, books] = await Promise.all([
    sel('nex_students', 'select=id,student_no,first_name,last_name,phone,phone2,email&deleted_at=is.null&id=eq.' + id),
    sel('nex_enrolments', 'select=*&student_id=eq.' + id + '&deleted_at=is.null&order=enrolled_on.desc.nullslast,created_at.desc'),
    selAll('nex_payments', 'select=*&student_id=eq.' + id + '&order=paid_on.desc.nullslast,id'),   /* page by page, so every payment counts */
    sel('nex_class_bookings', 'select=status,session_id,nex_class_sessions(class_date,kind)&student_id=eq.' + id)
  ]);
  if (!stu[0]) return null;
  const at = 'enrolment_id=in.' + inList(enr.map(e => e.id)), of = (t, q) => enr.length ? sel(t, q) : [];
  const [refunds, plcs, reqs, docs, problems] = await Promise.all([
    of('nex_refunds', 'select=enrolment_id,amount&' + at),
    of('nex_placements', 'select=status,confirmation,start_date,facility_text,nex_facilities(name)&archived_at=is.null&' + at + '&order=created_at.desc'),
    of('nex_placement_requests', 'select=status,facility_text,nex_facilities(name)&' + at + '&order=created_at.desc'),
    of('nex_enrolment_docs', 'select=enrolment_id,doc_type_id,received_on&' + at),
    DS.ready ? of('nex_doc_problems', 'select=enrolment_id,doc_type_id&' + at) : []
  ]);
  return { s: stu[0], enr, pays, books, refunds, plcs, reqs, docs, problems };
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
/* the placement to speak of: one that is on, else a request, else one that ended. kind: the list its status is from */
function pipPlace(c) {
  const p = c.plcs.find(btHolds), q = c.reqs[0], x = p || q || c.plcs.find(y => !btLive(y));
  if (x) return { at: pipPlaceOf(x), kind: x === q ? 'placement' : 'placement_stage', status: x.status, start: x.start_date ? fmtDate(x.start_date) : '', asked: x === q };
  const w = PS.plc ? [...new Set(c.enr.map(e => e.placement_status ? statusLabel('placement_queue', e.placement_status) : 'Not decided'))] : [];
  return { none: w.length === 1 && w[0] === statusLabel('placement_queue', 'plc_done') ? 'Marked Done, with no placement on record' : 'Not placed yet' + (w.length ? '. Placement wanted: ' + w.join(', ') : '') };
}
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
  if (about === 'place') { const p = pipPlace(c); return N + (p.none ? ': ' + p.none.replace(/^./, m => m.toLowerCase()) + '.' : (p.asked ? ' has a placement request' : ' has a placement') + (p.at ? ' at ' + p.at : '') + '. Status: ' + (statusLabel(p.kind, p.status) || 'not set') + '.' + (p.start ? ' Start date: ' + p.start + '.' : '')); }
  if (about === 'contact') return 'Phone and email on the record of ' + N + ': ' + [fmtPhone(c.s.phone), fmtPhone(c.s.phone2), c.s.email].filter(Boolean).join(', ').replace(/^$/, 'none') + '.';
  if (about === 'docs') { const d = pipDocs(c); return (!d.word ? N + ' has no course document list.' : d.n ? N + ' is missing ' + d.n + (d.n === 1 ? ' document: ' : ' documents: ') + d.names.join(', ') + '.' : 'All course documents are in for ' + N + '.') + (d.plc ? ' Placement documents: ' + d.plc + ' missing.' : ''); }
  return N + ' is a ' + pmKindWord(sumPaid(c.pays)).toLowerCase() + '. ' + (n ? 'Status: ' + c.enr.map(e => (statusLabel('enrolment', e.stage) || 'Not set') + (qualShort(e.qualification_id) ? ' (' + qualShort(e.qualification_id) + ')' : '')).join(', ') + '.' : 'There is no enrolment yet.');
}
/* the card under it. The name opens the record */
function pipCard(c) {
  const m = pipMoney(c), k = pipClass(c), d = pipDocs(c), p = pipPlace(c), row = (t, v) => '<div><dt>' + t + '</dt><dd>' + v + '</dd></div>', kind = pmKindWord(sumPaid(c.pays));
  return '<div class="nx-pipcard"><div class="nx-piphead"><a data-go href="#/students/' + esc(c.s.id) + '">' + esc(fullName(c.s)) + '</a><span class="nx-pill ' + (kind === 'Student' ? 'accent' : 'info') + '">' + kind + '</span></div><dl>' +
    m.rows.map(r => row('Course', '<div class="nx-pipcourse"><b>' + esc(qualShort(r.e.qualification_id) || 'No course yet') + '</b> ' + (r.e.stage ? pill('enrolment', r.e.stage) : '') + '</div><div>Paid ' + esc(pipPaid(r)) + '</div>')).join('') + (c.enr.length ? '' : row('Course', 'No enrolment yet')) +
    (c.enr.length !== 1 || m.loose ? row('Total paid', esc([money(m.total), m.loose && c.enr.length ? money(m.loose) + ' not linked to an enrolment' : '', m.pend ? money(m.pend) + ' pending verification' : ''].filter(Boolean).join('. '))) : '') +
    row('Class', esc(k.word) + (k.b ? ' ' + pill('booking', k.b.status) : '')) +
    row('Placement', p.none ? esc(p.none) : esc([p.asked ? 'Request' : '', p.at, p.start ? 'starts ' + p.start : ''].filter(Boolean).join(', ')) + ' ' + (p.status ? pill(p.kind, p.status) : '')) +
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
    if (f.pick) return { st: 'ok', a: f.near ? 'No exact match. Did you mean:' : f.total > PIP_SHOW ? f.total + ' people match. Here are the first ' + PIP_SHOW + '. Who do you mean?' : f.total + ' people match. Who do you mean?', pick: f.pick, all: f.total > PIP_SHOW ? l.mail || l.phone || l.name : '' };
    const c = f.id && await pipRecord(f.id);
    return c ? { st: 'ok', a: pipSentence(c, l.about), card: pipCard(c) } : { st: 'ok', a: PIP_NOBODY, all: l.mail || l.phone || l.name, near: l.guess ? pipClose(x.q) : [] };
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
    : kind === 'many' ? { a: 'I can look up one person at a time, not count many. For totals, use ' + (ME.hub ? 'the Conversion report or ' : '') + 'Payments.', links: (ME.hub ? [['#/convreport', 'Open Conversion report']] : []).concat([['#/payments', 'Open Payments']]) }
    : { a: 'I’m not sure what you mean. Ask how to do something, or type only the student’s name.', near: pipClose(raw) };
}
/* the search page with what was typed, set there directly so no name goes in the address */
function pipSearch(q) { Object.assign(SL, { kind: 'all', view: 'all', page: 0, stage: '', qual: '', year: '', unf: '', out: '', fu: '', from: '', to: '', sort: 'newest', q }); go('#/search'); }
