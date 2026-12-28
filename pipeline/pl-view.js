'use strict';
/* pl-view.js · Yatra · My view: each person's own page size, row spacing, menu, start page and pet.
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope. */
/* Saved in this browser only, under yl_view_<name>: { v, size, rows, start, pet, pets, petsound, petroam, menu: { groups: [{ id, name, items }], hidden } }. pet: the chosen pet
   when it is not Pip (PETS in pl-pip.js); pets: 'off' when it should not come out to play, petsound: 'on' when it may make noises (pl-pipplay.js). Only what was changed is kept, so with
   nothing saved every look is exactly the standard one. theme.js keeps a copy of size and rows (yl_size, yl_rows) for the first paint.
   The menu is presentation only: hiding or showing a page never changes who may open it (each route checks that itself). Overview is always first,
   Admin always last and only for admins; neither is ever part of the saved menu. */
const VW = { d: {}, blocked: false, panel: null, bound: false };
const VW_MAIN = 'Main', VW_MAXG = 6, VW_NAME = 24;
const VW_SIZES = [['small', 'Small', '70%'], ['medium', 'Medium', '85%'], ['large', 'Large', '100%']];
function viewKey() { return 'yl_view_' + (ME.name || 'me'); }

/* ---------- the menu ---------- */
/* every page that can be moved, from the two lists in pl-router.js, so a page added there turns up here by itself in its own group */
function viewPages() {
  return NAV.filter(n => !n[2] && n[0] !== '#/').map(n => ({ k: n[0].slice(1), label: n[1], ico: NAV_ICO[n[0]] || 'list', g: VW_MAIN }))
    .concat(miscPages().map(x => ({ k: x[0].slice(1), label: x[1], ico: MISC_ICO[x[0]] || 'list', g: x[2] })));
}
function viewStd() {
  const gs = [];
  viewPages().forEach(p => { let g = gs.find(x => x.name === p.g); if (!g) gs.push(g = { id: p.g.toLowerCase(), name: p.g, items: [] }); g.items.push(p.k); });
  return { groups: gs, hidden: [] };
}
function viewName(v) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : ''; }
const viewSame = (a, b) => a.toLowerCase() === b.toLowerCase();
/* A saved menu made safe: damaged, unknown and repeated entries are dropped, and a page that is missing (or new) goes back to its own group. */
function viewLayout(raw) {
  if (raw === undefined) raw = VW.d.menu;
  const std = viewStd(), pages = viewPages(), known = new Set(pages.map(p => p.k)), seen = new Set(), out = { groups: [], hidden: [] };
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.groups)) return std;
  raw.groups.forEach(g => {
    if (!g || typeof g !== 'object' || out.groups.length >= VW_MAXG || typeof g.id !== 'string' || !/^[a-z0-9]{1,12}$/.test(g.id)) return;
    const name = viewName(g.name), n = Array.from(name).length;
    if (!n || n > VW_NAME || out.groups.some(x => x.id === g.id || viewSame(x.name, name))) return;
    const items = (Array.isArray(g.items) ? g.items : []).filter(k => known.has(k) && !seen.has(k) && seen.add(k));
    out.groups.push({ id: g.id, name, items });
  });
  if (!out.groups.length) return std;
  pages.forEach(p => { if (!seen.has(p.k)) (out.groups.find(g => g.id === p.g.toLowerCase()) || out.groups[0]).items.push(p.k); });
  out.hidden = pages.map(p => p.k).filter(k => Array.isArray(raw.hidden) && raw.hidden.includes(k));
  return out;
}
/* what the menu draws: top (the first group; its heading only once it is renamed), more (the other groups that have something to show) and hidden */
function viewMenu() {
  const L = viewLayout(), by = {}; viewPages().forEach(p => { by[p.k] = p; });
  const shown = g => ({ name: g.name, items: g.items.filter(k => !L.hidden.includes(k)).map(k => by[k]) });
  return { top: Object.assign(shown(L.groups[0]), { head: L.groups[0].name !== VW_MAIN }), more: L.groups.slice(1).map(shown).filter(g => g.items.length), hidden: L.groups.flatMap(g => g.items).filter(k => L.hidden.includes(k)).map(k => by[k]) };
}
function viewHidden(k) { return viewLayout().hidden.includes(k); }
function viewIsStd() { return JSON.stringify(viewLayout()) === JSON.stringify(viewStd()); }

