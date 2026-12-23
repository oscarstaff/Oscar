'use strict';
/* pl-suburb.js · Yatra · The address fields: suburb picker, paste a whole address, and Outside Sydney worked out from the postcode.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope.
   The list (vendor/au-suburbs.js, GeoNames, CC BY 4.0, made by scripts/build-suburbs.mjs) is only downloaded when a form with an address opens. No address is ever sent to an outside service.
   The database works out Outside Sydney the same way from the same list: scripts/sql/lead-outside-sydney.sql. */
const SUB = { rows: null, zone: null, loading: null };   /* rows: { n: suburb, k: its plain words (sbKey), j: the same with no spaces, s: state, p: postcode, c: how many suburbs share that postcode }; zone: Map postcode -> true (outside Greater Sydney) or false */
/* two ways of writing a suburb give the same words: no apostrophes, dots, hyphens or capitals, Mt = Mount, Saint = St. sbJoin also drops the spaces (Brighton-Le-Sands, Brighton Le Sands). */
const sbKey = s => String(s || '').toLowerCase().replace(/['’‘`.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\bmt\b/g, 'mount').replace(/\bsaint\b/g, 'st');
const sbJoin = s => sbKey(s).replace(/ /g, '');
function sbUse(d) {
  const zone = new Map(), fill = (runs, v) => runs.split(',').forEach(r => { const [a, b] = r.split('-').map(Number); for (let n = a; n <= (b || a); n++) zone.set(n, v); });
  fill(d.known, true); fill(d.sydney, false);
  SUB.zone = zone; SUB.rows = d.places.split('|').flatMap(g => { const [k, l] = g.split(':'); const names = [...new Map(l.split(',').map(n => [sbJoin(n), n])).values()]; return names.map(n => ({ n, k: sbKey(n), j: sbJoin(n), s: k.slice(4), p: k.slice(0, 4), c: names.length })); });
}
function sbLoad() {
  if (SUB.rows) return Promise.resolve();
  if (SUB.loading) return SUB.loading;
  const m = (location.search || '').match(/[?&]v=([^&]*)/), v = m ? m[1] : '0';
  SUB.loading = new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = 'vendor/au-suburbs.js?v=' + encodeURIComponent(v);
    s.onload = ok; s.onerror = no; document.head.appendChild(s);
  }).then(() => sbUse(window.AU_SUBURBS)).catch(e => { SUB.loading = null; throw e; });
  return SUB.loading;
}
/* true = outside Greater Sydney, false = in it, null = blank, overseas, not a postcode we know, or the list is not here */
function outsideSydney(postcode) {
  const p = String(postcode || '').trim();
  return SUB.zone && /^\d{4}$/.test(p) && SUB.zone.has(Number(p)) ? SUB.zone.get(Number(p)) : null;
}
/* what was typed can be a suburb, a postcode, or both, with or without a state: "richmond", "2753", "richmond nsw". The whole name first, then how it starts, then a later word; NSW first, and Greater Sydney before the rest of it. The same name twice: the postcode with more suburbs first, so Parramatta is 2150 before its post office boxes. */
function sbSearch(q) {
  const w = sbKey(q).split(' '), pc = w.find(x => /^\d{1,4}$/.test(x)) || '', st = w.length > 1 && /^(nsw|act|vic|qld|sa|wa|tas|nt)$/.test(w[w.length - 1]) ? w.pop().toUpperCase() : '', name = w.filter(x => x !== pc).join(' '), j = sbJoin(name);
  if (!SUB.rows || (name.length < 2 && pc.length < 3)) return [];
  const rank = r => r.j === j ? 0 : r.j.startsWith(j) ? 1 : (' ' + r.k).includes(' ' + name) ? 2 : 9;
  return SUB.rows.filter(r => r.p.startsWith(pc) && (!st || r.s === st) && rank(r) < 9).sort((a, b) => rank(a) - rank(b) || (b.s === 'NSW') - (a.s === 'NSW') || outsideSydney(a.p) - outsideSydney(b.p) || a.k.localeCompare(b.k) || b.c - a.c || a.p.localeCompare(b.p));
}
/* "12 Example St, Katoomba NSW 2780" -> { address, suburb, state, postcode }. Without a state it needs a suburb that has that postcode. null = not an address like that, so it is left alone.
   When it is not clear where the street ends ("12 Example St Leonards"), the street and suburb stay together in address. It cannot tell whether the street exists. */
