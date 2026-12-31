/* Runs inside the page. Opens a route, then presses what is on it: every tab, filter choice, search box and button. It works on an empty copy, so a button that saves does no harm. */
async (arg) => {
  const wait = ms => new Promise(r => setTimeout(r, ms)), $$ = (q, e) => [...(e || document).querySelectorAll(q)];
  const seen = el => el.offsetParent !== null || getComputedStyle(el).position === 'fixed';
  const settle = async () => { let last = -1; for (let i = 0; i < 40; i++) { await wait(60); if (window.__qc.open === 0 && window.__qc.n === last) return; last = window.__qc.n; } };
  const tidy = async () => { for (let i = 0; i < 4; i++) { const m = $$('.modal-bg').pop(); if (!m) break; const x = m.querySelector('[data-x]') || $$('.modal-f .nx-btn', m)[0]; if (x) x.click(); else m.remove(); await wait(40); } $$('.modal-bg').forEach(m => m.remove()); $$('.nx-errbg').forEach(m => m.remove()); };
  const open = async () => { await tidy(); window.__qc.at = arg.route; location.hash = '#' + arg.route; try { await render(); } catch (e) {} await settle(); };
  const name = el => (el.id ? '#' + el.id + ' ' : '') + (el.innerText || el.getAttribute('aria-label') || el.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const area = () => [document.querySelector('#view'), ...$$('.nx-fpop'), ...$$('.modal-bg')].filter(Boolean);
  const press = 'button:not(:disabled):not([aria-disabled="true"]), summary, [role=tab], input[type=checkbox]:not(:disabled), tr.nx-tr', skip = /sign out|delete for good|print|download|export|template|copy/i;
  await open(); const done = new Set(); let pressed = 0;
  const key = el => el.tagName + '|' + (el.id || '') + '|' + Object.keys(el.dataset).join() + '|' + (/^(v|sub|f|k|a|tab)$/.test(Object.keys(el.dataset)[0] || '') ? Object.values(el.dataset)[0] : '') + '|' + name(el).replace(/\d+/g, '0');
  /* one press at a time from a freshly opened page, then what that press uncovered, one step deeper */
  const step = async (trail, depth) => {
    const found = area().flatMap(a => $$(press, a)).filter(e => seen(e) && !skip.test(name(e)));
    for (const k of [...new Set(found.map(key))]) {
      if (done.has(k) || pressed >= arg.max) continue; done.add(k);
      let el = area().flatMap(a => $$(press, a)).find(e => seen(e) && key(e) === k);
      if (!el) { await open(); for (const t of trail) { const b = area().flatMap(a => $$(press, a)).find(e => key(e) === t); if (b) { b.click(); await settle(); } } el = area().flatMap(a => $$(press, a)).find(e => seen(e) && key(e) === k); }
      if (!el) continue;
      const here = location.hash; window.__qc.at = arg.route + ' > ' + trail.concat(k).map(x => x.split('|').pop() || x.split('|')[1] || x.split('|')[2]).join(' > ');
      pressed++; try { el.click(); } catch (e) {} await settle(); await fields();
      if (location.hash.split('?')[0] !== here.split('?')[0]) { await open(); for (const t of trail) { const b = area().flatMap(a => $$(press, a)).find(e => key(e) === t); if (b) { b.click(); await settle(); } } }
      else if (depth > 0) await step(trail.concat(k), depth - 1);
    }
  };
  /* every choice of every list, and a word in every search box */
  const fdone = new Set();
  const fields = async () => {
    const at = window.__qc.at;
    for (const s of area().flatMap(a => $$('select:not(:disabled)', a)).filter(seen)) {
      const k = (s.id || Object.keys(s.dataset).join() || s.className) + '|' + [...s.options].map(o => o.value).join().slice(0, 200) + '|' + (document.querySelector('.nx-seg [aria-pressed=true]') || {}).innerText; if (fdone.has(k)) continue; fdone.add(k);
      const was = s.value;
      for (const v of [...s.options].map(o => o.value).slice(0, 14).concat(was)) { if (!s.isConnected) break; s.value = v; window.__qc.at = at + ' > ' + (s.id || k.split('|')[0]) + '=' + v; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); await settle(); }
    }
    for (const i of area().flatMap(a => $$('input.nx-in:not(:disabled):not([readonly])', a)).filter(e => seen(e) && /text|search|^$/.test(e.type))) {
      const k = (i.id || i.placeholder) + '|' + (document.querySelector('.nx-seg [aria-pressed=true]') || {}).innerText; if (fdone.has(k)) continue; fdone.add(k);
      for (const v of ['Test1 Person', '0400000001', 'person1@example.com', '']) { if (!i.isConnected) break; i.value = v; window.__qc.at = at + ' > ' + (i.id || i.placeholder) + '="' + v + '"'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); await wait(320); await settle(); }
    }
  };
  await fields(); await step([], arg.depth); await tidy();
  return pressed;
}
