// Pressing a tab must not move the tabs or the list below. Measured in a browser on 22 Dec 2026; these checks keep the causes from coming back.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const css = fs.readFileSync('nex.html', 'utf8'), pay = fs.readFileSync('pipeline/pl-payments.js', 'utf8'), motion = fs.readFileSync('pipeline/pl-motion.js', 'utf8');
for (const l of css.split('\n')) if (/data-look="quiet"/.test(l)) for (const r of l.matchAll(/(nx-tab\[aria-selected="true"\]|nx-seg button\[aria-pressed="true"\]|#nav a\[aria-current="page"\])\{([^}]*)\}/g)) assert.ok(!/font-weight/.test(r[2]), 'a picked tab gets bolder, so wider: ' + r[0]);
assert.match(css, /\.nx-tab,\.nx-tab\[aria-selected="true"\],\.nx-seg button,\.nx-seg button\[aria-pressed="true"\][^{]*\{font-weight:500\}/);
assert.match(pay, /id="pySubRow">' \+ pySubHtml\(\) \+ '<input class="nx-in sm" id="pyQ"/, 'the second row is there on every tab');
assert.match(pay, /return fpBox\('pyFpop'/, 'the filters sit in a box over the page, so opening them or changing tab does not move the list');
assert.match(css, /\.nx-fpop\{position:fixed/);
const src = motion.slice(motion.indexOf('function holdPlace'), motion.indexOf('let swapWatch')), run = (y, top) => { const card = { style: {}, parentElement: null, getBoundingClientRect: () => ({ top }) }; new Function('window', 'bodyZoom', 'card', src + 'holdPlace(card);')({ scrollY: y, innerHeight: 800 }, () => 1, card); return card.style.minHeight; };
assert.equal(run(0, 200), ''); assert.equal(run(300, -100), '900px'); assert.equal(run(50, 900), '0px');
console.log('ok  tabs and the list below stay where they are');
