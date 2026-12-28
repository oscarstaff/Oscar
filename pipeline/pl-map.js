'use strict';
/* pl-map.js · Yatra · Map of the aged care facilities (Placement > Facilities > Map).
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope.
   The map library (Leaflet, in vendor/) is only downloaded the first time someone opens the map.
   Tiles come from OpenStreetMap (allowed in the page's Content-Security-Policy: img-src). Pins are stored on nex_facilities (lat, lng, geo_exact).
   The suburb search works out the closest homes in the browser from vendor/au-suburb-geo.js (GeoNames, CC BY 4.0). Nothing about a student is sent anywhere. */

/* "-33.8688, 151.2093" (as copied from Google Maps or OpenStreetMap) -> [lat, lng], or null when it is not a place in Australia. */
function plParsePin(s) {
  const m = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(String(s || ''));
  if (!m) return null;
  const lat = Number(m[1]), lng = Number(m[2]);
  if (!(lat >= -45 && lat <= -9 && lng >= 110 && lng <= 155)) return null;
  return [lat, lng];
}

/* Download Leaflet once, on demand. The stylesheet ships as a JS string because connect-src does not allow fetching a .css file. */
let PL_LEAFLET = null;
function plAddScript(src, msg) {
  const m = (location.search || '').match(/[?&]v=([^&]*)/), v = m ? m[1] : '0';
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = src + '?v=' + encodeURIComponent(v); s.onload = ok; s.onerror = () => no(new Error(msg)); document.head.appendChild(s); });
}
function plLoadLeaflet() {
  if (window.L && window.L.map) return Promise.resolve();
  if (PL_LEAFLET) return PL_LEAFLET;
  const add = src => plAddScript(src, 'Could not load the map. Refresh the page and try again.');
  PL_LEAFLET = add('vendor/leaflet.js').then(() => add('vendor/leaflet-css.js')).then(() => {
    const st = document.createElement('style'); st.textContent = window.__LEAFLET_CSS || ''; document.head.appendChild(st);
  }).catch(e => { PL_LEAFLET = null; throw e; });
  return PL_LEAFLET;
}

function plProvider(notes) { const m = /Provider:\s*([^.]+)\./.exec(notes || ''); return m ? m[1].trim() : ''; }