const SUB_STATE = { 'new south wales': 'NSW', victoria: 'VIC', queensland: 'QLD', 'south australia': 'SA', 'western australia': 'WA', tasmania: 'TAS', 'northern territory': 'NT', 'australian capital territory': 'ACT' };
const sbState = s => SUB_STATE[sbKey(s)] || String(s || '').trim().toUpperCase();
const SUB_STREET = /\b(st|street|rd|road|ave?|avenue|dr|drive|pl|place|ln|lane|cres|crescent|ct|court|cl|close|pde|parade|hwy|highway|way|tce|terrace|bvd|blvd|boulevard|cct|circuit|gr|grove|sq|square|esp|esplanade)\.?$/i;
function sbParse(text) {
  const t = String(text || '').replace(/\s*[\r\n]+\s*/g, ', ').replace(/\s+/g, ' ').trim();
  const m = /^(.*?)(?:[\s,]+(NSW|ACT|VIC|QLD|SA|WA|TAS|NT|New South Wales|Victoria|Queensland|South Australia|Western Australia|Tasmania|Northern Territory|Australian Capital Territory))?[\s,]+(\d{4})(?:[\s,]+Australia)?[\s,.]*$/i.exec(t); if (!m) return null;
  const postcode = m[3], rest = m[1].replace(/[\s,]+$/, ''), cut = rest.lastIndexOf(','), before = rest.slice(0, cut + 1), tail = rest.slice(cut + 1).trim(), w = tail.split(' '), rows = SUB.rows || [];
  const named = i => { const j = sbJoin(w.slice(i).join(' ')); return j ? rows.filter(r => r.j === j) : []; }, at = i => named(i).find(r => r.p === postcode && (!m[2] || r.s === sbState(m[2])));
  const i = w.findIndex((x, n) => at(n));   /* the longest ending that is a suburb with this postcode */
  const state = m[2] ? sbState(m[2]) : i >= 0 ? at(i).s : '', out = (address, suburb) => ({ address: address.replace(/[\s,]+$/, ''), suburb, state, postcode });
  if (!state) return null;
  const whole = at(0) || named(0).find(r => r.s === state) || named(0)[0]; if (whole) return out(before, whole.n);
  if (i > 0) {   /* no comma before the suburb: only when what is left reads as a street, and no longer suburb name fits */
    const street = w.slice(0, i).join(' ');
    if (/[a-z]{2}/i.test(street) && !w.some((x, n) => n < i && named(n).some(r => r.s === state)) && (!/^(st|saint)\b/i.test(w[i]) || SUB_STREET.test(street))) return out((before + ' ' + street).trim(), at(i).n);
  } else if (cut >= 0 && tail && !/\d/.test(tail) && !SUB_STREET.test(tail)) return out(before, tail);
  return m[2] ? out(rest, '') : null;
}

/* the four address fields for a form (d = the saved details) */
function sbFields(d) {
  return [{ k: 'address', label: 'Street address', value: d.address, full: true, placeholder: 'Or paste the whole address' }, { k: 'suburb', label: 'Suburb', value: d.suburb, help: ' ' }, { k: 'state', label: 'State', value: d.state }, { k: 'postcode', label: 'Postcode', value: d.postcode }];
}
/* Brings them to life in an open form that also has the Outside Sydney tick. The tick follows the postcode, but only once the postcode is a different one from when the form opened; a tick
   changed by hand stays until the postcode changes again. A postcode that is blank or not known puts back the tick there was.
   own = the suburb the postcode came with. Nothing is decided while a suburb is being typed, only on leaving the box or pressing a button (settle): a different suburb takes a PICKED postcode away, and
   the same name typed back brings it back. A postcode that was saved or pasted (own.kept) is never taken away; a line says so when it does not fit the suburb.
   Returns { hand(): the tick was changed by hand, off(bool): the address does not count (someone already in Yatra was picked) }. */
