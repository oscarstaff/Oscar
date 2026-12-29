/* A live update (someone else saved something) redraws the page without the loading cursor or the line at the top; opening a page or pressing Refresh still shows them. */
import { readFileSync } from 'node:fs'; import assert from 'node:assert/strict';
const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8'), html = read('nex.html'), live = read('pipeline/pl-live.js'), router = read('pipeline/pl-router.js');
/* only the quiet kind is left out, in both places */
assert.match(html, /body\.nx-busy:not\(\.nx-quiet\)\{cursor:progress\}/); assert.match(html, /body\.nx-busy:not\(\.nx-quiet\)::before\{opacity:1/);
assert.doesNotMatch(html, /body\.nx-busy\{cursor/);
/* the flag is up only while lvTry starts its own redraw, and always comes down again */
const src = live.slice(live.indexOf('function lvTry()'), live.indexOf('function lvPing('));
for (const boom of [false, true]) {
  const LV = { dirty: true, due: null, quiet: 0 }; let seen = null;
  new Function('LV', 'locked', 'HRS', 'document', 'lvBusy', 'location', 'render', 'console', 'setTimeout', src + ';lvTry();')(LV, false, { locked: false }, { hidden: false }, () => false, { hash: '#/' }, () => { seen = LV.bg; if (boom) throw new Error('x'); }, { warn() {} }, () => 0);
  assert.equal(seen, true); assert.equal(LV.bg, false);
}
assert.match(router, /classList\.toggle\('nx-quiet', same && LV\.bg\)/); assert.match(router, /classList\.remove\('nx-busy', 'nx-quiet'\)/);
/* a live redraw still counts as busy, so two never overlap */
assert.match(live, /classList\.contains\('nx-busy'\)/);
console.log('test-livequiet: ok');