/* ---------- which homes are closest to a suburb ---------- */
const PL_NEAR = { geo: null, loading: null, pick: null, km: 60, max: 5 };   /* geo: suburb -> [lat, lng]; pick: the suburb being looked at, kept when the list is drawn again; km: further than this is not offered as close */
const plGeoKey = r => r.p + r.s + r.j;
function plGeoUse(d, digits) {
  const geo = new Map(); let i = 0;
  d.places.split('|').forEach(g => { const [k, l] = g.split(':'); l.split(',').forEach(n => { const c = digits.slice(i, i + 11), key = k + sbJoin(n); i += 11; if (Number(c) && !geo.has(key)) geo.set(key, [-Number(c.slice(0, 5)) / 1000, Number(c.slice(5)) / 1000]); }); });
  if (i !== digits.length) throw new Error('The suburb lists do not match.');
  PL_NEAR.geo = geo;
}
function plGeoLoad() {
  if (PL_NEAR.geo && SUB.rows) return Promise.resolve();
  return PL_NEAR.loading = PL_NEAR.loading || sbLoad().then(() => plAddScript('vendor/au-suburb-geo.js', '')).then(() => plGeoUse(window.AU_SUBURBS, window.AU_SUBURB_GEO)).catch(e => { PL_NEAR.loading = null; throw e; });
}
/* straight-line kilometres between two [lat, lng] */
function plKm(a, b) { const r = x => x * Math.PI / 180, h = Math.sin(r(b[0] - a[0]) / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(r(b[1] - a[1]) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); }
const plKmText = k => k < 1 ? 'under 1 km' : 'about ' + Math.round(k).toLocaleString('en-AU') + ' km';
/* the homes still taking students, closest first: { near: up to 5 within 60 km, first: the closest of all, however far } */
function plClosest(ll, rows) {
  const all = rows.filter(r => r.active !== false && r.lat != null && r.lng != null).map(r => ({ r, km: plKm(ll, [Number(r.lat), Number(r.lng)]) })).sort((a, b) => a.km - b.km || String(a.r.name).localeCompare(b.r.name));
  return { near: all.filter(x => x.km <= PL_NEAR.km).slice(0, PL_NEAR.max), first: all[0] || null };
}
/* street and suburb, without saying the suburb twice */
function plAddr(r) { const a = String(r.address || '').trim(), s = String(r.suburb || '').trim(); return a && s && !sbKey(a).includes(sbKey(s)) ? a + ', ' + s : a || s; }
function plNearText(place, list) {
  return ['Aged care homes closest to ' + place + ':'].concat(list.map((x, i) => (i + 1) + '. ' + x.r.name + (plAddr(x.r) ? ', ' + plAddr(x.r) : '') + ' (' + plKmText(x.km) + ')')).concat('', 'Distances are in a straight line, so the trip will be a bit longer. This is a guide only: your placement is not confirmed until our team tells you.').join('\n');
}
async function plNearCopy(place, list) {
  const text = plNearText(place, list);
  try { await navigator.clipboard.writeText(text); toast('Copied. Paste it into your message.', false, false); }
  catch (e) {   /* the browser refused: show it already selected */
    const m = openModal({ title: 'Could not copy', noFocus: true, buttons: [{ label: 'Close', primary: true, close: true }], body: '<p style="margin:0 0 8px" role="alert">Your browser did not allow copying. Press Ctrl+C (Command+C on a Mac) to copy the text below.</p><textarea class="nx-ta" id="copyText" rows="9" readonly aria-label="Text to copy">' + esc(text) + '</textarea>' });
    setTimeout(() => { const t = $('#copyText', m.el); if (t) { t.focus(); t.select(); } }, 40);
  }
}
const plTrip = (place, r) => 'https://www.google.com/maps/dir/?api=1&travelmode=transit&origin=' + encodeURIComponent(place + ', Australia') + '&destination=' + encodeURIComponent([r.name, plAddr(r)].filter(Boolean).join(', '));

/* the search box over the map. onPick({ n, s, p, ll }) or onPick(null) when it is cleared */
function plNearBind(host, onPick) {
  const inp = $('#plmQ', host), box = $('#plmList', host), say = $('#plmSay', host), wrap = inp.parentElement; let rows = [], cur = -1;
  const close = () => { box.hidden = true; cur = -1; inp.setAttribute('aria-expanded', 'false'); inp.removeAttribute('aria-activedescendant'); };
  const mark = i => { cur = i; $$('.sb-opt', box).forEach((o, n) => { o.setAttribute('aria-selected', String(n === i)); if (n === i) o.scrollIntoView({ block: 'nearest' }); }); if (i < 0) inp.removeAttribute('aria-activedescendant'); else inp.setAttribute('aria-activedescendant', 'plmO' + i); };
  const pick = i => { const r = rows[i]; if (!r) return; inp.value = r.n + ' ' + r.s + ' ' + r.p; close(); say.textContent = ''; onPick({ n: r.n, s: r.s, p: r.p, ll: PL_NEAR.geo.get(plGeoKey(r)) }); };
  const open = () => {
    if (!PL_NEAR.geo) return;
    rows = sbSearch(inp.value).filter(r => PL_NEAR.geo.has(plGeoKey(r))).slice(0, 8);
    if (!rows.length) { close(); say.textContent = inp.value.trim().length > 2 ? 'No suburb found. Check the spelling, or try the postcode.' : ''; return; }
    box.innerHTML = rows.map((r, i) => '<div class="sb-opt" role="option" id="plmO' + i + '" aria-selected="false" data-i="' + i + '"><span><b>' + esc(r.n + ' ' + r.s + ' ' + r.p) + '</b></span></div>').join('');
    box.hidden = false; say.textContent = ''; inp.setAttribute('aria-expanded', 'true'); mark(-1);
  };
  const load = () => plGeoLoad().then(() => { if (document.activeElement === inp && inp.value.trim()) open(); }, () => { say.textContent = 'Could not load the suburb list. Check the internet, then try again.'; });
  inp.addEventListener('focus', load);
  inp.addEventListener('input', () => { if (!inp.value.trim()) { close(); say.textContent = ''; onPick(null); return; } if (PL_NEAR.geo) open(); else load(); });
  inp.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (box.hidden) { open(); if (box.hidden) return; } const n = rows.length; mark(e.key === 'ArrowDown' ? (cur + 1) % n : (cur <= 0 ? n : cur) - 1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (!box.hidden) pick(Math.max(cur, 0)); }   /* the first one is the best match */
    else if (e.key === 'Escape' && !box.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
  });
  inp.addEventListener('blur', close);
  box.addEventListener('mousedown', e => e.preventDefault());
  box.addEventListener('click', e => { const o = e.target.closest('.sb-opt'); if (o) pick(Number(o.dataset.i)); });
  wrap.classList.add('sb-wrap');
}
/* the list of closest homes under the search box */
function plNearList(el, rows, on) {
  const p = PL_NEAR.pick; el.hidden = !p; if (!p) { el.innerHTML = ''; return []; }
  const place = p.n + ' ' + p.s + ' ' + p.p, { near, first } = plClosest(p.ll, rows);
  el.innerHTML = '<div class="plm-h"><b>Closest to ' + esc(place) + '</b><span class="nx-btnrow">' + (near.length ? '<button type="button" class="nx-btn sm" data-near="copy">Copy for student</button>' : '') + '<button type="button" class="nx-btn sm" data-near="clear">Clear</button></span></div>' +
    (near.length ? '<ol class="plm-l">' + near.map((x, i) => '<li><div><button type="button" class="nx-linkbtn" data-go="' + i + '">' + esc(x.r.name) + '</button><div class="nx-sub">' + [plAddr(x.r), x.r.phone].filter(Boolean).map(esc).join(' · ') + '</div></div><span class="plm-km">' + plKmText(x.km) + '</span><a href="' + esc(plTrip(place, x.r)) + '" target="_blank" rel="noopener noreferrer" aria-label="' + esc('Public transport to ' + x.r.name + ', opens Google Maps') + '">Public transport</a></li>').join('') + '</ol><div class="nx-sub">In a straight line, so the trip is a bit longer. Only homes ticked as still placing students.</div>'
      : '<div class="nx-sub">No aged care within ' + PL_NEAR.km + ' km.' + (first ? ' The closest is ' + esc(first.r.name) + ', ' + plKmText(first.km) + ' away.' : '') + '</div>');
  $$('[data-near]', el).forEach(b => b.onclick = () => b.dataset.near === 'copy' ? plNearCopy(place, near) : on.clear());
  $$('[data-go]', el).forEach(b => b.onclick = () => on.go(near[Number(b.dataset.go)].r));
  return near;
}