/* ---------- saving ---------- */
/* read this person's choices; anything that is not one of the known values counts as not chosen */
function viewLoad() {
  let r = null; try { r = JSON.parse(localStorage.getItem(viewKey()) || 'null'); } catch (e) { r = null; }
  const d = {}; if (!r || typeof r !== 'object') r = {};
  if (VW_SIZES.some(s => s[0] === r.size)) d.size = r.size;
  if (r.rows === 'compact') d.rows = r.rows;
  if (typeof r.start === 'string') d.start = r.start;
  if (typeof PETS !== 'undefined' && r.pet !== 'pip' && PETS.some(p => p.id === r.pet)) d.pet = r.pet;
  if (r.pets === 'off') d.pets = 'off';
  if (r.petsound === 'on') d.petsound = 'on';
  if (r.petroam === 'lots' || r.petroam === 'away') d.petroam = r.petroam;
  if (r.menu && typeof r.menu === 'object') d.menu = r.menu;
  VW.d = d;
}
function viewSave() {
  try {
    const d = Object.assign({ v: 1 }, VW.d);
    if (Object.keys(VW.d).length) localStorage.setItem(viewKey(), JSON.stringify(d)); else localStorage.removeItem(viewKey());
    VW.blocked = false;
  } catch (e) { VW.blocked = true; }   /* the choices still work until the page is closed; the panel says so */
  viewSaveNote();
}
function viewCanSave() { try { localStorage.setItem('yl_view_test', '1'); localStorage.removeItem('yl_view_test'); return true; } catch (e) { return false; } }

/* ---------- applying ---------- */
/* Size and rows. Page positions are kept in screen pixels, so a new size scales them (and the page you are on) to land in the same place. */
function viewApply() {
  const z0 = bodyZoom(), y = window.scrollY;
  if (window.ylView) { window.ylView.mine = true; window.ylView.set(VW.d.size || '', VW.d.rows || ''); }
  const k = bodyZoom() / z0; if (k === 1) return;
  Object.keys(SCROLLY).forEach(h => { SCROLLY[h] = SCROLLY[h] * k; });
  window.scrollTo(0, y * k);
  window.dispatchEvent(new Event('resize'));   /* everything that places itself (dialog heights, the tab highlight, the tour) measures again */
  plMapResize();
}
/* boot(): before the app shows */
function viewBoot() {
  viewLoad(); viewApply(); viewBind();
  document.documentElement.setAttribute('data-myview', '');   /* the My view buttons only show once it works */
}
function viewBind() {
  if (VW.bound) return; VW.bound = true;
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-view-open]'); if (b) { if (document.documentElement.hasAttribute('data-navopen')) navDrawer(false); viewOpen(); } });
  window.addEventListener('storage', e => { if (e.key !== viewKey()) return; navTry(() => { viewLoad(); viewApply(); if ($('#nav').dataset.built) navBuild(); if (typeof petRefresh === 'function') petRefresh(); if (VW.panel) VW.panel.outside(); }); });   /* changed in another tab */
}
/* the pages this person can start on: their menu plus the hidden pages, and Admin for admins only */
function viewStarts() {
  const by = viewPages(), ks = viewLayout().groups.flatMap(g => g.items);
  return [['/', 'Overview']].concat(ks.map(k => [k, by.find(p => p.k === k).label]), ME.admin ? [['/admin', 'Admin']] : []);
}
function viewStartOf() { const s = VW.d.start; return viewStarts().some(x => x[0] === s) ? s : '/'; }
/* boot(), before the first page is drawn. Only a fresh opening with no page in the address: a history entry that was drawn before (a refresh or Back) carries
   the number navMark() gave it and is left alone, and so is any link. A sign-in in the same tab clears that number (siDone in pl-signin.js), so it counts as a fresh opening. */