function sbBind(root) {
  const $f = k => $('#f_' + k, root), ad = $f('address'), su = $f('suburb'), st = $f('state'), pc = $f('postcode'), tick = $f('outside_sydney'), wrap = su.parentElement;
  const pc0 = pc.value.trim(); let base = tick.checked, hand = false, off = false, last = pc0, rows = [], cur = -1, now = sbJoin(su.value), own = pc0 ? { n: su.value.trim(), p: pc0, s: st.value.trim(), kept: true } : null;
  wrap.classList.add('sb-wrap');
  [['role', 'combobox'], ['aria-autocomplete', 'list'], ['aria-expanded', 'false'], ['aria-controls', 'sbList'], ['aria-describedby', 'sbHelp'], ['autocomplete', 'off']].forEach(([k, v]) => su.setAttribute(k, v));
  const help = $('.nx-help', wrap), hint = 'Type a suburb or postcode, then pick it.'; help.id = 'sbHelp'; help.textContent = hint; pc.inputMode = 'numeric';
  su.insertAdjacentHTML('afterend', '<div class="sb-list" id="sbList" role="listbox" aria-label="Suburbs" hidden></div>');
  wrap.insertAdjacentHTML('beforeend', '<div class="sb-flag" role="status" id="sbFlag"></div><div class="sb-say" role="status" id="sbSay"></div>');
  const box = $('#sbList', root), say = $('#sbSay', root), flag = $('#sbFlag', root);
  const odd = () => {   /* the suburb and the postcode do not belong together */
    const j = sbJoin(su.value), p = pc.value.trim(), s = sbState(st.value), all = SUB.rows && j && /^\d{4}$/.test(p) ? SUB.rows.filter(r => r.j === j) : null; if (!all) return false;
    return all.length ? !all.some(r => r.p === p && (!s || r.s === s)) : !!(own && own.kept && own.n && own.p === p && sbJoin(own.n) !== j);
  };
  const note = () => {
    const t = off || sbJoin(su.value) !== now ? [] : [odd() ? "That postcode doesn't match the suburb. Check it." : '', tick.checked && outsideSydney(pc.value) ? 'Flagged as Outside Sydney' : ''].filter(Boolean);
    if (flag.textContent !== t.join('')) flag.innerHTML = t.map(x => '<span>' + ico('info') + x + '</span>').join(''); help.hidden = !!t.length;   /* the note takes the place of the hint, so nothing moves */
  };
  const zone = () => { const p = pc.value.trim(), z = off || p === pc0 ? null : outsideSydney(p); if (z !== null || p === pc0) hand = false; tick.checked = z === null ? base : z; note(); };
  const moved = () => { const p = pc.value.trim(); if (p !== last) { last = p; zone(); } };
  const close = () => { box.hidden = true; cur = -1; su.setAttribute('aria-expanded', 'false'); su.removeAttribute('aria-activedescendant'); };
  const mark = i => { cur = i; $$('.sb-opt', box).forEach((o, n) => { o.setAttribute('aria-selected', String(n === i)); if (n === i) o.scrollIntoView({ block: 'nearest' }); }); if (i < 0) su.removeAttribute('aria-activedescendant'); else su.setAttribute('aria-activedescendant', 'sbO' + i); };
  const open = () => {
    const all = sbSearch(su.value); rows = all.slice(0, 8);
    if (SUB.rows) help.textContent = !rows.length && su.value.trim().length > 2 ? 'Not in the list. You can keep what you typed.' : hint;
    if (!rows.length) { close(); say.textContent = help.textContent === hint ? '' : help.textContent; return; }
    box.innerHTML = rows.map((r, i) => '<div class="sb-opt" role="option" id="sbO' + i + '" aria-selected="false" data-i="' + i + '"><span><b>' + esc(r.n + ' ' + r.s + ' ' + r.p) + '</b> · ' + (outsideSydney(r.p) ? 'Outside Sydney' : 'Greater Sydney') + '</span></div>').join('');
    box.hidden = false; su.setAttribute('aria-expanded', 'true'); mark(-1);
    say.textContent = all.length > rows.length ? 'First ' + rows.length + ' of ' + all.length + ' suburbs. Type more to narrow it.' : all.length + (all.length === 1 ? ' suburb' : ' suburbs');
    box.scrollIntoView({ block: 'nearest' }); wrap.scrollIntoView({ block: 'nearest' });   /* the list, then the label and the box: they matter more when not everything fits */
  };
  const fill = (r, kept) => { su.value = r.n; st.value = r.s; pc.value = r.p; own = { n: r.n, p: r.p, s: r.s, kept: !!kept }; now = sbJoin(r.n); close(); moved(); note(); };
  const settle = () => {
    const j = sbJoin(su.value); if (!SUB.rows || j === now) return;
    now = j;
    if (own && j === sbJoin(own.n)) { if (own.was && !pc.value.trim()) { pc.value = last = own.p; if (!st.value.trim()) st.value = own.s; [tick.checked, base, hand] = own.was; own.was = null; } }
    else {
      if (own && !own.kept && pc.value.trim() === own.p) { own.was = [tick.checked, base, hand]; pc.value = ''; if (st.value.trim() === own.s) st.value = ''; moved(); }
      const same = pc.value.trim() || !['', 'NSW'].includes(sbState(st.value)) ? [] : SUB.rows.filter(r => r.j === j && r.s === 'NSW');
      if (same.length === 1) { fill(same[0]); say.textContent = same[0].n + ' NSW ' + same[0].p + ' filled in'; }   /* typed in full but not picked: the only one in NSW */
    }
    note();
  };
  const pick = i => { fill(rows[i]); say.textContent = rows[i].n + ' ' + rows[i].s + ' ' + rows[i].p + ' picked'; };
  const split = p => { if (p.address || document.activeElement !== su) ad.value = p.address; fill({ n: p.suburb, s: p.state, p: p.postcode }, true); };
  su.addEventListener('input', () => { note(); open(); });
  su.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (box.hidden) { open(); if (box.hidden) return; } const n = rows.length; mark(e.key === 'ArrowDown' ? (cur + 1) % n : (cur <= 0 ? n : cur) - 1); }
    else if (e.key === 'Enter' && !box.hidden) { e.preventDefault(); if (cur >= 0 || rows.length === 1) pick(Math.max(cur, 0)); }   /* the only match needs no arrow key */
    else if (e.key === 'Escape' && !box.hidden) { e.preventDefault(); e.stopPropagation(); close(); }   /* only the list, not the form */
  });
  su.addEventListener('blur', () => { close(); settle(); });
  root.addEventListener('click', e => { if (e.target.closest('.modal-f')) settle(); }, true);   /* before Save reads the fields: a phone can press a button without leaving the box */
  box.addEventListener('mousedown', e => e.preventDefault());   /* the keyboard stays in the box */
  box.addEventListener('click', e => { const o = e.target.closest('.sb-opt'); if (o) pick(Number(o.dataset.i)); });
  /* a whole address pasted into an empty box (or over everything in it) is split up; anything else pastes as usual */
  [ad, su].forEach(el => el.addEventListener('paste', e => {
    const p = el.selectionEnd - el.selectionStart === el.value.length && e.clipboardData && sbParse(e.clipboardData.getData('text')); if (!p) return;
    e.preventDefault(); split(p);
  }));
  ad.addEventListener('change', () => { const p = !su.value.trim() && !pc.value.trim() && sbParse(ad.value); if (p) split(p); });   /* typed in full, or filled in by the browser */
  ['input', 'change'].forEach(ev => { pc.addEventListener(ev, () => { moved(); note(); }); st.addEventListener(ev, note); });
  tick.addEventListener('change', () => { base = tick.checked; hand = true; note(); });
  sbLoad().then(() => { if (!hand) zone(); else note(); if (document.activeElement !== su) settle(); else if (sbJoin(su.value) !== now) open(); }, () => { help.textContent = 'Could not load the suburb list. Type the suburb, state and postcode.'; });
  return { hand: () => hand, off: v => { off = v; if (!hand) zone(); else note(); } };
}