let PL_MAP = null, PL_MAP_RO = null;   /* the map currently on screen, so a redraw can throw the old one away */
/* the page size changed (My view): the map measures its box again */
function plMapResize() { if (PL_MAP) try { PL_MAP.invalidateSize(); } catch (e) { /* the map is no longer on the page */ } }

/* Draw the facilities into host (an element already in the page). rows = nex_facilities rows. onEdit(row) opens the edit form. */
async function plDrawFacilityMap(host, rows, onEdit) {
  if (PL_MAP) { try { PL_MAP.remove(); } catch (e) { /* the old container is already gone */ } PL_MAP = null; }
  if (PL_MAP_RO) { PL_MAP_RO.disconnect(); PL_MAP_RO = null; }
  const pins = rows.filter(r => r.lat != null && r.lng != null), missing = rows.filter(r => r.lat == null || r.lng == null);
  const cur = pins.filter(r => r.active !== false).length;
  const was = PL_NEAR.pick;
  host.innerHTML = '<div class="nx-card-b plm-bar">' +
    '<div class="plm-q"><input class="nx-in" id="plmQ" type="text" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="plmList" aria-describedby="plmSay" aria-label="Find aged care close to a suburb" placeholder="Student\'s suburb or postcode" autocomplete="off" spellcheck="false" value="' + esc(was ? was.n + ' ' + was.s + ' ' + was.p : '') + '"><div class="sb-list" id="plmList" role="listbox" aria-label="Suburbs" hidden></div><div class="nx-sub" id="plmSay" role="status"></div></div>' +
    '<div class="nx-btnrow"><button class="nx-btn sm" id="plmSyd">Sydney</button><button class="nx-btn sm" id="plmAll">All sites</button></div>' +
    '<div class="nx-muted" style="font-size:12px"><span style="color:#2F86FF">●</span> Current &nbsp; <span style="color:#8A94A6">●</span> Not current</div></div>' +
    '<div class="nx-card-b plm-near" id="plmNear" hidden></div>' +
    '<div id="plmEl" style="isolation:isolate;position:relative;z-index:0;height:min(68vh,620px);min-height:340px;margin:0 14px;border-radius:12px;overflow:hidden;background:#e8eef5"></div>' +
    '<div class="nx-card-b nx-muted" style="font-size:12.5px">' + pins.length + ' on the map: ' + cur + ' current, ' + (pins.length - cur) + ' not current. "Current" means Still placing students here is ticked on the facility.' +
    (missing.length ? '<div style="margin-top:6px"><b>No pin yet:</b> ' + missing.map(r => '<a href="#" data-pm="' + esc(r.id) + '">' + esc(r.name) + '</a>').join(', ') + '</div>' : '') + '</div>';
  $$('[data-pm]', host).forEach(a => a.onclick = e => { e.preventDefault(); const r = rows.find(x => x.id === a.dataset.pm); if (r) onEdit(r); });
  const el = $('#plmEl', host), marks = new Map(); let map = null, L = null, home = null;
  const syd = () => map.setView([-33.86, 151.05], 10);
  /* the suburb and the homes closest to it, on the map and in the list */
  const showNear = () => {
    const near = plNearList($('#plmNear', host), rows, { clear: () => { PL_NEAR.pick = null; $('#plmQ', host).value = ''; showNear(); $('#plmQ', host).focus(); }, go: r => { const m = marks.get(r.id); if (!m) return; map.setView(m.getLatLng(), Math.max(map.getZoom(), 13)); m.openPopup(); el.scrollIntoView({ block: 'nearest' }); } });
    if (!map) return; if (home) { home.remove(); home = null; } const p = PL_NEAR.pick; if (!p) return syd();
    map.closePopup(); home = L.circleMarker(p.ll, { radius: 9, color: '#fff', weight: 3, fillColor: '#D92D20', fillOpacity: 1 }).addTo(map); home.bindTooltip(p.n, { permanent: true, direction: 'top', offset: [0, -8] });
    if (near.length) map.fitBounds(L.latLngBounds([p.ll].concat(near.map(x => [Number(x.r.lat), Number(x.r.lng)]))), { padding: [40, 40], maxZoom: 14 }); else map.setView(p.ll, 11);
  };
  plNearBind(host, p => { const had = !!PL_NEAR.pick; PL_NEAR.pick = p; if (p || had) showNear(); });
  showNear();
  try { await plLoadLeaflet(); } catch (e) { el.innerHTML = '<div class="nx-err" style="padding:16px">' + esc(e.message) + '</div>'; return; }
  if (!el.isConnected) return;   /* they switched tab while the library was loading */
  L = window.L;
  map = PL_MAP = L.map(el, { zoomControl: true, attributionControl: false, scrollWheelZoom: false }).setView([-33.86, 151.05], 10);
  L.control.attribution({ prefix: false }).addAttribution('© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors').addTo(map);
  /* referrerPolicy: this page sends no referrer, but OpenStreetMap's tile servers ask for one; "origin" sends only the site address. */
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'origin' }).addTo(map);
  map.on('click', () => map.scrollWheelZoom.enable()); map.on('mouseout', () => map.scrollWheelZoom.disable());   /* the page still scrolls until the map is clicked */
  const pts = [];
  pins.forEach(r => {
    const ll = [Number(r.lat), Number(r.lng)]; pts.push(ll);
    const mk = L.circleMarker(ll, r.active !== false ? { radius: 8, color: '#fff', weight: 2, fillColor: '#2F86FF', fillOpacity: 0.95 } : { radius: 7, color: '#fff', weight: 2, fillColor: '#8A94A6', fillOpacity: 0.9 }).addTo(map);
    marks.set(r.id, mk); mk.bindTooltip(r.name, { direction: 'top', offset: [0, -6] });
    const box = document.createElement('div'); box.style.cssText = 'color:#111;font:13px/1.45 system-ui,sans-serif;min-width:170px';
    const prov = plProvider(r.notes), addr = plAddr(r);
    box.innerHTML = '<b>' + esc(r.name) + '</b>' + (prov ? '<div>' + esc(prov) + '</div>' : '') + (addr ? '<div>' + esc(addr) + '</div>' : '') +
      (r.phone ? '<div><a href="tel:' + esc(String(r.phone).replace(/[^\d+]/g, '')) + '">' + esc(r.phone) + '</a></div>' : '') +
      '<div style="color:#667;font-size:12px">' + (r.active !== false ? 'Current' : 'Not current') + '</div>' + '<div style="margin-top:6px"><button type="button" class="nx-btn sm">Edit</button></div>';
    $('button', box).onclick = () => { map.closePopup(); onEdit(r); };
    mk.bindPopup(box);
  });
  $('#plmSyd', host).onclick = syd;
  $('#plmAll', host).onclick = () => { if (pts.length) map.fitBounds(L.latLngBounds(pts), { padding: [30, 30] }); };
  if (PL_NEAR.pick) showNear();
  /* the box can still be opening when the map is drawn (28 Dec 2026: one corner of map, the rest blank). So it measures itself again every time the box changes size, and the first real size sets the view again. */
  let real = el.clientWidth > 100 && el.clientHeight > 100;
  const fit = () => { if (PL_MAP !== map || !el.clientWidth) return; map.invalidateSize({ animate: false }); if (!real && el.clientWidth > 100 && el.clientHeight > 100) { real = true; if (PL_NEAR.pick) showNear(); else syd(); } };
  if (typeof ResizeObserver === 'function') { PL_MAP_RO = new ResizeObserver(fit); PL_MAP_RO.observe(el); }
  setTimeout(fit, 0);
}