function viewStart() {
  if ((location.hash || '').replace(/^#/, '') || (history.state && typeof history.state.nxi === 'number')) return;
  const s = viewStartOf(); if (s === '/') return;
  try { history.replaceState(history.state, '', '#' + s); } catch (e) {}
}

/* ---------- the panel ---------- */
function viewSaveNote() {
  const n = VW.panel && $('#vwBlocked', VW.panel.el); if (!n) return;
  const t = VW.blocked ? 'This browser is not letting Yatra save your choices. They work until you close or refresh this page. To keep them, allow this site to store data in your browser settings.' : '';
  if (n.textContent !== t) n.textContent = t; n.hidden = !t;
}
function viewSay(t) { const s = VW.panel && $('#vwSay', VW.panel.el); if (s) s.textContent = t; }
/* change the menu: fn edits a clean copy, then it is saved and the menu is drawn again */
function viewEdit(fn) {
  const L = viewLayout(); fn(L); VW.d.menu = L; if (viewIsStd()) delete VW.d.menu;
  viewSave(); navBuild();
}
function viewSet(k, v) { if (v) VW.d[k] = v; else delete VW.d[k]; viewSave(); if (k === 'size') pageFade(viewApply); else viewApply(); }
/* the pet (pet: its id, '' for Pip) and whether it comes out to play (pets: 'off', or '' for on) and makes noises (petsound: 'on', or '' for off). The helper button follows straight away */
function viewPet(k, v) { if (v) VW.d[k] = v; else delete VW.d[k]; viewSave(); if (typeof petRefresh === 'function') petRefresh(); }
/* a new name for a group: the clean name, or an error to show under the box */
function viewNameCheck(v, L, id) {
  const name = viewName(v), n = Array.from(name).length;
  if (!n) throw new Error('Type a name for the group.');
  if (n > VW_NAME) throw new Error('Use ' + VW_NAME + ' characters or fewer.');
  if (id && !L.groups.some(g => g.id === id)) throw new Error('This group was removed in another tab.');
  const same = L.groups.find(g => g.id !== id && viewSame(g.name, name)); if (same) throw new Error('You already have a group called ' + same.name + '. Use a different name.');
  return name;
}
function viewAddGroup(v) {
  const L0 = viewLayout();
  if (L0.groups.length >= VW_MAXG) throw new Error('You can have up to ' + VW_MAXG + ' groups. Remove one first.');
  const name = viewNameCheck(v, L0); let i = 1; while (L0.groups.some(g => g.id === 'g' + i)) i++;
  viewEdit(L => { L.groups.push({ id: 'g' + i, name, items: [] }); });
  return name;
}
function viewRename(id, v) { const name = viewNameCheck(v, viewLayout(), id); viewEdit(L => { L.groups.find(g => g.id === id).name = name; }); return name; }
function viewRemove(id) { viewEdit(L => { const i = L.groups.findIndex(g => g.id === id); if (i < 1) return; L.groups[0].items.push(...L.groups[i].items); L.groups.splice(i, 1); }); }   /* the first group always stays */
function viewMove(k, by) { viewEdit(L => { const it = L.groups.find(g => g.items.includes(k)).items, i = it.indexOf(k), j = i + by; if (j < 0 || j >= it.length) return; it.splice(i, 1); it.splice(j, 0, k); }); }
function viewRegroup(k, id) { viewEdit(L => { const to = L.groups.find(g => g.id === id); if (!to) return; L.groups.forEach(g => { g.items = g.items.filter(x => x !== k); }); to.items.push(k); }); }
function viewShow(k, on) { viewEdit(L => { L.hidden = L.hidden.filter(x => x !== k); if (!on) L.hidden.push(k); }); }
function viewGroupMove(id, by) { viewEdit(L => { const i = L.groups.findIndex(g => g.id === id), j = i + by; if (i < 0 || j < 0 || j >= L.groups.length) return; const g = L.groups.splice(i, 1)[0]; L.groups.splice(j, 0, g); }); }
function viewReset() { const size = VW.d.size; VW.d = {}; viewSave(); if (size) pageFade(viewApply); else viewApply(); navBuild(); if (typeof petRefresh === 'function') petRefresh(); }   /* the pet goes back to Pip, switched on, with its noises off */

function viewMenuHtml() {
  const L = viewLayout(), by = {}; viewPages().forEach(p => { by[p.k] = p; });
  const btn = (at, name, d, off) => '<button type="button" class="nx-btn icon quiet sm" ' + at + '="' + d + '"' + (off ? ' disabled' : '') + ' aria-label="Move ' + esc(name) + (d < 0 ? ' up' : ' down') + '" title="' + (d < 0 ? 'Up' : 'Down') + '">' + ico('chev') + '</button>';
  const fixed = (i, t, s) => '<div class="vw-row vw-fixed"><span class="vw-nm">' + ico(i) + '<span>' + t + '</span></span><span class="nx-muted">' + s + '</span></div>';
  return fixed('home', 'Overview', 'Always first') + L.groups.map((g, gi) => '<div class="vw-grp" data-g="' + g.id + '" data-rq="' + g.id + '"><div class="vw-grph"><input class="nx-in" id="vwg_' + g.id + '" value="' + esc(g.name) + '" maxlength="' + VW_NAME + '" aria-label="Group name" autocomplete="off">' +
    '<span class="vw-ctl">' + (gi ? '<button type="button" class="nx-btn sm quiet" data-rm aria-label="Remove group ' + esc(g.name) + '">Remove</button>' : '') + btn('data-gmv', 'group ' + g.name, -1, !gi) + btn('data-gmv', 'group ' + g.name, 1, gi === L.groups.length - 1) + '</span></div>' +
    (g.items.length ? g.items.map((k, i) => '<div class="vw-row' + (L.hidden.includes(k) ? ' is-off' : '') + '" data-p="' + k + '" data-rq="' + g.id + k + '"><span class="vw-nm">' + ico(by[k].ico) + '<span>' + esc(by[k].label) + '</span></span><span class="vw-ctl">' + btn('data-mv', by[k].label, -1, !i) + btn('data-mv', by[k].label, 1, i === g.items.length - 1) +
      '<select class="nx-sel sm" data-grp aria-label="Group for ' + esc(by[k].label) + '">' + L.groups.map(x => '<option value="' + x.id + '"' + (x === g ? ' selected' : '') + '>' + esc(x.name) + '</option>').join('') + '</select>' +
      '<label class="nx-check"><input type="checkbox" data-show' + (L.hidden.includes(k) ? '' : ' checked') + ' aria-label="Show ' + esc(by[k].label) + ' in the menu"> Show</label></span></div>').join('')
      : '<div class="nx-help vw-none">No pages yet. This group shows in the menu once it has one.</div>') + '</div>').join('') + (ME.admin ? fixed('admin', 'Admin', 'Always last') : '') +
    '<div class="vw-add"><input class="nx-in" id="vwNew" placeholder="New group name" aria-label="New group name" maxlength="' + VW_NAME + '" autocomplete="off"' + (L.groups.length >= VW_MAXG ? ' disabled' : '') + '><button type="button" class="nx-btn" id="vwAdd"' + (L.groups.length >= VW_MAXG ? ' disabled' : '') + '>' + ico('plus') + 'Add group</button></div>' +
    (L.groups.length >= VW_MAXG ? '<div class="nx-help">You have ' + VW_MAXG + ' groups, which is the most. Remove one to add another.</div>' : '');
}
/* open it; if it cannot be drawn, take the half-made dialog away and say so. Yatra itself is not touched. */
function viewOpen() {
  const n = modalStack.length;
  try { viewPanel(); } catch (e) {
    console.warn('[my view] panel', e); VW.panel = null;
    modalStack.slice(n).forEach(m => { try { m.close(); } catch (x) {} });
    errorModal('My view could not open. The rest of Yatra works as normal. Refresh the page to try again.');
  }
}
function viewPanel() {
  if (VW.panel) return;
  const root = document.documentElement, opener = document.activeElement && document.activeElement.id;
  const sec = (t, help, body) => '<section class="vw-sec"><h4 class="nx-fhead">' + t + '</h4>' + (help ? '<p class="nx-help">' + help + '</p>' : '') + body + '</section>';
  const seg = (id, label, list) => '<div class="nx-seg" id="' + id + '" role="group" aria-label="' + label + '">' + list.map(x => '<button type="button" data-v="' + x[0] + '" aria-pressed="false">' + x[1] + (x[2] ? ' <small>' + x[2] + '</small>' : '') + '</button>').join('') + '</div>';
  let mo = null, later = false, held = false;   /* later: another tab changed the menu while a name was being typed here */
  const down = () => { held = true; }, up = () => { held = false; settle(); };
  const m = openModal({
    title: 'My view', wide: true, noFocus: true,
    body: '<div class="vw"><p class="nx-muted vw-lead">Changes show straight away and are saved for you on this device only.</p><div class="nx-err" id="vwBlocked" role="alert" hidden></div>' +
      sec('Appearance', '', '<div class="vw-line"><div class="nx-seg" role="group" aria-label="Light or dark"><button type="button" data-theme-tone="light">Light</button><button type="button" data-theme-tone="dark">Dark</button></div>' +
        '<button type="button" class="nx-chip" data-look-toggle>New look</button></div>') +
      (typeof PETS !== 'undefined' ? sec('Pet', 'Your helper in the corner. It comes out to roam around the screen. You can click straight through it, and it runs off if your mouse gets close.',
        '<div class="vw-pets" role="group" aria-label="Pet">' + PETS.filter(p => petHas(p.id)).map(p => '<button type="button" class="vw-pet" data-pet="' + p.id + '" aria-pressed="false">' + petFace('', p.id) + '<span><b>' + esc(p.name) + '</b><small>' + esc(p.animal) + '</small></span></button>').join('') + '</div>' +
        '<label class="nx-check vw-play"><input type="checkbox" id="vwPlay"> Let my pet come out and play</label>' +
        (typeof petRoam === 'function' ? '<div class="vw-line" id="vwRoamL">' + seg('vwRoam', 'How often it roams', [['lots', 'All the time'], ['', 'Now and then'], ['away', 'Only when I’m away']]) + '</div>' : '') +
        (typeof petCard === 'function' ? '<label class="nx-check vw-play"><input type="checkbox" id="vwNoise" aria-describedby="vwNoiseH"> Pet noises</label><p class="nx-help" id="vwNoiseH">Off to start with. Turn it on to hear them.</p>' : '')) : '') +
      sec('Size', '<span id="vwSizeH"></span>', seg('vwSize', 'Size', VW_SIZES)) +
      sec('Row spacing', 'How tall the rows are in tables and lists.', seg('vwRows', 'Row spacing', [['', 'Comfortable'], ['compact', 'Compact']])) +
      sec('Start page', 'The page you see first when you open Yatra.', '<select class="nx-sel" id="vwStart" aria-label="Start page"></select>') +
      sec('Menu', 'Use the arrows to change the order, and the list beside a page to change its group. Untick Show to move a page into Hidden pages.<span id="vwOld"> The first group is the bar across the top. The rest are under More.</span>',
        '<label class="nx-check" id="vwFoldL"><input type="checkbox" id="vwFold"> Collapse the menu to icons</label><div id="vwMenu"></div>') +
      '<div class="nx-sr" id="vwSay" role="status" aria-live="polite"></div></div>',
    onClose() {
      if (typeof petHush === 'function') petHush();   /* a pet over a card goes with the panel */
      if (mo) mo.disconnect(); window.removeEventListener('resize', press); document.removeEventListener('pointerdown', down, true); ['pointerup', 'pointercancel'].forEach(n => document.removeEventListener(n, up, true)); VW.panel = null;
      const a = document.activeElement; if (a && a !== document.body && !m.el.contains(a)) return;   /* the button that opened it was drawn again: put focus on the new one */
      const back = [opener, 'navOpen', 'viewBtn'].map(x => x && document.getElementById(x)).find(x => x && x.getBoundingClientRect().right > 0 && x.offsetWidth); if (back) back.focus({ preventScroll: true });
    },
    buttons: [{ label: 'Reset to default', cls: 'vw-reset', run: async () => {
      if (await confirmBox('Reset to default?', 'Your size, row spacing, start page and menu go back to the standard ones, and groups you made are removed. Your pet goes back to Pip and comes out to play again, and pet noises are switched off. Light or Dark and your look stay as they are.', 'Reset')) { viewReset(); paint(); viewSay('Reset to default'); }
      setTimeout(() => { const b = $('.modal-f .nx-btn', m.el); if (b) b.focus(); }, 0);
      return false;
    } }, { label: 'Done', primary: true, run: () => !$('.nx-ferr', m.el) }]   /* a group name that cannot be used keeps the panel open, with the reason under it */
  });
  const el = m.el, q = s => $(s, el), at = Date.now();
  /* the second press of a double-click lands on the dialog that has just opened: it must not close it or change anything */
  ['mousedown', 'click'].forEach(n => el.addEventListener(n, e => { const t = Date.now() - at; if (e.detail && t < 700 && (e.detail > 1 || e.target === el || (e.pointerType === 'touch' && t < 300))) { e.stopPropagation(); e.stopImmediatePropagation(); e.preventDefault(); } }, true));
  function press() {   /* the parts that follow the look and the size */
    const th = root.getAttribute('data-theme') || 'pro', quiet = root.getAttribute('data-look') === 'quiet', on = (b, v) => { if (b.getAttribute('aria-pressed') !== String(v)) b.setAttribute('aria-pressed', String(v)); };
    $$('[data-theme-tone]', el).forEach(b => on(b, (b.dataset.themeTone === 'dark') === /-dark$/.test(th)));
    on(q('[data-look-toggle]'), quiet);
    const size = VW.d.size || (quiet ? 'medium' : 'large'), phone = window.innerWidth <= 760;
    $$('#vwSize button', el).forEach(b => { on(b, phone ? b.dataset.v === 'large' : b.dataset.v === size); b.disabled = phone; });
    $$('#vwRows button', el).forEach(b => on(b, b.dataset.v === (VW.d.rows || '')));
    q('#vwSizeH').textContent = phone ? 'You can change this on a computer. Phones stay at 100%.' : 'How big everything looks on this computer.'; q('#vwOld').hidden = quiet;
    q('#vwFoldL').hidden = !quiet || phone; q('#vwFold').checked = root.getAttribute('data-nav') === 'folded';
    if (typeof petPick === 'function') { const id = petPick().id; $$('[data-pet]', el).forEach(b => on(b, b.dataset.pet === id)); const pl = q('#vwPlay'); if (pl) pl.checked = petOn(); if (typeof petRoam === 'function') { $$('#vwRoam button', el).forEach(b => { on(b, b.dataset.v === petRoam()); b.disabled = !petOn(); }); } const nz = q('#vwNoise'); if (nz) nz.checked = petSoundOn(); }
  }
  const starts = () => { q('#vwStart').innerHTML = viewStarts().map(x => '<option value="' + x[0] + '"' + (x[0] === viewStartOf() ? ' selected' : '') + '>' + esc(x[1]) + '</option>').join(''); };
  const menu = () => { later = false; q('#vwMenu').innerHTML = viewMenuHtml(); starts(); };
  const paint = () => { press(); menu(); };
  /* the same redraw after a move: what moved glides from where it was, and a page that changed group fades in at its new place */
  const glide = () => { const was = rowsNote($$('#vwMenu [data-rq]', el)); menu(); $$('#vwMenu [data-rq]', el).forEach(r => { if (!(r.dataset.rq in was)) swapIn(r, true); else rowsFlip([r], was); }); };
  const placed = (name, d, list, k) => viewSay(name + (d < 0 ? ' moved up' : ' moved down') + ', now ' + (list.indexOf(k) + 1) + ' of ' + list.length);
  /* after a list redraw the same control keeps the focus (or its neighbour, when it has just been switched off) */
  const focus = (k, s) => { const r = q('[data-p="' + k + '"]'); if (!r) return; const b = $(s, r), t = b && !b.disabled ? b : $('[data-mv]:not([disabled])', r) || $('[data-grp]', r); if (t) t.focus({ preventScroll: true }); if (r.scrollIntoView) r.scrollIntoView({ block: 'nearest' }); };
  const bad = (inp, msg) => {
    const old = $('#' + inp.id + '_e', el); if (old) old.remove();
    if (!msg) { inp.removeAttribute('aria-invalid'); inp.removeAttribute('aria-describedby'); return; }
    inp.setAttribute('aria-invalid', 'true'); inp.setAttribute('aria-describedby', inp.id + '_e');
    inp.parentElement.insertAdjacentHTML('afterend', '<div class="nx-ferr" id="' + inp.id + '_e" role="alert">' + esc(msg) + '</div>');
  };
  const add = () => { const i = q('#vwNew'); try { const name = viewAddGroup(i.value); menu(); viewSay('Group ' + name + ' added'); const n = q('#vwNew'); if (!n.disabled) n.focus({ preventScroll: true }); } catch (e) { bad(i, e.message); i.focus(); } };
  /* A change from another tab. The list is not drawn over a name that is being typed (or one that cannot be used yet): that waits until the person leaves the box,
     and until the press that took them out of it has landed. What they had typed for a new group, and their place in the list, are kept. */
  const typing = () => { const a = document.activeElement; return !!(a && el.contains(a) && a.matches('.vw input.nx-in')) || !!q('[aria-invalid="true"]'); };
  const here = () => { const a = document.activeElement; if (!a || !el.contains(a)) return ''; if (a.id) return '#' + a.id; const r = a.closest('[data-p]'), g = a.closest('[data-g]'), n = ['data-mv', 'data-gmv', 'data-grp', 'data-show', 'data-rm'].find(x => a.hasAttribute(x)); return n && g ? (r ? '[data-p="' + r.dataset.p + '"] ' : '[data-g="' + g.dataset.g + '"] .vw-grph ') + '[' + n + (a.getAttribute(n) ? '="' + a.getAttribute(n) + '"' : '') + ']' : ''; };
  const redraw = () => { const w = here(), v = q('#vwNew').value; menu(); q('#vwNew').value = v; const t = w && q(w); if (t && !t.disabled) t.focus({ preventScroll: true }); };
  function settle() { if (later) setTimeout(() => { if (later && !m.gone && !held && !typing()) redraw(); }, 60); }
  const outside = () => { press(); if (typing() || held) later = true; else redraw(); };
  VW.panel = { el, paint, outside };
  document.addEventListener('pointerdown', down, true); ['pointerup', 'pointercancel'].forEach(n => document.addEventListener(n, up, true)); el.addEventListener('focusout', settle);
  mo = new MutationObserver(press); mo.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-look', 'data-nav'] });
  window.addEventListener('resize', press);
  q('.vw').addEventListener('click', e => {
    const b = e.target.closest('button'), row = e.target.closest('[data-p]'); if (!b || b.disabled) return;
    const box = b.closest('[data-g]'); if (box && !viewLayout().groups.some(g => g.id === box.dataset.g)) return menu();   /* gone in another tab */
    if (b.closest('#vwSize')) { viewSet('size', b.dataset.v); press(); }
    else if (b.closest('#vwRows')) { viewSet('rows', b.dataset.v); press(); }
    else if (b.closest('#vwRoam')) { viewPet('petroam', b.dataset.v); press(); viewSay(petName() + (b.dataset.v === 'lots' ? ' will be around all the time' : b.dataset.v ? ' will only come out when you are away' : ' will come out now and then')); }
    else if (b.dataset.pet) { viewPet('pet', b.dataset.pet === 'pip' ? '' : b.dataset.pet); press(); viewSay(petName() + ' is your pet now'); if (typeof petThanks === 'function') petThanks(b); }
    else if (b.dataset.mv) { const k = row.dataset.p, d = Number(b.dataset.mv); viewMove(k, d); glide(); focus(k, '[data-mv="' + d + '"]'); placed(viewPages().find(p => p.k === k).label, d, viewLayout().groups.find(g => g.items.includes(k)).items, k); }
    else if (b.dataset.gmv) {
      const id = b.closest('[data-g]').dataset.g, d = Number(b.dataset.gmv); viewGroupMove(id, d); glide();
      const h = q('[data-g="' + id + '"] .vw-grph'), t = $('[data-gmv="' + d + '"]:not([disabled])', h) || $('[data-gmv]:not([disabled])', h); if (t) t.focus({ preventScroll: true }); if (h.scrollIntoView) h.scrollIntoView({ block: 'nearest' });
      const gs = viewLayout().groups; placed('Group ' + gs.find(g => g.id === id).name, d, gs.map(g => g.id), id);
    }
    else if (b.hasAttribute('data-rm')) { const L = viewLayout(), g = L.groups.find(x => x.id === b.closest('[data-g]').dataset.g); viewRemove(g.id); glide(); viewSay(g.name + ' removed. Its pages are now in ' + L.groups[0].name + '.'); const f = q('#vwNew'); if (f) f.focus({ preventScroll: true }); }
    else if (b.id === 'vwAdd') add();
  });
  q('.vw').addEventListener('change', e => {
    const t = e.target, row = t.closest('[data-p]'), k = row && row.dataset.p;
    if (t.id === 'vwFold') { if (window.ylLook) window.ylLook.fold(t.checked); navFoldSync(); }
    else if (t.id === 'vwPlay') { viewPet('pets', t.checked ? '' : 'off'); press(); viewSay(t.checked ? petName() + ' will come out to play' : petName() + ' will stay in the corner'); }
    else if (t.id === 'vwNoise') { viewPet('petsound', t.checked ? 'on' : ''); viewSay(t.checked ? 'Pet noises are on' : 'Pet noises are off'); if (t.checked) petHello(); }
    else if (t.id === 'vwStart') viewSet('start', t.value === '/' ? '' : t.value);
    else if (t.hasAttribute('data-grp')) { viewRegroup(k, t.value); glide(); focus(k, '[data-grp]'); }
    else if (t.hasAttribute('data-show')) { viewShow(k, t.checked); row.classList.toggle('is-off', !t.checked); }
    else if (t.id.indexOf('vwg_') === 0) {   /* the list is not drawn again here: a rename ends as another button is being pressed, and that press must land */
      const id = t.id.slice(4);
      try { const name = viewRename(id, t.value); bad(t); t.value = name; $$('option[value="' + id + '"]', el).forEach(o => { o.textContent = name; }); const rm = $('[data-rm]', t.parentElement); if (rm) rm.setAttribute('aria-label', 'Remove group ' + name); $$('[data-gmv]', t.parentElement).forEach(x => x.setAttribute('aria-label', 'Move group ' + name + (x.dataset.gmv < 0 ? ' up' : ' down'))); }
      catch (x) { bad(t, x.message); }
    }
  });
  q('.vw').addEventListener('input', e => { if (e.target.getAttribute('aria-invalid')) bad(e.target); });
  q('.vw').addEventListener('keydown', e => { if (e.key !== 'Enter') return; if (e.target.id === 'vwNew') { e.preventDefault(); add(); } else if (e.target.id.indexOf('vwg_') === 0) { e.preventDefault(); e.target.blur(); e.target.focus(); } });
  VW.blocked = !viewCanSave(); viewSaveNote(); paint();
  if (typeof petCard === 'function') $$('[data-pet]', el).forEach(petCard);   /* pointing at a card: that pet's tricks (pl-pipplay.js) */
  const card = $('.modal', el); card.tabIndex = -1; card.focus({ preventScroll: true });
}
