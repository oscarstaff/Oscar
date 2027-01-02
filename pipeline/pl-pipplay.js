'use strict';
/* pl-pipplay.js · Yatra · the pets that come out to play when nobody has touched Yatra for 10 minutes (Pip, Yognose, Nekky, Ibby, Vipex, Beaky, Gappy, Snowflake, and Nexi for one person).
   One of the Yatra files loaded by nex.html (list and order: PL_FILES in the loader). All of them share one global scope.
   It is an extra: if this file does not load, Yatra opens as normal and everyone simply has Pip as the helper (petHas in pl-pip.js).
   The drawings and moves come from Sanny's preview (23 Dec 2026). Each frame is a 72 x 58 grid of colour letters, painted as SVG rects;
   a pose is a strip of frames stepped through with a transform. Pip's round button picture stays pipSVG() in pl-pip.js: its bottom rows are
   his front paws on the rim, not his head, so the full-body Pip below has a head of his own (PP_HEAD) inside a big mane. */
/* Full-body Pip, a black and tan Tibetan mastiff. In PIP_MAP (his button) the bottom rows are his front PAWS holding the rim, not his head.
   So the face here is rows 0-14 of that map with a chin of its own, set inside a big mane. Same colours as the button, outlined by rule. */
const PP_W = 72, PP_H = 58, PP_COL = Object.assign({ D: '#8a5a2c', W: '#ffffff', S: '#1b1613', H: '#3a2f29', w: '#e9e2d8' }, PIP_COL);
const PP_HEAD = ['............', '............', '.....BBBBBBB', '...SBBBBBBBB', '.SMSBBBBBBBB', 'SMMSBBBBBBBB', 'SMMSBBBBBBBB', 'SMMSBBTTBBBB', 'SMMSBBTTBBBB', 'SMMSBBEEBBBB', 'SMMSBBEEBBBB', 'SMMSBTBBLLNN', 'SMMSTTBLLLNN', '.SMSTTLLLLLN', '..SSTTLLLLLL', '...BTTLLLLPP', '...BTTTLLTPP', '....TTTTTTTT', '.....TTTTTTT', '......T.TT.T'];
function ppDog(o) {
  const g = Array.from({ length: PP_H }, () => Array(PP_W).fill('.')), G = 56, toes = [];
  const put = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < PP_W && y < PP_H) g[y][x] = c; };
  const box = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, c); };
  /* a furry blob: an oval whose edge is cut into n locks */
  const fur = (cx, cy, rx, ry, c, n, amp) => { for (let y = Math.floor(cy - ry * 1.3); y <= cy + ry * 1.3; y++) for (let x = Math.floor(cx - rx * 1.3); x <= cx + rx * 1.3; x++) { const dx = (x - cx) / rx, dy = (y - cy) / ry, t = ((Math.atan2(dy, dx) / (2 * Math.PI) + 1) * (n || 14)) % 1; if (Math.hypot(dx, dy) <= 1 - (amp == null ? .12 : amp) + (amp == null ? .2 : amp * 1.7) * t) put(x, y, c); } };
  /* short strands of lighter hair */
  const locks = (list, c, dx, dy) => list.forEach(p => { for (let i = 0; i < (p[2] || 3); i++) if ('BSHM'.includes((g[Math.round(p[1] + dy + i)] || [])[Math.round(p[0] + dx - (i >> 1))])) put(p[0] + dx - (i >> 1), p[1] + dy + i, c); });
  const paw = (x, foot, far) => { box(x - 1, foot - 3, 8, 1, far ? 'D' : 'T'); box(x - 1, foot - 2, 9, 3, far ? 'D' : 'L'); if (!far) toes.push([x + 3, foot], [x + 5, foot], [x + 3, foot - 1], [x + 5, foot - 1]); };
  const leg = (l, top, far) => { const foot = G - l[2], n = foot - top; for (let j = 0; j <= n; j++) { const k = j / n, w = k < .4 ? 8 : 6; box(l[0] + l[1] * k - (w === 8 ? 1 : 0), top + j, w, 1, k < .42 ? (far ? 'S' : 'B') : (far ? 'D' : 'T')); } paw(Math.round(l[0] + l[1]), foot, far); };
  const tail = (x, y, w) => { fur(x, y, 9, 9, 'B', 13, .16); fur(x + 2 + w, y + 1, 5.5, 5.5, 'M', 9, .2); fur(x + 3 + w, y + 2, 2.4, 2.4, 'S', 6, .1); locks([[x - 6, y - 3, 4], [x - 3, y - 7, 3], [x + 4, y - 7, 3], [x - 5, y + 3, 4]], 'H', 0, 0); };
  const b = o.b || 0, W = o.w || 0; let hx = 41, hy = 11, chest = 1;
  if (o.far) o.far.forEach(l => leg(l, 38 + b, true));
  if (o.pose === 'sit') {
    hx = 28; hy = 9; fur(10 + W, 50, 9, 6, 'B', 11, .16); fur(9 + W, 50, 4, 3, 'M', 8, .2);
    leg([42, 0, 0], 38, true); fur(25, 44, 15, 13, 'B', 18); fur(36, 36, 13, 15, 'B', 16); locks([[16, 40, 5], [21, 36, 4], [24, 43, 5], [18, 47, 4], [28, 48, 4]], 'H', 0, 0); leg([35, 0, 0], 39); box(20, 52, 9, 2, 'T'); paw(23, G);
  } else if (o.pose === 'bow') {
    hx = 40; hy = 25; tail(12, 16, W); leg([18, 0, 0], 36, true); fur(21, 33, 15, 12, 'B', 18); fur(36, 43, 17, 10, 'B', 18); locks([[14, 28, 5], [20, 25, 4], [22, 33, 5], [28, 36, 5], [16, 37, 4]], 'H', 0, 0); leg([11, 0, 0], 38); fur(47, 47, 13, 9, 'B', 14); box(48, 52, 12, 5, 'T'); paw(59, G); chest = 0;
  } else if (o.pose === 'lie') {
    hx = 38; hy = 24 + (o.low || 0); fur(8, 49, 9, 6, 'B', 11, .16); fur(8 + W, 49, 4, 3, 'M', 8, .2); fur(27, 45 - b, 21, 11 + b, 'B', 22); locks([[14, 42, 4], [20, 37, 4], [24, 43, 5], [30, 38, 4], [18, 48, 4], [32, 46, 4]], 'H', 0, 0); box(17, 52, 7, 3, 'T'); paw(20, G); fur(46, 48, 13, 8, 'B', 14); box(46, 52, 14, 5, 'T'); paw(57, G); chest = 0;
  } else {
    tail(o.tx || 11, (o.ty || 17) + b, W); fur(26, 32 + b, 19, 11.5, 'B', 22); fur(41, 33 + b, 12, 13, 'B', 16);
    locks([[14, 27, 4], [19, 24, 4], [25, 23, 4], [18, 33, 5], [25, 30, 5], [31, 34, 5], [22, 38, 4], [29, 40, 3], [12, 34, 4]], 'H', 0, b);
  }
  if (o.near) o.near.forEach(l => leg(l, 39 + b));
  hy += o.pose ? (o.dip || 0) : b;
  /* tan chest with a white patch, under the mane */
  if (chest) { fur(hx + 12, hy + 24, 8, 5, 'T', 9, .25); box(hx + 9, hy + 24, 6, 1, 'w'); box(hx + 10, hy + 25, 4, 2, 'w'); box(hx + 11, hy + 27, 2, 1, 'w'); }
  /* the mane */
  fur(hx + 11.5, hy + 9, 17, 14.5, 'B', 23, .13);
  locks([[-4, 3, 5], [-2, 9, 5], [-3, 14, 4], [2, -3, 4], [7, -4, 3], [12, -5, 3], [17, -4, 4], [21, -2, 4], [27, 4, 5], [27, 10, 5], [25, 15, 4], [1, 18, 3], [22, 18, 3]], 'M', hx, hy);
  locks([[-1, 1, 4], [4, -1, 3], [14, -2, 3], [24, 2, 4], [0, 14, 4], [25, 7, 4]], 'H', hx, hy);
  const add = []; for (let y = 0; y < PP_H; y++) for (let x = 0; x < PP_W; x++) if (g[y][x] === '.' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(d => { const c = (g[y + d[1]] || [])[x + d[0]]; return c && c !== '.'; })) add.push([x, y]);
  add.forEach(p => { g[p[1]][p[0]] = 'K'; }); toes.forEach(p => put(p[0], p[1], 'K'));
  PP_HEAD.forEach((r, y) => { for (let x = 0; x < 24; x++) { let c = r[x < 12 ? x : 23 - x]; if (c === '.') continue; if (c === 'E') c = o.shut ? (y === 10 ? 'K' : 'B') : o.fright ? (y === 10 && (x === 7 || x === 16) ? 'E' : 'W') : 'E'; if (c === 'P' && !o.tongue) c = 'T'; put(hx + x, hy + y, c); } });
  if (!o.tongue) [[11, 14], [12, 14], [11, 15], [12, 15], [10, 16], [13, 16], [9, 15], [14, 15]].forEach(p => put(hx + p[0], hy + p[1], p[1] === 14 || p[0] === 11 || p[0] === 12 ? (p[1] === 14 ? 'K' : 'T') : 'K'));
  if (!o.shut && !o.fright) { put(hx + 7, hy + 9, 'W'); put(hx + 17, hy + 9, 'W'); }
  if (o.fright) {   /* caught: brows up, eyes wide with small pupils, mouth open */
    for (let x = 5; x <= 8; x++) { put(hx + x, hy + 6, 'T'); put(hx + 23 - x, hy + 6, 'T'); for (let y = 8; y <= 10; y++) { put(hx + x, hy + y, 'W'); put(hx + 23 - x, hy + y, 'W'); } }
    [[7, 9], [7, 10], [16, 9], [16, 10]].forEach(p => put(hx + p[0], hy + p[1], 'E'));
    for (let x = 10; x <= 13; x++) { put(hx + x, hy + 14, 'K'); put(hx + x, hy + 15, 'K'); } put(hx + 11, hy + 16, 'P'); put(hx + 12, hy + 16, 'P');
  }
  return g;
}
const ppFlip = g => g.map(r => r.slice().reverse());
const ppN = (a, b) => [[12, a[0], a[1]], [35, b[0], b[1]]], ppF = (a, b) => [[20, a[0], a[1]], [43, b[0], b[1]]], ppO = [0, 0];
const ppRun = () => [
  { near: ppN([-6, 4], [9, 5]), far: ppF([-7, 6], [9, 8]), tongue: 1, ty: 19 }, { near: ppN([-1, 0], [2, 0]), far: ppF([1, 3], [1, 2]), b: 2, tongue: 1, ty: 18, w: 1 },
  { near: ppN([9, 4], [-6, 4]), far: ppF([8, 6], [-5, 6]), b: -1, tongue: 1, ty: 17 }, { near: ppN([2, 0], ppO), far: ppF([1, 2], [2, 3]), b: 1, tongue: 1, ty: 18, w: -1 }].map(ppDog);
const PP_POSE = {
  walk: () => [{ near: ppN([-4, 0], [4, 0]), far: ppF([4, 0], [-4, 0]) }, { near: ppN(ppO, [0, 4]), far: ppF([0, 4], ppO), b: -1, w: 1 }, { near: ppN([4, 0], [-4, 0]), far: ppF([-4, 0], [4, 0]) }, { near: ppN([0, 4], ppO), far: ppF(ppO, [0, 4]), b: -1, w: 1 }].map(ppDog),
  run: ppRun,
  stand: () => [{ near: ppN(ppO, ppO), far: ppF(ppO, ppO) }, { near: ppN(ppO, ppO), far: ppF(ppO, ppO), w: 1, tongue: 1 }].map(ppDog),
  sit: () => [{ pose: 'sit', tongue: 1 }, { pose: 'sit', w: 2, tongue: 1 }].map(ppDog),
  bow: () => [{ pose: 'bow', tongue: 1 }, { pose: 'bow', w: 2, dip: 1, tongue: 1 }].map(ppDog),
  chase: () => { const r = ppRun(); return [r[0], r[2], ppFlip(r[0]), ppFlip(r[2])]; },
  lie: () => [{ pose: 'lie' }].map(ppDog),
  sleep: () => [{ pose: 'lie', low: 4, shut: 1 }, { pose: 'lie', low: 4, b: 1, shut: 1 }].map(ppDog),
  fright: () => [{ near: ppN(ppO, ppO), far: ppF(ppO, ppO), fright: 1, tongue: 1, b: -1, ty: 15 }, { near: ppN(ppO, ppO), far: ppF(ppO, ppO), fright: 1, tongue: 1, ty: 16, w: 1 }].map(ppDog)   /* caught: eyes wide, tail up */
};
const PP_BALL = ['..KKK..', '.KRRRK.', 'KRWRRRK', 'KRRRRRK', 'KRRRRrK', '.KRrrK.', '..KKK..'];

/* Yognose, a western hognose snake. Painted from a spine (tail to head) in cream and orange with saddle blotches and an upturned nose. */
const YG_COL = { o: '#4a2412', C: '#f4dcb0', B: '#c96f2b', b: '#a3521d', L: '#fdf1d8', Y: '#f0bf6a', S: '#fbe3a6', e: '#7c1c18', E: '#3b0a0a', W: '#ffffff', P: '#e0425a', d: '#b98a55', D: '#8f6539', m: '#e59aa0' };
const YG_HEAD = ['.....ooooo.....o.', '...ooBBBBBoo..oSo', '..oBBYYYYBBBooSSo', '.oBYYYYYeeYYYSSSo', '.oBBYYYeEWeYYYSo.', '.oYBBYYeEEeYYYYo.', '.oYYBBYYeeYYYYo..', '..oYYYYYYYoooo...', '..ooLLLLLLLLo....', '....oooooooo.....'];
function ygDraw(o) {
  const H = 58, W = 72, g = Array.from({ length: H }, () => Array(W).fill('.'));
  const put = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H && !(o.ground && y > o.ground)) g[y][x] = c; };
  /* even samples along the spine */
  const raw = o.pts, S = []; let s = 0;
  for (let i = 1; i < raw.length; i++) { const a = raw[i - 1], c = raw[i], d = Math.hypot(c[0] - a[0], c[1] - a[1]), n = Math.max(1, Math.ceil(d / .7)); for (let j = 0; j < n; j++) { const k = j / n; S.push({ x: a[0] + (c[0] - a[0]) * k, y: a[1] + (c[1] - a[1]) * k, r: a[2] + (c[2] - a[2]) * k, tx: (c[0] - a[0]) / (d || 1), ty: (c[1] - a[1]) / (d || 1), s: s + d * k }); } s += d; }
  const fill = p => { for (let y = Math.floor(p.y - p.r); y <= p.y + p.r + 1; y++) for (let x = Math.floor(p.x - p.r); x <= p.x + p.r + 1; x++) { const dx = x - p.x, dy = y - p.y; if (dx * dx + dy * dy > p.r * p.r + .4) continue; let v = (-dx * p.ty + dy * p.tx) / p.r; if (p.tx < 0 && !o.top) v = -v; const q = p.s + dx * p.tx + dy * p.ty, a = ((q % 10) + 10) % 10, h = (((q + 5) % 10) + 10) % 10; let c = 'C';
    if (o.paint) c = o.paint(q, v, p); else if (o.belly) c = a < 1 ? 'm' : 'L'; else if (a < 6 && v < .25 && v > -.95) c = (a < 1 || a >= 5 || v > .02) ? 'b' : 'B'; else if (h < 2.6 && v > .3 && v < .72) c = 'B'; else if (v > .72 && p.r > 2) c = 'L'; put(x, y, c); } };
  if (o.back) o.back(put);
  S.forEach((p, i) => { const r = p.r + 1.1; for (let y = Math.floor(p.y - r); y <= p.y + r + 1; y++) for (let x = Math.floor(p.x - r); x <= p.x + r + 1; x++) { const dx = x - p.x, dy = y - p.y; if (dx * dx + dy * dy <= r * r) put(x, y, 'o'); } for (let j = Math.max(0, i - 9); j <= i; j++) fill(S[j]); });
  if (o.head) { const [hx, hy] = o.head; const rows = o.dead ? YG_HEAD.slice().reverse() : o.face || YG_HEAD;
    if (o.tongue) { const ty = hy + (o.dead ? 2 : 7), l = o.tongue, mx = hx + (o.mouth || 15); for (let i = 0; i < l; i++) put(mx + i, ty + (o.dead ? Math.floor(i / 2) : 0), 'P'); if (l > 2) { put(mx + l, ty - 1 + (o.dead ? 2 : 0), 'P'); put(mx + l, ty + 1 + (o.dead ? 2 : 0), 'P'); } }
    rows.forEach((r, y) => [...r].forEach((c, x) => { if (c === '.') return; if (o.shut && 'eEW'.includes(c)) c = y === 5 ? 'o' : 'Y'; if (o.dead && 'eEW'.includes(c)) c = (x + y) % 2 ? 'o' : 'Y'; if (o.fright && c === 'e') c = 'W'; put(hx + x, hy + y, c); })); }
  if (o.sand) { const [sx, sy, sr] = o.sand; o.ground = 0; for (let x = -sr; x <= sr; x++) { const h = Math.round(Math.sqrt(1 - (x / (sr + 1)) ** 2) * 6 + ((x * 7 + (o.f || 0) * 5) % 3 + 3) % 3 * .6); for (let y = 0; y < h; y++) put(sx + x, sy - y, y === h - 1 ? 'o' : (x * 3 + y * 5) % 7 < 2 ? 'D' : 'd'); put(sx + x, sy + 1, 'o'); }
    if (o.spray) [[-9, -13], [-4, -17], [5, -16], [10, -12], [13, -9], [-13, -8]].forEach((p, i) => { if ((i + o.f) % 2) { put(sx + p[0], sy + p[1] + o.f, 'd'); put(sx + p[0] + 1, sy + p[1] + o.f, 'D'); } }); }
  return g;
}
const ygTaper = k => k < .5 ? 1.2 + k * 8.4 : k > .88 ? 5.4 - (k - .88) * 14 : 5.4;
const ygCrawl = (ph, amp, lift, x0) => { const p = []; for (let i = 0; i <= 40; i++) { const k = i / 40, a = amp * Math.min(1, (1 - k) * 4) * Math.min(1, .35 + k * 2); p.push([(x0 || 3) + k * 47, 44.5 + Math.sin(k * Math.PI * 3.4 - ph) * a - (k > .8 ? (k - .8) * 5 * lift : 0), ygTaper(k)]); } return p; };
const ygSlither = (n, amp, t) => Array.from({ length: n }, (_, f) => { const p = ygCrawl(f / n * Math.PI * 2, amp, 5), e = p[p.length - 1]; return ygDraw({ pts: p, top: 1, head: [e[0] - 2, e[1] - 6], tongue: f % 3 === t ? 4 : 0 }); });
const ygCoil = (hood, hx, hy, more) => { const p = []; for (let i = 0; i <= 90; i++) { const k = i / 90, a = k * Math.PI * 5 + 2.6, rx = 25 - k * 13, ry = 7.5 - k * 3; p.push([33 + Math.cos(a) * rx, 49 - k * 11 + Math.sin(a) * ry, Math.min(5.2, 1.4 + k * 14)]); }
  const l = p[p.length - 1], nx = hx + 5, ny = hy + 6; for (let i = 1; i <= 14; i++) { const k = i / 14, u = 1 - k; p.push([u * u * l[0] + 2 * u * k * (l[0] - 6) + k * k * nx, u * u * l[1] + 2 * u * k * (l[1] - 12) + k * k * ny, 4.6 + (hood ? Math.sin(k * Math.PI) * 4.5 : -k)]); } return ygDraw(Object.assign({ pts: p, head: [hx, hy] }, more || {})); };
const ygDead = f => { const p = []; for (let i = 0; i <= 40; i++) { const k = i / 40; p.push([5 + k * 45, 48 + Math.sin(k * Math.PI * 2.2 + .6) * 4, ygTaper(k)]); } return ygDraw({ pts: p, belly: 1, head: [47, 40], dead: 1, tongue: f ? 5 : 4 }); };
const YG_POSE = {
  walk: () => ygSlither(6, 5, 1),
  run: () => ygSlither(6, 7, 9),
  stand: () => [0, 0, 1].map((t, f) => { const p = ygCrawl(1, 5, 14), e = p[p.length - 1]; return ygDraw({ pts: p, top: 1, head: [e[0] - 2, e[1] - 6], tongue: t ? 5 : 0 }); }),
  coil: () => [ygCoil(0, 34, 17), ygCoil(0, 34, 17, { tongue: 5 }), ygCoil(0, 34, 16)],
  hiss: () => [ygCoil(1, 34, 13, { tongue: 5 }), ygCoil(1, 36, 14)],
  strike: () => [ygCoil(1, 31, 14), ygCoil(1, 47, 20, { tongue: 6 }), ygCoil(1, 40, 17)],
  roll: () => { const p = ygCrawl(1, 4, 0), e = p[p.length - 1]; return [ygDraw({ pts: p, top: 1, head: [e[0] - 2, e[1] - 6], tongue: 4 }), ygDraw({ pts: p.map(q => [q[0], q[1] - 5, q[2]]), belly: 1, head: [e[0] - 2, e[1] - 11], shut: 1 }), ygDead(0)]; },
  dead: () => [ygDead(0), ygDead(1)],
  dig: () => [0, 1].map(f => { const p = []; for (let i = 0; i <= 30; i++) { const k = i / 30; p.push([12 + k * 32, 46 - Math.sin(k * Math.PI) * 14 + (1 - k) * (f ? -6 : 0) + (k > .9 ? 4 : 0), ygTaper(k)]); } return ygDraw({ pts: p, ground: 53, sand: [45, 53, 15], spray: 1, f }); }),
  sand: () => [0, 1].map(f => ygDraw({ pts: [[45, 60, 1], [45, 61, 1]], sand: [45, 53, 13 - f], spray: 1, f })),
  pop: () => [0, 1, 2].map(f => ygDraw({ pts: Array.from({ length: 20 }, (_, i) => [42 + Math.sin(i / 19 * 3) * 3, 57 - i * 1.4, 4.8 - i * .03]), head: [38, 21 - (f === 2 ? 1 : 0)], tongue: f === 1 ? 5 : 0, ground: 53, sand: [44, 53, 14], f: 0 })),
  sleep: () => [ygCoil(0, 31, 27, { shut: 1 }), ygCoil(0, 31, 28, { shut: 1 })],
  fright: () => [ygCoil(1, 34, 12, { fright: 1, tongue: 5 }), ygCoil(1, 35, 13, { fright: 1 })]
};

/* Vipex, a green pit viper (28 Dec 2026, redrawn the same day to look more like the real thing, from photos Sanny sent). Painted by ygDraw with a skin and head of his
   own: a heavy wedge of a head with a low brow, amber eyes with upright pupils, the heat pit in front of the eye and a black streak behind it; bright green
   scales with a black zigzag down the back, a row of pale scales along the side, a yellow belly and a dark tail, which he shakes when he is cross. He has no rattle (only rattlesnakes do): the shaking sounds like dry leaves. */
const VP_COL = { o: '#0f1f12', G: '#45bd2b', H: '#7ddc3a', g: '#2c8a25', K: '#17231a', L: '#dfe05a', l: '#b9cf3c', y: '#f3fbc4', B: '#2fa02a', Y: '#5fd035', k: '#0f1f12', e: '#ffa91f', E: '#0b0b0b', W: '#ffffff', P: '#d13a56', T: '#5a3626', t: '#35201a', N: '#3c7a35', n: '#5d9f4b' };
const VP_HEAD = ['.....oooooooo.......', '...ooBYBYBYBBoo.....', '..oBYBYBYBYKKBYoo...', '.oBYBYBYBYKKKKBYYoo.', 'oBYBYBYBKKeeeKKKYYYo', 'oYBYBKKKKKeEeYYKKYYo', 'oBYKKKKKKKeEeYYKYYYo', 'oYKKKKKYYYYYYYYYYYYo', 'oBKKKYYYHHHLLLLLLLo.', 'oYYYHHLLLLLLLLLLLo..', '.oHHLLLLLLLLLLooo...', '..ooLLLLLLLooo......', '....ooooooo.........'];
const vpMod = (a, b) => ((a % b) + b) % b;
const vpPaint = (q, v, p) => {
  if (q < 11) return vpMod(q, 4) < 1.3 ? 'g' : 'K';
  if (v > .74 && p.r > 2) return 'L'; if (v > .5) return vpMod(q, 3) < 1.2 ? 'y' : 'l';
  const m = vpMod(q, 13); if (m < 9.5 && Math.abs(v + .22 - .34 * Math.sin(m / 9.5 * Math.PI * 2)) < .27) return 'K';
  return (Math.floor(q / 1.6) + Math.floor((v + 1) * 3.2)) % 2 ? 'G' : 'H';
};
const vpDraw = o => ygDraw(Object.assign({ paint: vpPaint, face: VP_HEAD, mouth: 18 }, o, { head: [o.head[0] - 3, o.head[1] - 1] }));   /* a bigger head than Yognose's, set back over the neck */
const vpTaper = k => k < .45 ? 1.1 + k * 9 : k > .82 ? 5.1 - (k - .82) * 12 : 5.1;
const vpCrawl = (ph, amp, lift) => ygCrawl(ph, amp, lift).map((p, i) => [p[0], p[1], vpTaper(i / 40)]);
const vpSlither = (n, amp, t) => Array.from({ length: n }, (_, f) => { const p = vpCrawl(f / n * Math.PI * 2, amp, 6), e = p[p.length - 1]; return vpDraw({ pts: p, top: 1, head: [e[0] - 2, e[1] - 6], tongue: f % 3 === t ? 4 : 0 }); });
/* coiled up with the head at hx, hy. shake: the tail tip stands up at the side, swung over by that much */
const vpCoil = (hx, hy, more, shake) => {
  const p = []; for (let i = 0; i <= 90; i++) { const k = i / 90, a = k * Math.PI * 5 + 2.6, rx = 23 - k * 12, ry = 7 - k * 3; p.push([34 + Math.cos(a) * rx, 49.5 - k * 10 + Math.sin(a) * ry, Math.min(5, 1.8 + k * 13)]); }
  if (shake != null) { const f = p[0]; for (let i = 1; i <= 12; i++) { const k = i / 12; p.unshift([f[0] - k * 5 + shake * k * k, f[1] - k * 19, 1.8 - k * .7]); } }
  const l = p[p.length - 1], nx = hx + 4, ny = hy + 6; for (let i = 1; i <= 14; i++) { const k = i / 14, u = 1 - k; p.push([u * u * l[0] + 2 * u * k * (l[0] - 9) + k * k * nx, u * u * l[1] + 2 * u * k * (l[1] - (hy > 25 ? 2 : 13)) + k * k * ny, 4.9 - k * 2]); }
  return vpDraw(Object.assign({ pts: p, head: [hx, hy] }, more || {}));
};
const vpBranch = y => put => { for (let x = 1; x < 71; x++) { const Y = y + Math.round(Math.sin(x / 11) * 1.2); put(x, Y - 1, 't'); put(x, Y, 'T'); put(x, Y + 1, 'T'); put(x, Y + 2, x % 9 < 3 ? 't' : 'T'); put(x, Y + 3, 't'); }
  [[5, -7], [64, -8], [58, 6]].forEach(q => { for (let i = -4; i <= 4; i++) for (let j = -2; j <= 2; j++) if (Math.abs(i) / 4.6 + Math.abs(j) / 2.8 <= 1) put(q[0] + i, y + q[1] + j - i * .4, j === 0 ? 'N' : 'n'); for (let i = 0; i < 4; i++) put(q[0], y + q[1] + (q[1] < 0 ? 3 + i : -3 - i), 'N'); }); };
/* loops of him laid over the branch, the head resting at the front */
const vpPerch = (b, more) => { const p = []; for (let i = 0; i <= 80; i++) { const k = i / 80; p.push([9 + k * 40, 30 + b - Math.cos(k * Math.PI * 6) * (k > .9 ? 5 : 9.5) - (k < .06 ? -8 : 0), Math.min(4.6, 1.2 + k * 10) - (k > .9 ? (k - .9) * 14 : 0)]); } return vpDraw(Object.assign({ pts: p, back: vpBranch(23), head: [46, 25 + b] }, more || {})); };
/* hanging off the branch by his tail, head curled up at the bottom, swinging by w */
const vpDangle = (w, more) => { const p = []; for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 4; p.push([20 + i * .55 + Math.cos(a) * 2, 11 + Math.sin(a) * 6, 1.4 + i * .1]); }
  const l = p[p.length - 1]; for (let i = 1; i <= 26; i++) { const k = i / 26, u = 1 - k; p.push([u ** 3 * l[0] + 3 * u * u * k * (l[0] + 2 + w * .3) + 3 * u * k * k * (24 + w) + k ** 3 * (43 + w), u ** 3 * l[1] + 3 * u * u * k * 34 + 3 * u * k * k * 58 + k ** 3 * 41, 4.4 - (k > .75 ? (k - .75) * 6 : 0)]); }
  return vpDraw(Object.assign({ pts: p, back: vpBranch(9), head: [40 + w, 34] }, more || {})); };
const VP_POSE = {
  walk: () => vpSlither(6, 5, 1),
  run: () => vpSlither(6, 7, 9),
  stand: () => [0, 0, 1].map(t => { const p = vpCrawl(1, 5, 18), e = p[p.length - 1]; return vpDraw({ pts: p, top: 1, head: [e[0] - 2, e[1] - 6], tongue: t ? 5 : 0 }); }),
  coil: () => [vpCoil(34, 19), vpCoil(34, 19, { tongue: 5 }), vpCoil(34, 18)],
  buzz: () => [vpCoil(33, 17, null, -3), vpCoil(33, 17, null, 4)],
  strike: () => [vpCoil(27, 19), vpCoil(50, 23, { tongue: 4 }), vpCoil(40, 20)],
  perch: () => [vpPerch(0), vpPerch(0, { tongue: 5 }), vpPerch(1)],
  dangle: () => [vpDangle(-3), vpDangle(0, { tongue: 5 }), vpDangle(3), vpDangle(0)],
  sleep: () => [vpCoil(29, 31, { shut: 1 }), vpCoil(29, 32, { shut: 1 })],
  fright: () => [vpCoil(34, 14, { fright: 1, tongue: 5 }, -3), vpCoil(35, 15, { fright: 1 }, 4)]
};

/* Nekky, an African fat-tailed gecko: chocolate bands, a white stripe down the back, pinkish legs and a fat ringed tail that stores his snacks. */
const NK_COL = { o: '#2c1610', D: '#55301f', d: '#7a4a2c', T: '#d8984f', t: '#b87437', W: '#fbf0dc', L: '#f6ddd0', p: '#d99c80', q: '#b07459', c: '#f3dfb8', e: '#3a3335', E: '#0d0c0e', w: '#ffffff', n: '#e58f8f', P: '#ea6f8c' };
const NK_HEAD = ['.....oooooo.........', '...ooWWWWDDoo.......', '..oDDDWWDDcccoo.....', '.oDDDDDDDceeeecoo...', 'oDDTDDDDceEEEEecToo.', 'oDTTTDDTceEwEEecTTTo', 'oTTdTDTTceEEEEecTTno', 'oTDTTTdTTceeeecTTTTo', 'oTTTdTTTTTccccTTTTTo', 'oTTTTTTTTToooooooooo', '.oLLLTTLooLLLLLLLLo.', '..oLLLLLLLLLLLLLoo..', '...oooooooooooo.....'];
function nkDraw(o) {
  const H = 58, W = 72, G = 55, g = Array.from({ length: H }, () => Array(W).fill('.'));
  const put = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H) g[y][x] = c; };
  const S = []; let s = 0; const raw = o.pts;
  for (let i = 1; i < raw.length; i++) { const a = raw[i - 1], c = raw[i], d = Math.hypot(c[0] - a[0], c[1] - a[1]), n = Math.max(1, Math.ceil(d / .7)); for (let j = 0; j < n; j++) { const k = j / n; S.push({ x: a[0] + (c[0] - a[0]) * k, y: a[1] + (c[1] - a[1]) * k, r: a[2] + (c[2] - a[2]) * k, tx: (c[0] - a[0]) / (d || 1), ty: (c[1] - a[1]) / (d || 1), s: s + d * k, k: (i - 1 + k) / (raw.length - 1) }); } s += d; }
  const fill = p => { for (let y = Math.floor(p.y - p.r); y <= p.y + p.r + 1; y++) for (let x = Math.floor(p.x - p.r); x <= p.x + p.r + 1; x++) { const dx = x - p.x, dy = y - p.y; if (dx * dx + dy * dy > p.r * p.r + .4) continue; let v = (-dx * p.ty + dy * p.tx) / p.r; if (p.tx < 0) v = -v; const q = p.s + dx * p.tx + dy * p.ty, dot = (x * 7 + y * 5) % 6 === 0; let c;
    if (p.k < .4) { const a = ((q % 5) + 5) % 5; c = a < 1 ? 'o' : v > .62 ? 'L' : a < 3.4 ? (dot ? 'd' : 'D') : v < -.35 ? 'W' : 'T'; if (c === 'o' && Math.abs(v) > .6) c = 'D'; }
    else { const a = (((q - 4) % 13) + 13) % 13; c = v < -.38 && v > -.72 ? 'W' : v > .68 ? 'L' : v > .3 ? (dot ? 'D' : (x + y) % 3 ? 'T' : 'W') : a < 8 ? (dot ? 'd' : 'D') : (dot ? 'D' : a < 9 || a > 12 ? 't' : 'T'); }
    put(x, y, c); } };
  const leg = (hx, hy, dx, lift, far) => { const c = far ? 'q' : 'p', fx = hx + dx, fy = G - lift, ex = (hx + fx) / 2 - 3, ey = (hy + fy) / 2 - 1, P = []; for (let i = 0; i <= 16; i++) { const k = i / 16, u = 1 - k; P.push([u * u * hx + 2 * u * k * ex + k * k * fx, u * u * hy + 2 * u * k * ey + k * k * fy, 2.6 - k * 1.1]); }
    const D = (e, col) => P.forEach(p => { for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) if (x * x + y * y <= (p[2] + e) ** 2) put(p[0] + x, p[1] + y, col); });
    D(1, 'o'); [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 0], [4, -1], [2, 0], [3, 0], [-1, 1]].forEach(t => { [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(z => put(fx + t[0] + z[0], fy + t[1] + z[1] - 1, 'o')); }); D(0, c); [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, -1], [4, -2], [3, -1]].forEach(t => put(fx + t[0], fy + t[1], c)); put(fx + 3, fy, far ? 'q' : 'L'); put(fx + 5, fy - 1, far ? 'q' : 'L'); };
  (o.far || []).forEach(l => leg(l[0], l[1], l[2], l[3], true));
  S.forEach((p, i) => { const r = p.r + 1.1; for (let y = Math.floor(p.y - r); y <= p.y + r + 1; y++) for (let x = Math.floor(p.x - r); x <= p.x + r + 1; x++) if ((x - p.x) ** 2 + (y - p.y) ** 2 <= r * r) put(x, y, 'o'); for (let j = Math.max(0, i - 10); j <= i; j++) fill(S[j]); });
  (o.near || []).forEach(l => leg(l[0], l[1], l[2], l[3]));
  const [hx, hy] = o.head;
  NK_HEAD.forEach((r, y) => [...r].forEach((c, x) => { if (c === '.') return; if (o.shut && 'eEw'.includes(c)) c = y === 6 ? 'o' : 'T'; if (o.fright && c === 'e') c = 'w'; if (o.open && y === 9 && c === 'o' && x > 9 && x < 19) c = 'n'; put(hx + x, hy + y, c); }));
  if (o.lick === 1) { for (let i = 0; i < 4; i++) { put(hx + 16 + i, hy + 9, 'P'); put(hx + 16 + i, hy + 8, 'P'); } }
  if (o.lick === 2) [[17, 9], [18, 8], [18, 7], [17, 6], [16, 5], [15, 4], [14, 4], [13, 4], [18, 9], [19, 7], [19, 8], [17, 5], [16, 4], [15, 3], [14, 5]].forEach(p => put(hx + p[0], hy + p[1], 'P'));
  return g;
}
/* spine: a fat tail, a waist, a round belly, a neck. t = tail lift, w = tail tip swing, d = how low he crouches, b = body wiggle */
const nkSpine = (t, w, d, b) => [[3, 47 - t + (w || 0), 1.4], [7, 47.5 - t * .9 + (w || 0) * .5, 4.4], [12, 47 - t * .7, 6.6], [17, 46.5 - t * .5, 6.8], [22, 46 - t * .2, 4.8], [26, 45, 3.8], [31, 43 + d + (b || 0), 6], [37, 42 + d - (b || 0), 6.8], [43, 41.5 + d, 6.2], [48, 40 + d, 4.6], [52, 38 + d, 4.4]];
const nkPose = o => { const d = o.d || 0; return nkDraw(Object.assign({ pts: nkSpine(o.t || 0, o.w, d, o.b), head: [48 + (o.hx || 0), 29 + d + (o.hy || 0)], near: [[30, 46 + d * .6, o.n ? o.n[0] : 0, o.n ? o.n[1] : 0], [46, 46 + d * .6, o.n ? o.n[2] : 2, o.n ? o.n[3] : 0]], far: [[34, 46 + d * .6, o.f ? o.f[0] : 1, o.f ? o.f[1] : 0], [50, 45 + d * .6, o.f ? o.f[2] : 3, o.f ? o.f[3] : 0]] }, o.x || {})); };
const nkCurl = b => { const p = []; for (let i = 0; i <= 60; i++) { const k = i / 60, a = 1.9 + k * Math.PI * 1.75; p.push([33 + Math.cos(a) * 18, 45 + Math.sin(a) * 6.5 - b, k < .4 ? 1.5 + Math.sin(k / .4 * Math.PI) * 3.8 + k * 4 : 4 + Math.sin((k - .4) / .6 * Math.PI) * 2.6 + b * .4]); } return nkDraw({ pts: p, head: [35, 41], shut: 1 }); };
const NK_WALK = (d, l, b, open) => [{ n: [-4, 0, 6, 0], f: [6, 0, -2, 0], w: -2, b }, { n: [0, l, 2, 0], f: [2, 0, 2, l], w: 0 }, { n: [5, 0, -2, 0], f: [-3, 0, 7, 0], w: 2, b: -b }, { n: [1, 0, 2, l], f: [2, l, 3, 0], w: 0 }].map(q => nkPose(Object.assign(q, { d, t: 2, x: open ? { open: 1 } : 0 })));
const NK_POSE = {
  walk: () => NK_WALK(0, 3, 1), run: () => NK_WALK(-1, 5, 2, 1),
  stand: () => [nkPose({ hy: -1 }), nkPose({ hy: -1, w: 2 }), nkPose({ hy: -2, x: { shut: 1 } })],
  look: () => [nkPose({ hy: -3, t: 5 }), nkPose({ hy: -4, t: 7, hx: 1 })],
  creep: () => NK_WALK(5, 1, 0),
  wiggle: () => [nkPose({ d: 6, t: 12, w: -5 }), nkPose({ d: 6, t: 12, w: 5, b: 1 })],
  leap: () => [nkPose({ d: -6, t: 0, n: [-9, 9, 9, 13], f: [-6, 11, 10, 14], x: { open: 1 } })],
  munch: () => [nkPose({ d: 3, x: { open: 1 } }), nkPose({ d: 3, hy: 1 })],
  lick: () => [nkPose({ hy: -1 }), nkPose({ hy: -1, x: { lick: 1 } }), nkPose({ hy: -1, x: { lick: 2 } }), nkPose({ hy: -1, x: { lick: 2, shut: 1 } })],
  wave: () => [nkPose({ t: 14, w: -4 }), nkPose({ t: 16, w: 0 }), nkPose({ t: 14, w: 5 }), nkPose({ t: 16, w: 0 })],
  sleep: () => [nkCurl(0), nkCurl(.6)],
  fright: () => [nkPose({ hy: -4, t: 9, x: { open: 1, fright: 1 } }), nkPose({ hy: -5, t: 10, hx: 1, x: { open: 1, fright: 1 } })]
};
const NK_BUG = ['..o....o.', '...o..o..', '.oooggoo.', 'ogggggGgo', '.ooooooo.', '.o.o..o.o'];
const NK_BUGCOL = { o: '#24301a', g: '#7fa23c', G: '#111' };

/* Ibby, an Australian white ibis (bin chicken): white body, bare black head and neck, long curved bill, black tail plumes, rusty legs. */
const IB_COL = { o: '#2b3138', W: '#fbfaf5', g: '#d9dcd9', G: '#b9c0c2', K: '#1c1d21', k: '#3d3f46', b: '#4a4038', B: '#7a675a', r: '#8a4636', R: '#5f2f26', e: '#f4efe4', E: '#0a0a0a', n: '#d98f86', y: '#f7c948', Y: '#d99a1e' };
function ibDraw(o) {
  const H = 58, W = 72, GR = 56, g = Array.from({ length: H }, () => Array(W).fill('.'));
  const put = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < W && y < H) g[y][x] = c; };
  const disc = (cx, cy, r, c) => { for (let y = Math.floor(cy - r); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r); x <= cx + r + 1; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r + .3) put(x, y, c); };
  const curve = (P, n) => Array.from({ length: n + 1 }, (_, i) => { const k = i / n, u = 1 - k; return P.length === 3 ? [u * u * P[0][0] + 2 * u * k * P[1][0] + k * k * P[2][0], u * u * P[0][1] + 2 * u * k * P[1][1] + k * k * P[2][1], k] : [u ** 3 * P[0][0] + 3 * u * u * k * P[1][0] + 3 * u * k * k * P[2][0] + k ** 3 * P[3][0], u ** 3 * P[0][1] + 3 * u * u * k * P[1][1] + 3 * u * k * k * P[2][1] + k ** 3 * P[3][1], k]; });
  const b = o.b || 0, bx = 28, by = 29 + b;
  const leg = (l, far) => { const hx = bx + l[0], kx = hx + l[1], ky = 44 + b * .5 - (l[3] || 0) * .7, fx = hx + l[2], fy = GR - (l[3] || 0), c = far ? 'R' : 'r'; [[[hx, by + 8], [kx, ky]], [[kx, ky], [fx, fy]]].forEach(q => { for (let i = 0; i <= 24; i++) { const x = q[0][0] + (q[1][0] - q[0][0]) * i / 24, y = q[0][1] + (q[1][1] - q[0][1]) * i / 24; put(x, y, c); put(x + 1, y, c); } }); disc(kx + .5, ky, 1.2, c); for (let i = -2; i < 6; i++) put(fx + i, fy, c); put(fx + 5, fy - 1, c); };
  const legs = o.legs || [[3, 0, 0, 0], [-1, 0, 0, 0]];
  if (o.fly) { for (let i = 0; i < 16; i++) { put(16 - i, by + 5 + i * .25, 'r'); put(16 - i, by + 6 + i * .25, 'R'); } } else leg(legs[0], true);
  if (o.wing != null) wing(true);
  /* body: a tilted egg, black plumes behind */
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const dx = x - bx, dy = y - by, u = dx * .94 - dy * .34, v = dx * .34 + dy * .94; if ((u / 16) ** 2 + (v / (u > 0 ? 9.5 : 8.2)) ** 2 <= 1) put(x, y, v > 5.2 ? 'g' : 'W'); const s = dx + 14, t = dy - 5; if (s > -13 && s < 6 && Math.abs(t + s * .3 + 1) < 5 + s * .22 && u < -7) put(x, y, (y + (s >> 2)) % 3 === 0 ? 'k' : 'K'); }
  if (o.wing == null) [[14, 27, 14], [16, 30, 13], [19, 33, 11]].forEach(q => { for (let i = 0; i < q[2]; i++) if (g[Math.round(q[1] + b - i * .32)][q[0] + i] === 'W') put(q[0] + i, q[1] + b - i * .32, 'G'); });
  /* neck, head, bill */
  const hx = o.hx, hy = o.hy + b, N = curve([[bx + 11, by - 4], o.c1 ? [o.c1[0], o.c1[1] + b] : [bx + 20, by - 6], o.c2 ? [o.c2[0], o.c2[1] + b] : [hx - 6, hy + 10], [hx, hy]], 30);
  N.forEach(p => disc(p[0], p[1], 5.2 - p[2] * 2.6, p[2] < .55 ? 'W' : 'K')); N.forEach(p => { if (p[2] > .4 && p[2] < .6 && Math.round(p[2] * 60) % 3 === 0) put(p[0] - 1, p[1], 'K'); });
  disc(hx + .5, hy, 4.1, 'K'); put(hx - 2, hy - 2, 'k'); put(hx - 1, hy - 3, 'k'); put(hx - 2, hy + 2, 'n');
  const a = o.a || 0, rot = (x, y) => [hx + x * Math.cos(a) - y * Math.sin(a), hy + x * Math.sin(a) + y * Math.cos(a)], beak = curve([rot(3, 1), rot(14, 0), rot(17, 14)], 26);
  beak.forEach(p => { if (o.cut && p[1] > o.cut) return; const w = 1.7 - p[2] * 1; for (let i = -w; i <= w; i++) put(p[0] + i * .5, p[1] + i, i < 0 ? 'B' : 'b'); });
  if (o.fright) { for (let j = -3; j <= 0; j++) for (let i = 0; i <= 3; i++) put(hx + i, hy + j, 'e'); put(hx + 2, hy - 2, 'E'); } else if (o.shut) { put(hx + 1, hy - 1, 'k'); put(hx + 2, hy - 1, 'k'); } else { put(hx + 1, hy - 1, 'e'); put(hx + 2, hy - 1, 'E'); put(hx + 1, hy - 2, 'e'); put(hx + 2, hy - 2, 'e'); }
  if (!o.fly) leg(legs[1]); if (o.wing != null) wing(false);
  function wing(far) { const q = o.wing, X = bx + (far ? 5 : 0), L = 24; for (let i = 0; i <= L; i++) { const k = i / L, wx = X - 3 - k * 9, wy = by - 3 - q * k * 24, wd = 12 * (1 - k * .55); for (let j = -wd / 2; j <= wd / 2; j += .5) { const tip = k > .8 || (j < -wd / 2 + 1.5 && k > .35); for (let z = 0; z < 2; z++) put(wx + j, wy + z, tip ? 'K' : far ? 'G' : (Math.round(j) % 4 === 0 && k > .25 ? 'g' : 'W')); } } }
  const add = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g[y][x] === '.' && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(d => 'WgGK'.includes((g[y + d[1]] || [])[x + d[0]] || '!'))) add.push([x, y]); add.forEach(p => { g[p[1]][p[0]] = 'o'; });
  if (o.chip) { const t = beak[beak.length - 1]; for (let i = -3; i <= 3; i++) { put(t[0] + i, t[1] - i * .4, 'y'); put(t[0] + i, t[1] + 1 - i * .4, 'Y'); } }
  if (o.spray) [[52, 14], [66, 12], [58, 8], [69, 19], [49, 22]].forEach((p, i) => { if ((i + o.spray) % 2) { for (let j = 0; j < 4; j++) { put(p[0] + j * (i % 2 ? 1 : .5), p[1] + j * (i % 2 ? .4 : 1) + o.spray, 'y'); put(p[0] + 1 + j * (i % 2 ? 1 : .5), p[1] + j * (i % 2 ? .4 : 1) + o.spray, 'Y'); } } });
  return g;
}
const IBU = { hx: 47, hy: 10 }, ibStep = (a, b2, r) => [{ hx: 50, legs: [[3, -2, -6, 0], [-1, 1, 6, 0]] }, { hx: 47, b: -1, legs: [[3, 0, -1, 0], [-1, 5, 3, a]] }, { hx: 50, legs: [[3, 1, 6, 0], [-1, -2, -6, 0]] }, { hx: 47, b: -1, legs: [[3, 5, 3, a], [-1, 0, -1, 0]] }].map(q => ibDraw(Object.assign({ hy: r ? 13 : 10 }, q)));
const IB_POSE = {
  walk: () => ibStep(7), run: () => ibStep(10, 0, 1),
  stand: () => [IBU, { hx: 47, hy: 10, a: -.12 }, { hx: 48, hy: 10, a: .1, shut: 1 }].map(ibDraw),
  look: () => [{ hx: 49, hy: 9, a: -.2 }, { hx: 44, hy: 9, a: .15 }].map(ibDraw),
  peck: () => [{ hx: 52, hy: 30, a: .25, c1: [50, 20], c2: [54, 20] }, { hx: 53, hy: 38, a: .3, c1: [50, 22], c2: [55, 26] }].map(ibDraw),
  rummage: () => [1, 2].map(f => ibDraw({ hx: 56, hy: f === 1 ? 23 : 26, a: 1.0, c1: [46, 12], c2: [56, 10], cut: 31, spray: f, wing: null })),
  chip: () => [{ hx: 48, hy: 11, chip: 1 }, { hx: 47, hy: 10, a: -.5, chip: 1 }, { hx: 46, hy: 10, a: -.9, chip: 1 }, { hx: 47, hy: 10, a: -.6, shut: 1 }].map(ibDraw),
  preen: () => [{ hx: 34, hy: 15, a: 1.7, c1: [52, 16], c2: [44, 6] }, { hx: 35, hy: 17, a: 1.75, c1: [52, 17], c2: [45, 8], shut: 1 }].map(ibDraw),
  fly: () => [1, .4, -.9, .1].map((w, i) => ibDraw({ hx: 52, hy: 22, a: -.35, c1: [46, 24], c2: [48, 22], wing: w, fly: 1, b: i === 2 ? -1 : 0 })),
  sleep: () => [0, 1].map(b => ibDraw({ hx: 36, hy: 18, a: 1.9, c1: [50, 17], c2: [44, 9], shut: 1, b, legs: [[2, 3, 2, 13], [0, 0, 0, 0]] })),
  fright: () => [{ hx: 47, hy: 8, a: -.3, wing: .9, fright: 1 }, { hx: 48, hy: 7, a: -.35, wing: 1.1, fright: 1, b: -1 }].map(ibDraw)
};
const IB_BIN = ['...rrrrrrrrrrrrrr...', '..rRRRRRRRRRRRRRRr..', '.rrrrrrrrrrrrrrrrrr.', '.oooooooooooooooooo.', '.oggggggggggggggggo.', '.oghggggggggggggggo.', '..oghgggggggggggGo..', '..oghggggwwggggGGo..', '..oghgggwwwwgggGGo..', '..oghgggwwwwgggGGo..', '..oghggggwwggggGGo..', '..oghgggggggggGGGo..', '...oghggggggggGGo...', '...oghggggggggGGo...', '...oghggggggggGGo...', '...oghggggggggGGo...', '...oghggggggggGGo...', '...oghggggggggGGo...', '...oghggggggggGGo...', '...oggggggggggGGo...', '...okkoggggggokko...', '...okkkooooookkko...', '....ooo......ooo....'];
const IB_BINCOL = { o: '#1d2b22', g: '#2f6b43', G: '#235234', h: '#4a8f60', r: '#7d1f1f', R: '#c23a34', w: '#dfe9e1', k: '#3a3f42' };

/* ---------- Gappy the pig and Beaky the blue penguin (2 Jan 2027) ----------
   Built from parts on the same 72 x 58 grid. Each part is drawn by itself and gets its own outline: dark against the page, softer over another part. */
function pzGrid(edge, seam) {
  const g = Array.from({ length: 58 }, () => Array(72).fill('.')), R = Math.round;
  const put = (x, y, c) => { x = R(x); y = R(y); if (x >= 0 && y >= 0 && x < 72 && y < 58) g[y][x] = c; };
  /* f(add) lists the cells of one part */
  const part = (f, flat) => {
    const m = new Map(); f((x, y, c) => { x = R(x); y = R(y); if (x >= 0 && y >= 0 && x < 72 && y < 57) m.set(x + ',' + y, [x, y, c]); });
    if (!flat) m.forEach(p => [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(d => { const x = p[0] + d[0], y = p[1] + d[1]; if (!m.has(x + ',' + y)) put(x, y, (g[y] || [])[x] === '.' || (g[y] || [])[x] === edge ? edge : seam); }));
    m.forEach(p => put(p[0], p[1], p[2]));
  };
  /* an oval turned by a (radians). c(u, v) gives the colour; u and v run from -1 to 1 along and down it, t is how far down the page */
  const oval = (add, cx, cy, rx, ry, c, a) => { const r = Math.max(rx, ry) + 1, C = Math.cos(a || 0), S = Math.sin(a || 0); for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) { const dx = x - cx, dy = y - cy, u = (dx * C + dy * S) / rx, v = (dy * C - dx * S) / ry; if (u * u + v * v <= 1) add(x, y, typeof c === 'function' ? c(u, v, dy / Math.max(rx, ry)) : c); } };
  return { g, put, part, oval };
}
/* Gappy, a plain pink pig: round body, floppy ears, big snout, curly tail and trotters. */
const GP_COL = { o: '#7a3448', q: '#d0708a', P: '#f7aebd', L: '#fccdd7', D: '#e88fa5', S: '#f093a9', s: '#f9bccb', n: '#9c4159', i: '#e27f99', h: '#8a5663', H: '#a9707c', e: '#ffffff', E: '#1c1216', k: '#b8586f', m: '#8a5f3c', M: '#6a4629', T: '#d9566f' };
function gpDraw(o) {
  const Z = pzGrid('o', 'q'), { part, oval, put } = Z, b = o.b || 0, G = 56, lie = o.lie ? 9 : o.sit ? 4 : 0, bx = 28, by = 38 + b + lie, tilt = o.sit ? -.3 : o.bow ? .16 : 0;
  const skin = (u, v) => { const l = v + u * .12; return l < -.5 ? 'L' : l > .55 ? 'D' : 'P'; };
  const leg = (x, dx, up, far) => part(add => { const top = by + 6, foot = G - (up || 0); for (let y = Math.round(top); y <= foot; y++) { const k = (y - top) / Math.max(1, foot - top), w = k > .75 ? 5 : 6, X = x + dx * k, c = y === Math.round(top) ? 1 : 0; for (let i = c; i < w - c; i++) add(X + i, y, y > foot - 3 ? (i < 2 ? 'H' : 'h') : far ? 'D' : i < 1 ? 'L' : i > 3 ? 'D' : 'P'); } });
  const n = o.near || [0, 0, 0, 0], f = o.far || [0, 0, 0, 0];
  /* the curly tail */
  const tx = bx - 18 + (o.sit ? 2 : 0), ty = by - 5 + (o.sit ? 6 : 0), w = o.w || 0; part(add => [[1, 2], [0, 1], [-1, 0], [-2, -1], [-3, -1], [-4, 0], [-5, 1], [-4, 2], [-3, 3], [-2, 2], [-3, -3], [-4, -4], [-5, -4]].forEach(p => { add(tx + p[0], ty + p[1] + (p[0] < -2 ? w : 0), 'S'); add(tx + p[0], ty + p[1] + 1 + (p[0] < -2 ? w : 0), 'i'); }), true);
  if (!o.lie) { if (!o.sit) leg(bx - 9, f[0], f[1], true); leg(bx + 12, f[2], f[3], true); }
  part(add => oval(add, bx, by, 19.5, 13.5, skin, tilt));
  if (o.sit) { part(add => oval(add, bx - 7, 48 + b, 10, 7.5, skin)); part(add => { oval(add, bx + 2, 54, 5, 2, 'P'); add(bx + 6, 54, 'h'); add(bx + 6, 55, 'h'); add(bx + 7, 54, 'h'); add(bx + 7, 55, 'h'); }); leg(bx + 7, 1, 0); }
  else if (o.lie) { [[-10, 0], [9, 2]].forEach(q => part(add => { oval(add, bx + q[0], 54, 6, 2, 'P'); for (let i = 0; i < 3; i++) { add(bx + q[0] + 5 + i, 54, 'h'); add(bx + q[0] + 5 + i, 55, 'h'); } })); }
  else { leg(bx - 14, n[0], n[1]); leg(bx + 6, n[2], n[3]); }
  /* mud on his back and sides */
  if (o.mud) [[-9, -7, 5, 2.6], [3, -8, 4, 2.2], [-2, 2, 4.5, 3], [9, 3, 3, 2], [-13, 1, 3, 2.4]].forEach((q, i) => oval((x, y, c) => { if ('PLD'.includes(Z.g[y] && Z.g[y][x] || '!')) put(x, y, c); }, bx + q[0], by + q[1], q[2], q[3], (u, v) => v > .3 ? 'M' : 'm'));
  /* head */
  const hx = bx + 21 + (o.hx || 0), hy = by - 9 + (o.hy || 0) + (o.sit ? -3 : 0), ear = (x, far, up) => part(add => { const P = up ? [[0, -7, 2], [0, -6, 3], [-1, -5, 4], [-1, -4, 5], [-2, -3, 6], [-2, -2, 6], [-2, -1, 6], [-2, 0, 6]] : [[1, -5, 3], [-1, -4, 6], [-2, -3, 7], [-3, -2, 7], [-3, -1, 6], [-3, 0, 5], [-3, 1, 4], [-3, 2, 3], [-3, 3, 2]]; P.forEach((r, j) => { for (let i = 0; i < r[2]; i++) add(x + r[0] + i, hy - 7 + r[1], far ? 'D' : i > 0 && i < r[2] - 1 && j > 1 ? 'i' : 'P'); }); });
  ear(hx + 7, true, o.up);
  part(add => oval(add, hx, hy, 11, 10.5, skin));
  ear(hx - 5, false, o.up);
  /* snout, a little gap-toothed smile, eye */
  const sx = hx + 9, sy = hy + 2 + (o.sn || 0);
  if (o.open) { part(add => { for (let j = 0; j < (o.open > 1 ? 5 : 4); j++) for (let i = 0; i < 7 - (j > 2 ? 2 : 0); i++) add(hx + 3 + i, hy + 6 + j, j > 1 ? 'T' : 'n'); }); put(hx + 4, hy + 6, 'e'); put(hx + 6, hy + 6, 'e'); }
  else [[1, 5], [2, 6], [3, 7], [4, 7], [5, 7], [6, 7]].forEach(p => put(hx + p[0], hy + p[1], 'k'));
  part(add => oval(add, sx, sy, 5, 5, (u, v) => v < -.45 ? 's' : 'S')); [[-1, -1], [-1, 0], [-1, 1], [2, -1], [2, 0], [2, 1]].forEach(p => put(sx + p[0], sy + p[1], 'n'));
  oval(put, hx - 3, hy + 4, 2.2, 1.6, 'S');
  const ex = hx + 1, ey = hy - 4;
  if (o.shut) { for (let i = -1; i < 4; i++) put(ex + i, ey + (i === -1 || i === 3 ? 0 : 1), 'o'); }
  else if (o.fright) { oval(put, ex + 1, ey, 3.2, 3.2, 'e'); put(ex + 2, ey, 'E'); put(ex + 2, ey + 1, 'E'); }
  else { oval(put, ex + 1, ey, 2.3, 2.3, 'e'); for (let j = -1; j < 2; j++) for (let i = 1; i < 3; i++) put(ex + i, ey + j, 'E'); put(ex + 1, ey - 1, 'e'); }
  if (o.dirt) [[61, 52], [66, 48], [64, 55], [57, 50], [69, 53]].forEach((p, i) => { if ((i + o.dirt) % 2) { put(p[0], p[1], 'm'); put(p[0] + 1, p[1], 'M'); put(p[0], p[1] + 1, 'M'); } });
  return Z.g;
}
/* rolling in the mud: on his back, tummy up, trotters in the air, kicking */
function gpFlop(k) {
  const Z = pzGrid('o', 'q'), { part, oval, put } = Z, skin = (u, v) => v < -.45 ? 'L' : v > .5 ? 'D' : 'P';
  const leg = (x, dx, far) => part(add => { for (let j = 0; j < 15; j++) for (let i = 0; i < 5; i++) add(x + dx * j / 7 + i, 42 - j, j > 11 ? (i < 2 ? 'H' : 'h') : far ? 'D' : i < 1 ? 'L' : 'P'); });
  leg(17, -k, true); leg(37, k, true); part(add => oval(add, 28, 45, 20, 11, skin)); leg(12, k); leg(32, -k);
  [[14, 50, 5, 2.6], [30, 52, 6, 2.4], [24, 45, 4, 2.2], [41, 48, 3, 2]].forEach(q => oval(put, q[0], q[1], q[2], q[3], (u, v) => v > .3 ? 'M' : 'm'));
  const hx = 51, hy = 46; part(add => [[-5, 8], [-6, 7], [-7, 6], [4, 9]].forEach(p => { for (let i = 0; i < 5; i++) add(hx + p[0] + i, hy + p[1], 'i'); }));
  part(add => oval(add, hx, hy, 10.5, 10, skin)); part(add => { for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) add(hx + 1 + i, hy - 8 + j, j ? 'T' : 'n'); });
  part(add => oval(add, hx + 9, hy - 2, 5, 5, (u, v) => v < -.45 ? 's' : 'S')); [-1, 2].forEach(x => [-1, 0, 1].forEach(y => put(hx + 9 + x, hy - 2 + y, 'n'))); for (let i = -1; i < 4; i++) put(hx + i, hy + (i === -1 || i === 3 ? 3 : 2), 'o');
  return Z.g;
}
const GP_STEP = (s, l, x) => [{ near: [-s, 0, s, 0], far: [s, 0, -s, 0] }, { near: [0, l, 0, 0], far: [0, 0, 0, l], b: -1, w: 1 }, { near: [s, 0, -s, 0], far: [-s, 0, s, 0] }, { near: [0, 0, 0, l], far: [0, l, 0, 0], b: -1, w: 1 }].map(q => gpDraw(Object.assign({}, x, q)));
const GP_POSE = {
  walk: () => GP_STEP(3, 3), run: () => GP_STEP(6, 6, { open: 1, up: 1 }),
  stand: () => [{}, { w: 1, hy: 1 }, { w: -1, shut: 1 }].map(gpDraw),
  sit: () => [{ sit: 1 }, { sit: 1, w: 1, hy: 1 }].map(gpDraw),
  oink: () => [{ up: 1, hy: -1 }, { up: 1, hy: -3, open: 2, sn: -1 }].map(gpDraw),
  root: () => [1, 2].map(k => gpDraw({ bow: 1, hx: 2 + k, hy: 18 + k, dirt: k, w: k - 1, shut: k > 1 })),
  munch: () => [{ hy: 3, open: 2 }, { hy: 4, shut: 1 }].map(gpDraw),
  roll: () => [gpFlop(-3), gpFlop(3)],
  muddy: () => [{ mud: 1, w: 1 }, { mud: 1, hx: -1, open: 1, w: -1 }, { mud: 1, hx: 1, open: 1, w: 1 }].map(gpDraw),
  sleep: () => [{ lie: 1, shut: 1, hy: 7 }, { lie: 1, shut: 1, hy: 7, b: -1 }].map(gpDraw),
  fright: () => [{ up: 1, fright: 1, open: 2, hy: -2 }, { up: 1, fright: 1, open: 2, hy: -3, w: 1 }].map(gpDraw)
};
const GP_MUD = ['.........................', '.....mmmm....mmmmmm......', '..mmmMMMmmmmmmMMMMmmmm...', '.mmMMMMMMMmmMMMMMMMMmmmm.', 'mmMMMMLMMMMMMMMMMLMMMMmmm', '.mmmMMMMMMMMMMMMMMMMmmmm.', '...mmmmmmmmmmmmmmmmmm....'], GP_MUDCOL = { m: '#8a5f3c', M: '#6a4629', L: '#a77b55' };

/* Beaky, a little blue penguin: slate-blue back and flippers, white front, dark beak, pale pink feet. He gets about on his tummy. */
const BK_COL = { o: '#17304d', d: '#27588c', B: '#3c7fc4', b: '#6aa8e2', W: '#ffffff', g: '#d9e6f0', G: '#b9cddd', k: '#27303b', l: '#556373', f: '#f0aaa2', F: '#d98880', e: '#eef6fc', E: '#0d1620', T: '#e58a92', i: '#cfeaf8', I: '#a5d4ee', y: '#b8c4cf' };
function bkPen(o) {
  const Z = pzGrid('o', 'd'), { part, oval, put } = Z, b = o.b || 0, t = o.t || 0, G = 56;
  const blue = (u, v) => u < -.55 || v > .75 ? 'd' : v < -.35 && u > -.3 ? 'b' : 'B', white = (u, v) => u < -.72 || v > .7 ? 'g' : 'W';
  const beak = (x, y, dir, open) => part(add => { const n = 9; for (let i = 0; i < n; i++) { const w = i < 3 ? 2 : i < 6 ? 1 : 0; for (let j = -w; j <= w; j++) { const lo = open && j >= 0 && i < 7; add(x + i, y + dir * i + j + (i === n - 1 ? 1 : 0) - (open ? 1 : 0), j < 0 ? 'l' : 'k'); if (lo) add(x + i, y + dir * i + j + 2 + i * .25, j === 0 ? 'T' : 'k'); } } });
  const eye = (x, y) => { if (o.shut) { for (let i = -1; i < 3; i++) put(x + i, y + (i === -1 || i === 2 ? 0 : 1), 'o'); return; } const r = o.fright ? 3 : 2.2; oval(put, x + .5, y, r, r, 'e'); put(x + 1, y, 'E'); put(x + 1, y + 1, 'E'); if (!o.fright) { put(x, y, 'E'); put(x, y + 1, 'E'); put(x + 1, y - 1, 'E'); } };
  if (o.slide) {   /* flat on his tummy, flippers back, feet trailing */
    const y = 46 + b; [[0, -1], [0, 3]].forEach((q, i) => part(add => { for (let k = 0; k < 7; k++) for (let j = 0; j < 2; j++) add(5 + k + q[0], y + q[1] + j + (i ? 1 : 0) + (o.kick ? (i ? -1 : 1) : 0), j ? 'F' : 'f'); }));
    part(add => oval(add, 31, y, 21, 8.5, (u, v) => v > .28 ? white(u * .8, v - .2) : blue(u, v), -.04));
    part(add => oval(add, 53, y - 6, 8.5, 8, (u, v) => v > .22 && u > -.5 ? white(0, v - .3) : blue(u, v)));
    part(add => { for (let k = 0; k < 15; k++) { const w = k < 3 ? 2 : k > 11 ? 1 : 2.6, X = 39 - k, Y = y - 1 - (o.flip == null ? 3 : o.flip) * k / 7; for (let j = -w; j <= w; j++) add(X, Y + j, j > w - 1.2 ? 'G' : 'd'); } });
    beak(61, y - 6, 0, o.open); eye(55, y - 9);
    if (o.spray) { [[2, 50], [7, 44], [1, 40], [12, 53], [20, 55], [5, 55], [27, 55], [14, 38]].forEach((p, i) => { if ((i + o.spray) % 2) { const X = p[0] + o.spray, Y = Math.min(56, p[1]); put(X, Y, 'i'); put(X + 1, Y, 'I'); put(X, Y - 1, 'i'); } }); }
    return Z.g;
  }
  /* upright; L leans him from the feet, for the waddle */
  const L = o.lean || 0, X = (x, y) => x + (G - y) * L, cy = 37 + b + (o.low || 0), hy = 17 + b + (o.hy || 0) + (o.low || 0) * 1.3, hx = 35 + (o.hx || 0);
  const foot = (x, up) => part(add => { for (let i = 0; i < 8; i++) { add(x + i, G - up, i % 3 === 2 ? 'F' : 'f'); if (i < 6) add(x + i, G - 1 - up, 'f'); } });
  const ft = o.feet || [0, 0]; foot(25, ft[0]); foot(36, ft[1]);
  const flip = (x, y, a, far) => part(add => { const n = 18; for (let k = 0; k <= n; k += .5) { const q = k / n, w = 3.4 * Math.sin(Math.PI * Math.min(1, .28 + q * .72)) + .4, cx = x - Math.sin(a) * k, yy = y + Math.cos(a) * k; for (let j = -w; j <= w; j += .5) { const px = cx + Math.cos(a) * j, py = yy + Math.sin(a) * j; add(X(px, py), py, j < -w + 1.1 ? 'G' : far ? 'd' : k < 5 ? 'B' : 'd'); } } });
  const a = o.a == null ? .22 : o.a, a2 = o.a2 == null ? -a : o.a2;
  flip(43, cy - 10, a2, true);
  part(add => { for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) if (j <= i / 2 + 1) add(X(19 + i, 51 + j), 50 + b + j, 'd'); });
  part(add => oval((x, y, c) => add(X(x, y), y, c), 34, cy, 12, 18, (u, v) => { const q = (u - .28) / .78, r = (v - .06) / .96; return q * q + r * r <= 1 ? (q < -.7 || v > .78 ? 'g' : 'W') : blue(u, v); }));
  part(add => oval((x, y, c) => add(X(x, y), y, c), hx, hy, 9.5, 8.8, (u, v) => v > .3 && u > -.35 ? (v > .8 ? 'g' : 'W') : blue(u, v)));
  const HX = X(hx, hy); flip(27, cy - 10, a, false);
  if (o.preen) { beak(HX + 3, hy + 6, 1, 0); } else beak(HX + 9, hy + 1, o.up ? -.5 : 0, o.open);
  eye(Math.round(HX) + 3, hy - 2);
  if (o.fish) { const x = Math.round(HX) + 15, y = Math.round(hy) + 2; part(add => ['..yy...y', '.yyyyyyy', 'yEyyyyy.', '.yyyyyyy', '..yy...y'].forEach((r, j) => [...r].forEach((c, i) => { if (c !== '.') add(x + (o.up ? j : i) - 2, y + (o.up ? 2 - i : j) - 2, c); }))); }
  return Z.g;
}
const BK_WADDLE = (s, x) => [{ lean: -s, feet: [0, 3] }, { b: -1 }, { lean: s, feet: [3, 0] }, { b: -1 }].map(q => bkPen(Object.assign({}, x, q)));
const BK_POSE = {
  walk: () => BK_WADDLE(.09), run: () => BK_WADDLE(.13, { a: 1.1, open: 1 }),
  slide: () => [{ slide: 1, spray: 1 }, { slide: 1, spray: 2, b: -1, kick: 1, flip: 4 }].map(bkPen),
  glide: () => [{ slide: 1, flip: 1 }, { slide: 1, flip: 2, shut: 1, open: 0 }].map(bkPen),
  stand: () => [{}, { hx: 1 }, { shut: 1 }, { hx: -1 }].map(bkPen),
  look: () => [{ hx: 3, hy: 1 }, { hx: -2, hy: -1, up: 1 }].map(bkPen),
  flap: () => [{ a: .5, b: 0 }, { a: 1.3, b: -1, open: 1, up: 1 }, { a: 1.9, b: -2, open: 1, up: 1 }, { a: 1.3, b: -1, open: 1, up: 1 }].map(bkPen),
  call: () => [{ up: 1, hy: -1, a: .5 }, { up: 1, hy: -2, a: .8, open: 1 }].map(bkPen),
  fish: () => [{ fish: 1, hy: 1 }, { fish: 1, up: 1, hy: -1, open: 1 }].map(bkPen),
  gulp: () => [{ up: 1, hy: -2, shut: 1 }, { hy: 1, shut: 1 }].map(bkPen),
  preen: () => [{ preen: 1, hx: -1, hy: 3, shut: 1, a: .5 }, { preen: 1, hx: 0, hy: 5, shut: 1, a: .6 }].map(bkPen),
  sleep: () => [{ low: 5, hy: 3, shut: 1, a: .1 }, { low: 5, hy: 4, shut: 1, a: .1 }].map(bkPen),
  fright: () => [{ a: 1.6, fright: 1, open: 1, b: -1 }, { a: 1.9, fright: 1, open: 1, b: -2 }].map(bkPen)
};
const BK_FISH = ['....yyyy......y', '..yyyyyyyy..yyy', '.yEyyyyyyyyyyy.', 'yyyyyYyYyYyyyy.', '.YYYYYYYYY..YYY', '....YYYY......Y'], BK_FISHCOL = { y: '#c3d0da', Y: '#8ea2b2', E: '#0d1620' };

/* ---------- Snowflake, a chonky snowy tabby (2 Jan 2027; redrawn the same day, she was a Persian first) ----------
   Round all over: a big soft belly on short legs, chubby cheeks, small ears, a thick ringed tail, and pale grey tabby stripes on a cream-white coat. Same parts and grid as Gappy and Beaky (pzGrid). */
const SN_COL = { o: '#6f6561', q: '#cdc1b8', W: '#fffdfa', g: '#f6f0ea', G: '#e6dcd2', t: '#c3b6ac', r: '#aa9c93', i: '#f5bcc2', n: '#e98b97', e: '#8cc4ea', E: '#1d1a22', s: '#ffffff', m: '#8a7d77', T: '#ee94a0', p: '#f8c9cc' };
function snDraw(o) {
  const Z = pzGrid('o', 'q'), { part, oval, put } = Z, g = Z.g, G = 56, b = o.b || 0, low = o.lie ? 7 : o.low || 0, bx = 27, by = 39 + b + low, w = o.w || 0;
  const coat = (u, v) => { const k = v + u * u * .35; return k > .82 ? 'G' : k > .5 ? 'g' : 'W'; };
  /* stripes only go on fur that is already there */
  const stripe = list => list.forEach(q => { for (let y = q[1]; y <= q[1] + q[2]; y++) { const t = (y - q[1]) / q[2], x = q[0] - Math.sin(t * 1.8) * 1.6, r = 1.7 * (1 - t) + .2; for (let k = -r; k <= r; k++) if ('WgG'.includes((g[y] || [])[Math.round(x + k)] || '!')) put(x + k, y, 't'); } });
  const leg = (x, dx, up, far) => part(add => { const top = by + 7, foot = G - (up || 0); for (let y = top; y <= foot; y++) { const k = (y - top) / Math.max(1, foot - top), X = x + dx * k; for (let i = 0; i < 7; i++) add(X + i, y, far ? 'G' : i > 4 ? 'g' : 'W'); } for (let i = 0; i < 9; i++) { add(x + dx + i, foot, far ? 'G' : 'g'); if (i < 8) add(x + dx + i, foot - 1, far ? 'G' : 'W'); } });
  /* a thick tail with rings and a dark tip, along points [x, y] */
  const tail = P => { const n = P.length - 1, at = k => { const i = Math.min(n - 1, Math.floor(k * n)), t = k * n - i; return [P[i][0] + (P[i + 1][0] - P[i][0]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t]; }; part(add => { for (let k = 0; k <= 40; k++) { const q = at(k / 40); oval(add, q[0], q[1], 3.4, 3.4, k > 36 ? 'r' : k % 10 > 5 ? 't' : 'W'); } }); };
  const n = o.near || [0, 0, 0, 0], f = o.far || [0, 0, 0, 0];
  if (!o.lie && !o.sit) {
    tail(o.up < 0 ? [[12, by], [5, by + 2 - w * .3], [4, by - 5 + w * .4], [7, by - 11 + w * .5]] : [[11, by - 3], [5, by - 7], [4 + w * .4, by - 14 - (o.up || 0)], [6 + w, by - 20 - (o.up || 0)], [10 + w * 1.4, by - 24 - (o.up || 0)]]);
    leg(bx - 9, f[0], f[1], true); leg(bx + 12, f[2], f[3], true); leg(bx - 15, n[0], n[1]); leg(bx + 5, n[2], n[3]);
    part(add => { oval(add, bx, by - (o.arch ? 3 : 0), 20, 13.5 + (o.arch ? 2 : 0), coat); });
    const y = by - 13 - (o.arch ? 4 : 0); stripe([[13, Math.round(y) + 2, 11], [19, Math.round(y), 13], [25, Math.round(y), 12], [31, Math.round(y), 10]]);
  } else if (o.sit) {
    tail([[10, 50], [3, 51], [5, 55], [14, 55], [21, 54]]);
    part(add => { oval(add, 27, 43 + b, 20, 14, coat); oval(add, 30, 36 + b, 14, 14, (u, v) => 'W'); oval(add, 29, 44 + b, 15, 11.5, coat); });
    stripe([[11, 38 + b, 9], [16, 33 + b, 10], [21, 29 + b, 9]]);
    if (!o.paw) part(add => { oval(add, 29, 54, 5.4, 2.7, 'W'); }); part(add => oval(add, 40, 54, 5.4, 2.7, 'W'));
  } else {
    part(add => oval(add, 29, 46 - b * .6, 22, 11.5 + b * .6, coat)); stripe([[14, 36, 11], [20, 34, 12], [26, 34, 11]]);
    if (!o.curl) part(add => { oval(add, 42, 54, 5, 2.4, 'W'); }); tail([[10, 51], [13, 54], [21, 55], [o.curl ? 36 : 30, 54]]);
  }
  /* head: wide at the cheeks, small round ears */
  const hx = (o.sit ? 36 : 48) + (o.hx || 0), hy = by - (o.sit ? 17 : o.lie ? 7 : 9) + (o.hy || 0);
  const ear = d => part(add => { for (let j = 0; j < 9; j++) { const q = .5 + j * .6; for (let k = -q; k <= q; k++) add(hx + d * (8.4 - j * .18 + (o.flat ? 1.6 - j * .1 : 0)) + k, hy - 16 + j + (o.flat ? 3 : 0), Math.abs(k) < q - 1.3 && j > 3 ? 'i' : j < 2 ? 't' : 'W'); } });
  ear(-1); ear(1);
  part(add => { oval(add, hx, hy - .5, 11.6, 10, coat); oval(add, hx - 5.5, hy + 3.5, 7.2, 5.8, (u, v) => v > .6 ? 'G' : v > .2 ? 'g' : 'W'); oval(add, hx + 5.5, hy + 3.5, 7.2, 5.8, (u, v) => v > .6 ? 'G' : v > .2 ? 'g' : 'W'); });
  /* the tabby M, cheek stripes */
  [[0, -10, 5], [-4, -9, 4], [4, -9, 4]].forEach(q => { for (let j = 0; j < q[2]; j++) { put(hx + q[0], hy + q[1] + j, 't'); put(hx + q[0] + 1, hy + q[1] + j, j < 2 ? 't' : 'g'); } });
  [[-12, 2], [-11, 2], [-10, 2], [-12, 5], [-11, 5], [12, 2], [11, 2], [10, 2], [12, 5], [11, 5]].forEach(p => put(hx + p[0], hy + p[1], 't'));
  const ey = hy + 1;
  [-1, 1].forEach(d => { const x = hx + d * 5;
    if (o.shut) { for (let i = -2; i <= 2; i++) put(x + i, ey + (o.happy ? (Math.abs(i) === 2 ? 1 : Math.abs(i) ? 0 : -1) : (Math.abs(i) === 2 ? 0 : 1)), 'o'); return; }
    if (o.fright) { oval(put, x, ey, 3.4, 3.8, 'o'); oval(put, x, ey, 2.6, 3, 'e'); put(x, ey, 'E'); put(x, ey + 1, 'E'); put(x - 1, ey - 2, 's'); return; }
    /* big dark round eyes, a shine, and blue along the bottom */
    ['.EEE.', 'EssEE', 'EssEE', 'EEEEE', 'EEesE', '.eee.'].forEach((q, j) => [...q].forEach((c, i) => { if (c !== '.') put(x - 2 + i, ey - 3 + j, c); })); });
  put(hx - 1, hy + 4, 'n'); put(hx, hy + 4, 'n'); put(hx + 1, hy + 4, 'n'); put(hx, hy + 5, 'n');
  if (o.open) part(add => { for (let j = 0; j < (o.open > 1 ? 3 : 2); j++) for (let i = -1; i <= 1; i++) add(hx + i, hy + 6 + j, 'T'); }); else [[-1, 6], [-2, 6], [-3, 5], [1, 6], [2, 6], [3, 5]].forEach(p => put(hx + p[0], hy + p[1], 'm'));
  [[-9, 5], [-8, 5], [-9, 4], [-8, 4], [9, 5], [8, 5], [9, 4], [8, 4]].forEach(p => put(hx + p[0], hy + p[1], 'p'));
  if (o.tongue) { put(hx, hy + 7, 'T'); put(hx - 1, hy + 7, 'T'); put(hx, hy + 8, 'T'); put(hx - 1, hy + 8, 'T'); }
  if (o.paw) { const x = hx + o.paw[0], y = hy + o.paw[1]; part(add => { for (let k = 0; k <= 14; k++) { const t = k / 14; oval(add, 33 + (x - 33) * t, 44 + b + (y - 44 - b) * t, 2.8, 2.8, 'W'); } oval(add, x, y, 3.8, 3.4, 'W'); }); put(x - 1, y - 1, 'p'); put(x + 1, y - 1, 'p'); put(x, y + 1, 'p'); put(x + 1, y + 1, 'p'); }
  return Z.g;
}
const SN_STEP = (s, l, x) => [{ near: [-s, 0, s, 0], far: [s, 0, -s, 0] }, { near: [0, l, 0, 0], far: [0, 0, 0, l], b: -1, w: 1 }, { near: [s, 0, -s, 0], far: [-s, 0, s, 0], w: 2 }, { near: [0, 0, 0, l], far: [0, l, 0, 0], b: -1, w: 1 }].map(q => snDraw(Object.assign({}, x, q)));
const SN_POSE = {
  walk: () => SN_STEP(3, 2), run: () => SN_STEP(7, 5, { flat: 1, up: -4 }),
  stand: () => [{}, { w: 2 }, { w: 1, shut: 1 }].map(snDraw),
  sit: () => [{ sit: 1 }, { sit: 1, b: -1 }, { sit: 1, shut: 1 }].map(snDraw),
  groom: () => [{ sit: 1, paw: [5, 8], tongue: 1, shut: 1, hy: 2 }, { sit: 1, paw: [7, 4], shut: 1, hy: 3, hx: 1 }].map(snDraw),
  meow: () => [{ sit: 1 }, { sit: 1, open: 2, shut: 1, hy: -2 }].map(snDraw),
  stalk: () => [{ low: 6, up: -4, w: -3, near: [-2, 0, 2, 0] }, { low: 6, up: -4, w: 4, near: [-2, 0, 2, 0], hy: 1 }].map(snDraw),
  pounce: () => [{ b: -7, flat: 1, open: 1, near: [-9, 8, 10, 12], far: [-7, 10, 11, 13], up: -2 }].map(snDraw),
  bat: () => [{ sit: 1, paw: [14, 12], hx: 1 }, { sit: 1, paw: [15, 18], hx: 2, hy: 2, open: 1 }].map(snDraw),
  loaf: () => [{ lie: 1, shut: 1, happy: 1 }, { lie: 1, shut: 1, happy: 1, b: -1 }].map(snDraw),
  sleep: () => [{ lie: 1, curl: 1, shut: 1, hy: 5 }, { lie: 1, curl: 1, shut: 1, hy: 5, b: -1 }].map(snDraw),
  fright: () => [{ arch: 1, fright: 1, flat: 1, open: 2, up: 3, b: -1 }, { arch: 1, fright: 1, flat: 1, open: 2, up: 4, b: -2, w: 1 }].map(snDraw)
};
const SN_YARN = ['...rrrrr...', '..rRrrRrr..', '.rRrrRrrRr.', 'rRrrRrrRrrr', 'rrrRrrRrrRr', 'rrRrrRrrRrr', 'rRrrRrrRrrr', '.rrRrrRrrR.', '..rRrrRrr..r', '...rrrrr.rr.'], SN_YARNCOL = { r: '#e25b7a', R: '#b53f5c' };

/* ---------- Nexi, the black cat from the Nexus helper (2 Jan 2027) ----------
   Sleek and black with very big purple ears and lime eyes, like her picture in nexus-agent.js. One person's own pet (only, in PETS), and tame:
   she does not run from the pointer. Stroke her with it, or click her when she is sitting, and she purrs, rolls over and asks for more (see love() in playMake). */
const NX_COL = { o: '#08080b', q: '#45454f', B: '#26262b', H: '#383841', D: '#1a1a1e', L: '#54545f', p: '#9088b8', P: '#6b5fa3', n: '#8f86c4', e: '#e2eda0', y: '#c3d84a', E: '#101014', s: '#ffffff', T: '#e7889a', w: '#26262b', c: '#c99a63', C: '#a97b48', k: '#7d5730', t: '#dcb27f' };
function nxDraw(o) {
  const Z = pzGrid('o', 'q'), { part, oval, put } = Z, G = 56, b = o.b || 0, low = o.low || 0, by = 37 + b + low;
  const coat = (u, v) => v < -.5 && u > -.8 && u < .8 ? 'H' : v > .55 ? 'D' : 'B';
  const line = (add, P, r0, r1, c) => { const n = 40; for (let i = 0; i <= n; i++) { const k = i / n, m = 1 - k, x = m ** 3 * P[0][0] + 3 * m * m * k * P[1][0] + 3 * m * k * k * P[2][0] + k ** 3 * P[3][0], y = m ** 3 * P[0][1] + 3 * m * m * k * P[1][1] + 3 * m * k * k * P[2][1] + k ** 3 * P[3][1], r = r0 + (r1 - r0) * k; oval(add, x, y, r, r, c || 'B'); } };
  const leg = (x, dx, up, far) => part(add => { const top = by + 4, foot = G - (up || 0); for (let y = top; y <= foot; y++) { const k = (y - top) / Math.max(1, foot - top), X = x + dx * k; for (let i = 0; i < 4; i++) add(X + i, y, far ? 'D' : i < 1 ? 'H' : 'B'); } for (let i = 0; i < 6; i++) add(x + dx + i, foot, far ? 'D' : 'H'); });
  const arm = (x0, y0, x1, y1) => part(add => { for (let k = 0; k <= 16; k++) { const t = k / 16; oval(add, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 2.1, 2.1, t > .8 ? 'H' : 'B'); } oval(add, x1, y1, 2.9, 2.6, 'H'); });
  const pads = (x, y) => { put(x, y + 1, 'n'); put(x - 1, y - 1, 'n'); put(x + 1, y - 1, 'n'); };
  /* the head, like her button picture: tall ears, round cheeks, big eyes. flip: she is upside down */
  const head = (hx, hy) => {
    const f = o.flip ? -1 : 1, Y = y => hy + y * f;
    const ear = d => part(add => { for (let j = 0; j < 13; j++) { const w = 1 + j * .36, cx = hx + d * (o.flat ? 10.5 - j * .28 : 8.2 - j * .16), y = o.flat ? -11 + j * .62 : -19 + j; for (let i = -w; i <= w; i++) add(cx + i, Y(y), Math.abs(i) < w - 1.1 && j > 1 ? (i * d < -w * .25 ? 'P' : 'p') : 'B'); } });
    ear(-1); ear(1);
    part(add => { oval(add, hx, Y(0), 12, 8.6, (u, v) => v * f < -.6 ? 'H' : v * f > .7 ? 'D' : 'B'); });
    [[-1, 1], [1, 1]].forEach(([d]) => [[13, 0], [14, -1], [15, -1], [13, 3], [14, 4], [15, 4]].forEach(p => put(hx + d * p[0], Y(p[1]), 'w')));
    [-1, 1].forEach(d => { const x = hx + d * 5.6, y = -.5;
      if (o.shut) { for (let i = -3; i <= 3; i++) put(x + i, Y(y + (o.happy ? (Math.abs(i) > 2 ? 1.6 : Math.abs(i) > 1 ? .6 : -.4) : (Math.abs(i) > 2 ? 0 : 1))), 'y'); return; }
      oval(put, x, Y(y), 4.2, o.sly ? 2.2 : 3.9, (u, v) => v * f > .35 ? 'y' : 'e'); const X = x + (o.look || 0), r = o.sly ? 1 : o.fright ? 1 : 2;
      for (let j = -r; j <= r; j++) { put(X, Y(y + j), 'E'); if (!o.fright || o.big) put(X + 1, Y(y + j), 'E'); if (o.big) { put(X - 1, Y(y + j * .7), 'E'); put(X + 2, Y(y + j * .7), 'E'); } }
      if (!o.sly) { put(x + 2, Y(y - 2), 's'); put(x + 1, Y(y - 3), 's'); } });
    put(hx, Y(3), 'n'); put(hx + 1, Y(3), 'n');
    if (o.open) part(add => { for (let j = 0; j < (o.open > 1 ? 4 : 2); j++) for (let i = -1; i <= 2; i++) if (!(j > 2 && (i === -1 || i === 2))) add(hx + i, Y(5 + j), 'T'); });
    else if (o.tongue) { put(hx, Y(5), 'T'); put(hx + 1, Y(5), 'T'); put(hx, Y(6), 'T'); put(hx + 1, Y(6), 'T'); }
    else [[-1, 5], [-2, 4], [2, 5], [3, 4], [0, 4], [1, 4]].forEach(p => put(hx + p[0], Y(p[1]), 'L'));
  };
  const w = o.w || 0;
  if (o.pose === 'box') {   /* in a cardboard box */
    head(36, 30 + (o.hy || 0)); [26, 46].forEach(x => part(add => oval(add, x, 40, 3, 2.4, 'H')));
    part(add => { for (let y = 41; y <= 55; y++) for (let x = 14; x <= 58; x++) add(x, y, y < 43 ? 't' : x > 48 ? 'C' : (x + y) % 11 === 0 ? 'C' : 'c'); });
    part(add => { for (let j = 0; j < 5; j++) for (let i = 0; i < 9; i++) { add(13 - j * 1.2 - i * .5, 41 + i * .7 + j * .2, 'C'); add(59 + j * 1.2 + i * .5, 41 + i * .7 + j * .2, 'k'); } }); for (let x = 33; x < 40; x++) for (let y = 43; y < 56; y++) put(x, y, y % 4 ? 't' : 'c');
    return Z.g;
  }
  if (o.pose === 'roll') {   /* on her back, tummy up, paws in the air */
    const k = o.k || 0; part(add => line(add, [[13, 50], [4, 52], [3, 44 + w], [9, 40 + w]], 2, 1.5));
    part(add => { for (let j = 0; j < 13; j++) for (let i = 0; i < 4; i++) { add(20 - k * j / 8 + i, 44 - j, 'D'); add(38 + k * j / 8 + i, 44 - j, 'D'); } });
    part(add => oval(add, 27, 48, 18, 8.5, (u, v) => v < -.1 && Math.abs(u) < .75 ? 'L' : v > .5 ? 'D' : 'B'));
    arm(16, 44, 14 + k, 33); pads(14 + k, 32); arm(33, 43, 34 - k, 32); pads(34 - k, 31); head(50, 46 + (o.hy || 0)); return Z.g;
  }
  if (o.pose === 'curl') {   /* a black doughnut */
    part(add => oval(add, 34, 47 - b, 19, 9 + b, coat)); part(add => line(add, [[17, 50], [20, 58], [38, 58], [46, 53]], 2.6, 1.8, 'H')); head(44, 44); return Z.g;
  }
  if (o.pose === 'loaf') {
    part(add => line(add, [[14, 52], [8, 56], [20, 56], [28, 55]], 2.2, 1.6)); part(add => oval(add, 30, 46 - b, 20, 10 + b, coat)); part(add => oval(add, 47, 53, 6, 2.4, 'H')); head(48, 36 + (o.hy || 0)); return Z.g;
  }
  if (o.pose === 'back') {   /* sulking: she shows you her back */
    part(add => line(add, [[36, 54], [52, 56], [58, 48 + w], [52, 42 - w]], 2.2, 1.6)); part(add => oval(add, 34, 42, 12.5, 14.5, coat)); part(add => oval(add, 34, 24 + b, 11.5, 8.6, coat));
    [-1, 1].forEach(d => part(add => { for (let j = 0; j < 13; j++) { const q = 1 + j * .36; for (let i = -q; i <= q; i++) add(34 + d * (8 + (o.flat ? (12 - j) * .25 : 0) - j * .16) + i, 5 + j + b, j < 3 ? 'H' : 'B'); } })); return Z.g;
  }
  if (o.pose === 'sit') {
    part(add => line(add, [[14, 52], [4, 54], [3, 42 + w], [9, 38 - w]], 2.2, 1.5)); part(add => oval(add, 23, 46 + b, 11.5, 10.5, coat)); part(add => oval(add, 32, 40 + b, 8.6, 15, coat, -.12));
    if (!o.paw) { leg(30, 1, 0); leg(36, 1, 0); } else { leg(30, 1, 0); arm(36, 42 + b, 38 + o.paw[0], 36 + o.paw[1]); }
    head(37 + (o.hx || 0), 22 + b + (o.hy || 0)); if (o.paw && o.pads) pads(38 + o.paw[0], 35 + o.paw[1]); return Z.g;
  }
  if (o.pose === 'stretch') {   /* front down, tail end up */
    part(add => line(add, [[12, 34], [4, 28], [8, 18 + w], [14, 14 - w]], 2.2, 1.5)); leg(13, -2, 0, true); leg(9, -2, 0); part(add => { oval(add, 15, 38, 9, 8.5, coat); oval(add, 27, 44, 13, 7, coat, .35); oval(add, 38, 49, 8, 5.5, coat); }); part(add => { for (let i = 0; i < 20; i++) for (let j = 0; j < 3; j++) add(42 + i, 54 + j - (j > 1 ? 0 : 0), j ? 'B' : 'H'); }); head(50, 42); return Z.g;
  }
  /* on her feet */
  const n = o.near || [0, 0, 0, 0], f = o.far || [0, 0, 0, 0], T = o.tail || 0;
  part(add => line(add, o.puff ? [[11, by - 4], [4, by - 8], [4, by - 20], [9, by - 27]] : [[11, by - 2], [0, by - 4 + T], [3 + w, by - 16 + T], [10 + w * 2, by - 22 + T]], o.puff ? 4.5 : 2.2, o.puff ? 3 : 1.5, o.puff ? 'H' : 'B'));
  leg(14, f[0], f[1], true); leg(40, f[2], f[3], true); leg(9, n[0], n[1]); leg(35, n[2], n[3]);
  part(add => { oval(add, 15, by, 8.5, 8.2, coat); oval(add, 27, by - (o.arch || 0), 15, 7 + (o.arch || 0) * .5, coat); oval(add, 38, by - 1, 8, 8.6, coat); });
  head(48 + (o.hx || 0), by - 12 + (o.hy || 0)); return Z.g;
}
const NX_STEP = (s, l, x) => [{ near: [-s, 0, s, 0], far: [s, 0, -s, 0] }, { near: [0, l, 0, 0], far: [0, 0, 0, l], b: -1, w: 1 }, { near: [s, 0, -s, 0], far: [-s, 0, s, 0], w: 2 }, { near: [0, 0, 0, l], far: [0, l, 0, 0], b: -1, w: 1 }].map(q => nxDraw(Object.assign({}, x, q)));
const nxF = (pose, list) => list.map(q => nxDraw(Object.assign({ pose }, q)));
const NX_POSE = {
  walk: () => NX_STEP(4, 3), run: () => NX_STEP(9, 6, { flat: 1, tail: 9 }),
  stand: () => [{}, { w: 2, look: 1 }, { w: 1, shut: 1 }].map(nxDraw),
  sit: () => nxF('sit', [{}, { w: 2, look: -1 }, { w: 1, shut: 1 }]),
  stalk: () => [{ low: 7, tail: 8, w: -2, big: 1, near: [-2, 0, 3, 0] }, { low: 7, tail: 8, w: 4, big: 1, hy: 1, near: [-2, 0, 3, 0] }].map(nxDraw),
  pounce: () => [{ b: -8, flat: 1, big: 1, open: 1, near: [-11, 8, 12, 13], far: [-8, 10, 13, 15], tail: 6 }].map(nxDraw),
  bat: () => nxF('sit', [{ paw: [12, 2], big: 1, hx: 1 }, { paw: [15, 10], big: 1, hx: 2, hy: 1 }]),
  beg: () => nxF('sit', [{ paw: [11, -4], big: 1, pads: 1 }, { paw: [13, -7], big: 1, pads: 1, open: 1, hy: -1 }]),
  meow: () => nxF('sit', [{}, { open: 2, shut: 1, hy: -2 }]),
  groom: () => nxF('sit', [{ paw: [3, -8], shut: 1, tongue: 1, hy: 1 }, { paw: [5, -12], shut: 1, hy: 2 }]),
  purr: () => nxF('sit', [{ shut: 1, happy: 1, hx: 1 }, { shut: 1, happy: 1, hx: 2, hy: 1, w: 2 }]),
  nudge: () => [{ hx: 1, hy: 3, shut: 1, happy: 1, w: 2 }, { hx: 4, hy: 1, shut: 1, happy: 1, w: 0 }].map(nxDraw),
  roll: () => nxF('roll', [{ k: -3, flip: 1, big: 1 }, { k: 3, flip: 1, big: 1, w: 3 }]),
  belly: () => nxF('roll', [{ k: 2, flip: 1, shut: 1, happy: 1 }, { k: -1, flip: 1, shut: 1, happy: 1, w: 2 }]),
  knead: () => nxF('loaf', [{ shut: 1, happy: 1 }, { shut: 1, happy: 1, hy: 2 }]),
  loaf: () => nxF('loaf', [{ sly: 1 }, { shut: 1 }]), stretch: () => nxF('stretch', [{ shut: 1 }, { open: 2, shut: 1, w: 2 }]),
  back: () => nxF('back', [{}, { w: 4, flat: 1 }]), box: () => nxF('box', [{ big: 1 }, { hy: 5, big: 1, look: 1 }]),
  nibble: () => nxF('sit', [{ open: 1, flat: 1, sly: 1, hx: 2 }, { open: 2, flat: 1, sly: 1, hx: 4, hy: 1 }]), sly: () => nxF('sit', [{ sly: 1, look: 1 }, { sly: 1, look: -1, w: 2 }]),
  sleep: () => nxF('curl', [{ shut: 1 }, { shut: 1, b: 1 }]),
  fright: () => [{ arch: 5, puff: 1, fright: 1, flat: 1, open: 2, b: -1 }, { arch: 6, puff: 1, fright: 1, flat: 1, open: 2, b: -2 }].map(nxDraw)
};
const NX_PROPS = {
  wool: [SN_YARN, { r: '#8d7ce0', R: '#5f4fb3' }],
  mug: [['wwwwwwwww...', 'wkkkkkkkwww.', 'wWwwwwwGw.w.', 'wWwwwwwGw.w.', 'wWwwwwwGwww.', 'wWwwwwwGw...', 'wWwwwwwGw...', '.wwwwwww....'], { w: '#c9d4e0', W: '#ffffff', G: '#a5b4c4', k: '#4a2f1d' }],
  mouse: [['.....gg........', '...gggggg......', '..gGgggggggg...', '.gggEggggggggtt', 'nggggggggggg..t', '..gg..ggg....tt'], { g: '#a9b2bf', G: '#d6a9b6', E: '#101014', n: '#e7889a', t: '#d6a9b6' }]
};

const PET_ART = {
  pip: { name: 'Pip', kind: 'Tibetan mastiff', col: PP_COL, pose: PP_POSE, fps: { walk: 7, run: 11, stand: 2, sit: 3, bow: 5, chase: 9, lie: 1, sleep: .8, fright: 12 }, sp: [95, 430], order: ['wander', 'fetch', 'wander', 'zoom', 'chase', 'wander', 'nap'],
    acts: {
      wander: async a => { await a.go(a.spot(), 0); await a.pose('stand', 1100); },
      zoom: async a => { for (let i = 0; i < 3; i++) await a.go([a.side(), a.spot()[1]], 1); await a.pose('sit', 1900); },
      chase: async a => { await a.pose('chase', 2600); await a.pose('sit', 1500); },
      fetch: async a => { await a.pose('bow', 1300); for (let i = 0; i < 2; i++) { const bx = a.away(); a.toss(bx); await a.wait(260); await a.go([a.beside(bx), a.y], 1); await a.pose('bow', 1000); } a.drop(); await a.pose('sit', 1400); },
      nap: async a => { await a.pose('lie', 900); await a.pose('sleep', 5200); } }, prop: [PP_BALL, { K: '#14110f', R: '#e5484d', r: '#b4292f', W: '#fff' }] },
  yognose: { name: 'Yognose', kind: 'hognose snake', col: YG_COL, pose: YG_POSE, fps: { walk: 5.5, run: 8.5, stand: 3, coil: 2.5, hiss: 5, strike: 5, roll: 5, dead: .8, dig: 8, sand: 8, pop: 2.5, sleep: .8, fright: 12 }, sp: [50, 130], order: ['wander', 'drama', 'wander', 'burrow', 'coil', 'nap'],
    acts: {
      wander: async a => { await a.go(a.spot(), 0); await a.pose('stand', 1500); },
      drama: async a => { await a.pose('coil', 900); await a.pose('hiss', 1600); await a.pose('strike', 1200); await a.pose('hiss', 700); await a.pose('roll', 590); await a.pose('dead', 3800); await a.pose('stand', 1700); await a.go(a.spot(), 1); },
      burrow: async a => { await a.pose('dig', 1700); await a.pose('sand', 700); a.hide(true); await a.wait(700); a.jump(a.spot()); a.hide(false); await a.pose('sand', 800); await a.pose('pop', 2600); },
      coil: async a => { await a.pose('coil', 3000); }, nap: async a => { await a.pose('sleep', 5600); } } },
  nekky: { name: 'Nekky', kind: 'fat-tailed gecko', col: NK_COL, pose: NK_POSE, fps: { walk: 7, run: 13, stand: 1.4, look: 2, creep: 3.5, wiggle: 9, leap: 1, munch: 6, lick: 3, wave: 5, sleep: .8, fright: 12 }, sp: [65, 300], order: ['wander', 'hunt', 'lick', 'wander', 'wave', 'hunt', 'nap'],
    acts: {
      wander: async a => { await a.go(a.spot(), 0); await a.pose('stand', 1600); },
      hunt: async a => { const bx = a.away(); a.toss(bx, 1); await a.pose('look', 1500); await a.go([a.beside(bx) + (bx > a.x ? -110 : 110), a.y], 0, 'creep', 60); a.face(bx); await a.pose('wiggle', 1500); a.show('leap'); await a.leap(a.beside(bx)); a.drop(1); await a.pose('munch', 1300); await a.pose('lick', 2700); },
      lick: async a => { await a.pose('lick', 2700); }, wave: async a => { await a.pose('wave', 2400); await a.go([a.side(), a.spot()[1]], 1); }, nap: async a => { await a.pose('sleep', 5600); } }, prop: [NK_BUG, NK_BUGCOL] },
  ibby: { name: 'Ibby', kind: 'ibis (bin chicken)', col: IB_COL, pose: IB_POSE, fps: { walk: 6, run: 11, stand: 1.2, look: 2, peck: 4, rummage: 5, chip: 2, preen: 2.5, fly: 9, sleep: .8, fright: 12 }, sp: [75, 260], home: 'fly', order: ['wander', 'bin', 'wander', 'fly', 'preen', 'bin', 'nap'],
    acts: {
      wander: async a => { await a.go(a.spot(), 0); await a.pose('peck', 1500); await a.pose('stand', 1200); },
      bin: async a => { const bx = a.away(); await a.pose('look', 700); a.place(bx); await a.pose('look', 900); await a.go([a.beside(bx), a.y], 1); await a.pose('rummage', 2800); await a.pose('chip', 1950); await a.pose('rummage', 1600); a.drop(); a.face(a.x + (a.x > a.W() / 2 ? -999 : 999)); await a.go(a.spot(), 1, 'fly', 330); await a.pose('stand', 900); },
      fly: async a => { await a.go([a.side(), 70], 1, 'fly', 340); await a.go([a.side(), a.spot()[1]], 1, 'fly', 340); await a.pose('look', 1300); },
      preen: async a => { await a.pose('preen', 3000); }, nap: async a => { await a.pose('sleep', 5600); } }, prop: [IB_BIN, IB_BINCOL] },
  vipex: { name: 'Vipex', kind: 'green pit viper', col: VP_COL, pose: VP_POSE, fps: { walk: 5, run: 8, stand: 2.5, coil: 2, buzz: 14, strike: 5, perch: 1.6, dangle: 2.4, sleep: .8, fright: 12 }, sp: [45, 120], order: ['wander', 'perch', 'wander', 'ambush', 'dangle', 'nap'],
    acts: {
      wander: async a => { await a.go(a.spot(), 0); await a.pose('stand', 1800); },
      perch: async a => { await a.pose('perch', 5000); await a.pose('stand', 900); },
      dangle: async a => { await a.pose('dangle', 4200); await a.pose('stand', 900); },
      ambush: async a => { await a.pose('coil', 1800); await a.pose('buzz', 1500); await a.pose('strike', 600); await a.pose('coil', 1600); },
      nap: async a => { await a.pose('sleep', 5600); } } },
  gappy: { name: 'Gappy', kind: 'pig', col: GP_COL, pose: GP_POSE, fps: { walk: 6, run: 11, stand: 1.3, sit: 1.5, oink: 4, root: 5, munch: 5, roll: 5, muddy: 9, sleep: .8, fright: 12 }, sp: [60, 270], order: ['wander', 'mud', 'root', 'zoom', 'wander', 'nap'],
    acts: {
      wander: async a => { await a.go(a.spot(), 0); await a.pose('oink', 1100); await a.pose('stand', 1100); },
      root: async a => { await a.pose('root', 2600); await a.pose('munch', 1400); await a.pose('oink', 800); },
      mud: async a => { const bx = a.away(); await a.pose('oink', 700); a.place(bx); await a.pose('stand', 600); await a.go([a.over(bx), a.y], 1); await a.pose('roll', 3000); await a.pose('muddy', 1900); a.drop(); await a.pose('sit', 1500); },
      zoom: async a => { for (let i = 0; i < 2; i++) await a.go([a.side(), a.spot()[1]], 1); await a.pose('sit', 1800); },
      nap: async a => { await a.pose('sit', 900); await a.pose('sleep', 5600); } }, prop: [GP_MUD, GP_MUDCOL] },
  beaky: { name: 'Beaky', kind: 'little blue penguin', col: BK_COL, pose: BK_POSE, fps: { walk: 7, run: 11, slide: 7, glide: 1, stand: 1.3, look: 1.6, flap: 9, call: 3, fish: 2, gulp: 2, preen: 2.5, sleep: .8, fright: 12 }, sp: [48, 190], home: 'slide', order: ['belly', 'wander', 'slide', 'fish', 'call', 'belly', 'nap'],
    acts: {
      wander: async a => { await a.go(a.spot(), 0); await a.pose('look', 1400); await a.pose('stand', 900); },
      /* a short run-up, then flop and slide right across the screen and back */
      slide: async a => { const s = a.side(), d = s > a.x ? 1 : -1; await a.go([a.keep(a.x + d * 70), a.y], 1); for (let i = 0; i < 2; i++) { await a.go([a.side(), a.spot()[1]], 1, 'slide', 430, 'cubic-bezier(.2,.5,.4,1)'); await a.pose('glide', 500); } await a.pose('flap', 1100); },
      /* round and round the screen on his tummy */
      belly: async a => { await a.pose('flap', 700); for (let i = 0; i < 4; i++) await a.go(i % 2 ? a.spot() : [a.side(), a.spot()[1]], 1, 'slide', 400, 'cubic-bezier(.3,.3,.5,1)'); await a.pose('glide', 1300); await a.pose('stand', 900); },
      fish: async a => { const bx = a.away(); await a.pose('look', 700); a.place(bx); await a.pose('call', 800); await a.go([a.beside(bx), a.y], 1, 'slide', 380, 'cubic-bezier(.2,.5,.4,1)'); a.drop(1); await a.pose('fish', 1500); await a.pose('gulp', 1100); await a.pose('flap', 900); },
      call: async a => { await a.pose('call', 1700); await a.pose('preen', 2000); }, nap: async a => { await a.pose('sleep', 5600); } }, prop: [BK_FISH, BK_FISHCOL] },
  snowflake: { name: 'Snowflake', kind: 'snowy tabby', col: SN_COL, pose: SN_POSE, fps: { walk: 6, run: 11, stand: 1.1, sit: 1.1, groom: 3, meow: 2, stalk: 5, pounce: 1, bat: 5, loaf: .8, sleep: .8, fright: 12 }, sp: [55, 340], order: ['wander', 'yarn', 'groom', 'wander', 'zoom', 'loaf', 'nap'],
    acts: {
      wander: async a => { await a.go(a.spot(), 0); await a.pose('meow', 1000); await a.pose('sit', 1600); },
      /* a ball of wool: watch it, creep up, pounce, and bat it about */
      yarn: async a => { const bx = a.away(); await a.pose('sit', 500); a.toss(bx); await a.pose('sit', 1400); await a.go([a.beside(bx) + (bx > a.x ? -120 : 120), a.y], 0, 'stalk', 60); a.face(bx); await a.pose('stalk', 1100); a.show('pounce'); await a.leap(a.beside(bx)); await a.pose('bat', 2200); a.drop(); await a.pose('sit', 1000); },
      groom: async a => { await a.pose('groom', 3200); await a.pose('sit', 900); },
      zoom: async a => { await a.pose('stalk', 900); for (let i = 0; i < 3; i++) await a.go([a.side(), a.spot()[1]], 1); await a.pose('sit', 1500); },
      loaf: async a => { await a.pose('loaf', 4200); }, nap: async a => { await a.pose('loaf', 1200); await a.pose('sleep', 5600); } }, prop: [SN_YARN, SN_YARNCOL] },
  /* tame: she comes to the pointer instead of running from it, and can be petted (love in playMake) */
  nexi: { name: 'Nexi', kind: 'black cat', tame: 1, still: ['stand', 'sit', 'beg', 'meow', 'groom', 'purr', 'nudge', 'roll', 'belly', 'knead', 'loaf', 'stretch', 'back', 'box', 'sly', 'sleep'], col: NX_COL, pose: NX_POSE,
    fps: { walk: 7, run: 12, stand: 1.1, sit: 1.1, stalk: 6, pounce: 1, bat: 6, beg: 3, meow: 2, groom: 3, purr: 3, nudge: 3, roll: 4, belly: 2, knead: 4, loaf: .7, stretch: 1, back: 2, box: 1, nibble: 5, sly: 1, sleep: .8, fright: 12 }, sp: [60, 380],
    order: ['stretch', 'attention', 'mug', 'hunt', 'attention', 'box', 'gift', 'zoom', 'attention', 'wool', 'groom', 'loaf', 'nap'],
    acts: {
      wander: async a => { await a.go(a.spot(), 0); await a.pose('sit', 1500); },
      stretch: async a => { await a.pose('stretch', 1800); await a.pose('groom', 1500); },
      /* over to the pointer to ask for a pat. Ignored: she asks again, rolls over, then sulks. A pat at any moment takes over (love) */
      attention: async a => { const p = a.mouse(); if (p) { const l = a.x + 60 < p[0]; await a.go([a.keep(p[0] + (l ? -190 : 70)), Math.max(60, Math.min(a.floor(), p[1] - 60))], 1); a.face(p[0]); } await a.pose('beg', 2600); await a.pose('roll', 2600); await a.pose('beg', 1700); await a.pose('back', 2200); await a.go(a.spot(), 0); },
      /* she hunts the pointer */
      hunt: async a => { let p = a.mouse(); if (!p) return a.go(a.spot(), 0); a.face(p[0]); await a.pose('stalk', 900); await a.go([a.keep(p[0] + (a.x < p[0] ? -260 : 150)), Math.max(60, Math.min(a.floor(), p[1] - 50))], 0, 'stalk', 110); p = a.mouse() || p; a.face(p[0]); await a.pose('stalk', 800); a.show('pounce'); await a.leap(a.keep(p[0] - 60)); await a.pose('bat', 1700); await a.pose('sly', 1300); },
      /* the mug, slowly, while looking at you */
      mug: async a => { a.use('mug'); const bx = a.away(); a.place(bx); await a.go([a.beside(bx), a.y], 0); a.face(bx); await a.pose('sly', 1400); await a.pose('bat', 700); await a.pose('sly', 1300); a.show('bat'); await a.shove(bx > a.x + 60 ? 1 : -1); await a.pose('sit', 1500); await a.go([a.side(), a.y], 1); },
      wool: async a => { a.use('wool'); const bx = a.away(); a.toss(bx); await a.pose('sit', 1500); await a.go([a.beside(bx) + (bx > a.x ? -120 : 120), a.y], 0, 'stalk', 80); a.face(bx); a.show('pounce'); await a.leap(a.beside(bx)); await a.pose('bat', 2200); a.drop(); await a.pose('sit', 900); },
      /* a toy mouse, laid at your feet */
      gift: async a => { await a.go([a.side(), a.y], 1); await a.wait(200); const p = a.mouse(), X = a.keep(p ? p[0] + (a.x < p[0] ? -200 : 80) : a.spot()[0]), Y = Math.max(60, Math.min(a.floor(), p ? p[1] - 40 : a.y)); await a.go([X, Y], 0); a.use('mouse'); a.place(a.x + (a.x < (p ? p[0] : 0) ? 150 : -10)); await a.pose('meow', 2200); await a.pose('beg', 2000); a.drop(); },
      box: async a => { await a.pose('box', 5200); await a.pose('stand', 600); },
      groom: async a => { await a.pose('groom', 3200); }, loaf: async a => { await a.pose('loaf', 3600); await a.pose('knead', 2600); },
      zoom: async a => { await a.pose('stalk', 700); for (let i = 0; i < 4; i++) await a.go([a.side(), a.spot()[1]], 1, 'run', 620); await a.pose('sly', 1400); },
      nap: async a => { await a.pose('stretch', 1300); await a.pose('sleep', 6000); } }, prop: NX_PROPS.wool, props: NX_PROPS }
};
const ppRects = (rows, col, ox) => rows.map((row, y) => { let r = ''; for (let x = 0; x < row.length;) { const c = row[x]; let e = x + 1; while (e < row.length && row[e] === c) e++; if (c !== '.') r += '<rect x="' + (x + (ox || 0)) + '" y="' + y + '" width="' + (e - x) + '" height="1" fill="' + (col[c] || c) + '"/>'; x = e; } return r; }).join('');
const ppCache = {};
function ppStrip(id, pose) {
  const k = id + pose; if (ppCache[k]) return ppCache[k]; const fr = PET_ART[id].pose[pose]();
  return ppCache[k] = { n: fr.length, top: Math.max(0, Math.min(...fr.map(g => g.findIndex(r => r.some(c => c !== '.'))))) / 58, svg: '<svg viewBox="0 0 ' + 72 * fr.length + ' 58" shape-rendering="crispEdges" style="width:' + fr.length * 100 + '%">' + fr.map((g, i) => ppRects(g, PET_ART[id].col, i * 72)).join('') + '</svg>' };
}

/* how long being caught takes: the frightened jump, then the dash home. Sanny asked (23 Dec) for a fright and a real run home instead of a quick fade,
   so this is about 0.9 seconds at most rather than the half second first planned. The click or key itself is never held up. */
const PET_MS = { fright: 260, dash: 620, dashMin: 300, speed: 1.9 };
/* the "!" over a caught pet */
const PET_BANG_SVG = '<svg viewBox="0 0 7 9" shape-rendering="crispEdges">' + (typeof ppRects === 'function' ? ppRects(['.KKKKK.', 'KWWRWWK', 'KWWRWWK', 'KWWRWWK', 'KWWWWWK', 'KWWRWWK', '.KKKKK.', '..KK...', '..K....'], { K: '#14110f', W: '#ffffff', R: '#e5484d' }) : '') + '</svg>';
/* the round button for each pet. Pip keeps his own (pipSVG in pl-pip.js). The others get the same life as Pip from pipLife() in pl-pip.js,
   in their own way: the pupils follow the pointer (.pip-eyes), they blink (.pip-shut), hovering shows a reaction (.pip-tongue: Yognose flicks
   his tongue, Nekky licks his eye, Ibby turns up with a chip, Vipex flicks his too), and after 90 quiet seconds they nap (.pet-nap: Yognose coils up, Nekky curls
   round his tail, Ibby sleeps on one leg). Each layer is only the cells that differ from the awake picture, so nothing has to be rubbed out. */
const PET_FACE = {
  yognose: { box: [6, 9, 52, 52], awake: () => ygCoil(0, 34, 17), shut: () => ygCoil(0, 34, 17, { shut: 1 }), perk: () => ygCoil(0, 34, 17, { tongue: 5 }), nap: () => YG_POSE.sleep()[0] },
  nekky: { box: [43, 21, 32, 32], awake: () => nkPose({ hy: -3, t: 5 }), shut: () => nkPose({ hy: -3, t: 5, x: { shut: 1 } }), perk: () => nkPose({ hy: -3, t: 5, x: { lick: 2 } }), nap: () => nkCurl(0) },
  ibby: { box: [33, 1, 34, 34], awake: () => ibDraw(IBU), shut: () => ibDraw(Object.assign({ shut: 1 }, IBU)), perk: () => ibDraw(Object.assign({ chip: 1 }, IBU)), nap: () => IB_POSE.sleep()[0] },
  vipex: { box: [7, 9, 52, 52], awake: () => vpCoil(34, 19), shut: () => vpCoil(34, 19, { shut: 1 }), perk: () => vpCoil(34, 19, { tongue: 5 }), nap: () => VP_POSE.sleep()[0] },
  gappy: { box: [35, 15, 32, 32], awake: () => gpDraw({}), shut: () => gpDraw({ shut: 1 }), perk: () => gpDraw({ open: 2 }), nap: () => GP_POSE.sleep()[0] },
  beaky: { box: [20, 4, 36, 36], awake: () => bkPen({}), shut: () => bkPen({ shut: 1 }), perk: () => bkPen({ open: 1 }), nap: () => BK_POSE.sleep()[0] },
  snowflake: { box: [31, 11, 34, 34], awake: () => snDraw({}), shut: () => snDraw({ shut: 1 }), perk: () => snDraw({ tongue: 1 }), nap: () => SN_POSE.sleep()[0] },
  nexi: { box: [31, 5, 34, 34], awake: () => nxDraw({}), shut: () => nxDraw({ shut: 1 }), perk: () => nxDraw({ tongue: 1 }), nap: () => NX_POSE.sleep()[0] }
};
/* the layers of one face, as grids ('.' = nothing). Pupils ('E') lift off the eye into their own layer, with the eye's own colour ('e') under them */
function petFaceParts(id) {
  const F = PET_FACE[id], A = F.awake(), S = F.shut(), K = F.perk(), N = F.nap(), blank = () => A.map(r => r.map(() => '.'));
  const base = A.map(r => r.slice()), eyes = blank(), shut = blank(), perk = blank();
  A.forEach((r, y) => r.forEach((c, x) => {
    if (c === 'E') { eyes[y][x] = 'E'; base[y][x] = 'e'; }
    if (S[y][x] !== c && S[y][x] !== '.') shut[y][x] = S[y][x];
    if (K[y][x] !== c && K[y][x] !== '.') perk[y][x] = K[y][x];
  }));
  /* the nap picture, scaled down if need be and set on the bottom middle of the button's box */
  let x0 = 99, y0 = 99, x1 = -1, y1 = -1; N.forEach((r, y) => r.forEach((c, x) => { if (c !== '.') { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }));
  const [bx, by, bw, bh] = F.box, w = x1 - x0 + 1, h = y1 - y0 + 1, k = Math.min(1, (bw - 2) / w, (bh - 2) / h);
  const fit = [bx + (bw - w * k) / 2 - x0 * k, by + bh - 1 - h * k - y0 * k, k];
  return { base, eyes, shut, perk, nap: N, fit };
}
const petFaceCache = {};
Object.keys(PET_FACE).forEach(id => {
  PET_ART[id].face = extra => {
    if (!petFaceCache[id]) {
      const P = petFaceParts(id), c = PET_ART[id].col, r = g => ppRects(g.map(row => row.join('')), c), f = P.fit.map(v => Math.round(v * 1000) / 1000);
      petFaceCache[id] = '<g class="pip-b"><g class="pet-awake">' + r(P.base) + '<g class="pip-eyes">' + r(P.eyes) + '</g><g class="pip-tongue">' + r(P.perk) + '</g><g class="pip-shut">' + r(P.shut) + '</g></g>' +
        '<g class="pet-nap" transform="translate(' + f[0] + ' ' + f[1] + ') scale(' + f[2] + ')">' + r(P.nap) + '</g></g>';
    }
    return '<svg class="pip pet-face pet-' + id + ' ' + (extra || '') + '" viewBox="' + PET_FACE[id].box.join(' ') + '" aria-hidden="true" focusable="false" shape-rendering="crispEdges">' + petFaceCache[id] + '</svg>';
  };
});
/* ---------- one pet out on the screen ----------
   From the preview, with two changes: the screen is the layer's size (the page is zoomed, so the layer is sized in page pixels and the button's
   place is divided by bodyZoom()), and the engine below can send the pet for a nap (rest) and wake it again (wake).
   Movement is transform only, with the Web Animations API. stop(fast, done): fast = gone at once; otherwise it runs back into the button. */
function playMake(layer, btn, id, o) {
  const P = PET_ART[id], W = () => o.size()[0], H = () => o.size()[1], z = () => o.size()[2];
  layer.innerHTML = '<div class="pet-prop"></div><div class="pet-me"><div class="pet-face"></div><i class="pet-z">z</i><span class="pet-bang">' + PET_BANG_SVG + '</span>' + (P.tame ? '<b class="pet-hit"></b>' : '') + '</div>';
  const dog = layer.querySelector('.pet-me'), face = layer.querySelector('.pet-face'), ball = layer.querySelector('.pet-prop'), px = innerWidth <= 760 ? 1.5 : o.visit ? 1.75 : 2.5, w = 72 * px, h = 58 * px;
  dog.style.width = w + 'px'; dog.style.height = h + 'px'; let bw = 0, bh = 0;
const useProp = q => { bw = q[0][0].length * px; bh = q[0].length * px; ball.innerHTML = '<svg viewBox="0 0 ' + q[0][0].length + ' ' + q[0].length + '" shape-rendering="crispEdges">' + ppRects(q[0], q[1]) + '</svg>'; ball.style.width = bw + 'px'; ball.style.height = bh + 'px'; };
  if (P.prop) useProp(P.prop); ball.style.opacity = '0';
  let said = null, sayT = 0, dead = false, mode = 'play', napping = false, scared = false, fleeing = false, pat = false, loving = false, more = 0, rub = 0, lastPat = 0, seat = null, up = false, an = null, ban = null, fan = null, tm = 0, rej = null, wakeUp = null;
  const stopErr = { stop: 1 }, restErr = { rest: 1 }, spookErr = { spook: 1 }, patErr = { pat: 1 }, why = () => dead ? stopErr : scared ? spookErr : pat && !loving ? patErr : restErr;
  const at = (X, Y, s) => 'translate(' + Math.round(X) + 'px,' + Math.round(Y) + 'px)' + (s == null ? '' : ' scale(' + s + ')');
  const home = () => { const r = btn.getBoundingClientRect(), k = z(); return [(r.left + r.width / 2) / k - w / 2, (r.top + r.height / 2) / k - h / 2]; };
  const live = () => { if (dead) throw stopErr; if (scared && !fleeing) throw spookErr; if (pat && !loving) throw patErr; if (mode === 'rest' && !napping) throw restErr; };
  const move = async (k, opt) => { an = dog.animate(k, Object.assign({ fill: 'forwards' }, opt)); try { await an.finished; } catch (e) { throw why(); } live(); };
  const a = {
    x: 0, y: 0, W, H, mouse: () => o.ptr && o.ptr(),
    wait: ms => new Promise((r, j) => { rej = j; tm = setTimeout(() => { tm = 0; rej = null; r(); }, ms); }),
    /* the noise and words of a pose (PET_OUTSAY); a new pose, or being caught, clears them */
    say(p) {
      clearTimeout(sayT); sayT = 0; if (said) said.remove(); said = null; prQuiet(true); const m = p && PET_OUTSAY[id][p]; if (!m) return;
      if (m[0]) prNoise(m[0]); const words = Array.isArray(m[1]) ? m[1][Math.floor(Math.random() * m[1].length)] : m[1]; if (!words) return;
      said = document.createElement('div'); said.className = 'pr-say'; said.textContent = words; dog.appendChild(said); const sw = said.offsetWidth || 0;
      said.style.left = prIn(a.x + (w - sw) / 2, 4, W() - sw - 4) - a.x + 'px'; said.style.bottom = (1 - ppStrip(id, p).top) * h + 4 + 'px'; sayT = setTimeout(() => { if (said) said.remove(); said = null; sayT = 0; }, PR_MS.outSay);
    },
    show(p, quick) { prTry(() => a.say(p)); const s = ppStrip(id, p); face.innerHTML = s.svg; dog.classList.toggle('zz', p === 'sleep'); if (P.tame) dog.classList.toggle('pet-still', P.still.includes(p)); if (fan) fan.cancel(); fan = null; if (s.n > 1) fan = face.firstChild.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-100%)' }], { duration: s.n / P.fps[p] * 1000 / (quick || 1), iterations: Infinity, easing: 'steps(' + s.n + ')' }); },
    async pose(p, ms) { live(); a.show(p); await a.wait(ms); live(); },
    face(X) { face.style.transform = X < a.x + w / 2 ? 'scaleX(-1)' : ''; },
    async go(t, fast, p, sp, ease) { live(); const d = Math.hypot(t[0] - a.x, t[1] - a.y); if (d < 6) return; a.show(p || (fast ? 'run' : 'walk')); face.style.transform = t[0] < a.x ? 'scaleX(-1)' : ''; await move([{ transform: at(a.x, a.y) }, { transform: at(t[0], t[1]) }], { duration: d / (sp || P.sp[fast ? 1 : 0]) * 1000, easing: ease || 'linear' }); a.x = t[0]; a.y = t[1]; },
    async leap(X) { const x0 = a.x; await move([{ transform: at(x0, a.y) }, { transform: at((x0 + X) / 2, a.y - 46), offset: .5 }, { transform: at(X, a.y) }], { duration: 380 }); a.x = X; },
    jump(t) { a.x = t[0]; a.y = t[1]; if (an) an.cancel(); an = dog.animate([{ transform: at(a.x, a.y) }, { transform: at(a.x, a.y) }], { duration: 1, fill: 'forwards' }); },
    hide(on) { face.style.visibility = on ? 'hidden' : ''; },
    /* where to go next. While someone is working it is often along the bottom of the screen (always while they type), and well away from the pointer */
    spot() {
      const one = () => [16 + Math.random() * Math.max(1, W() - w - 32), o.visit && (o.typing() || Math.random() < .4) ? H() - h - 8 - Math.random() * 30 : 60 + Math.random() * Math.max(1, H() - h - 76)];
      if (!o.visit) return one(); let best = one(), far = -1; for (let i = 0; i < 6; i++) { const s = one(), d = a.gap(s[0], s[1]); if (d > 260) return s; if (d > far) { far = d; best = s; } } return best;
    },
    floor: () => H() - h - 8,
    /* how far the pointer is from the middle of the pet, if the pet were at X, Y */
    gap(X, Y) { const p = o.ptr && o.ptr(); return p ? Math.hypot(p[0] - X - w / 2, p[1] - Y - h / 2) : 9999; },
    side: () => a.x > W() / 2 - w / 2 ? 20 : Math.max(20, W() - w - 20),
    away: () => { const c = a.x + w / 2, l = c > W() / 2; return Math.max(40, Math.min(W() - 40, c + (l ? -1 : 1) * (240 + Math.random() * W() * .28))); },
    beside: bx => Math.max(4, Math.min(W() - w - 4, bx > a.x + w / 2 ? bx - w + 22 : bx - 22)),
    keep: X => Math.max(4, Math.min(W() - w - 4, X)), over: bx => a.keep(bx - w / 2),   /* kept on the screen; standing right on top of something */
    toss(bx, bug) { const x0 = bug ? bx + (bx > a.x ? 160 : -160) : a.x + w / 2, gy = a.y + h - bh - 3 * px, K = []; for (let t = 0; t <= 30; t++) { const q = t / 30, u = bug ? Math.abs(Math.sin(q * 3 * Math.PI)) * 34 : q < .5 ? Math.sin(q * 2 * Math.PI) * 120 : q < .8 ? Math.sin((q - .5) / .3 * Math.PI) * 46 : Math.sin((q - .8) / .2 * Math.PI) * 16; K.push({ transform: at(x0 + (bx - x0) * q - bw / 2, gy - u) + (bug ? '' : ' rotate(' + Math.round(q * 4) * 90 + 'deg)'), opacity: 1 }); } if (ban) ban.cancel(); ban = ball.animate(K, { duration: bug ? 1400 : 1300, fill: 'forwards' }); prTry(() => prNoise(bug ? 'cricket' : 'bounce')); },
    /* another prop (P.props), and a prop pushed along until it falls */
    use(k) { if (ban) ban.cancel(); ban = null; ball.style.transform = ''; useProp(P.props[k]); },
    async shove(d) { const m = getComputedStyle(ball).transform, b0 = m === 'none' ? '' : m; if (ban) ban.cancel(); ban = ball.animate([{ transform: b0, opacity: 1 }, { transform: 'translate(' + d * 46 + 'px,0) ' + b0, opacity: 1, offset: .45, easing: 'ease-in' }, { transform: 'translate(' + d * 78 + 'px,150px) ' + b0 + ' rotate(' + d * 200 + 'deg)', opacity: 0 }], { duration: 1100, fill: 'forwards' }); await a.wait(700); prTry(() => prNoise('bin')); await a.wait(400); live(); },
    place(bx) { const X = bx - bw / 2, Y = a.y + h - bh - 2 * px; if (ban) ban.cancel(); ban = ball.animate([{ transform: at(X, Y - 26), opacity: 0 }, { transform: at(X, Y), opacity: 1 }], { duration: 260, fill: 'forwards', easing: 'cubic-bezier(.3,0,.3,1)' }); },
    drop(now) { if (ban) { const m = getComputedStyle(ball).transform; ban.cancel(); ball.style.transform = m; ban = ball.animate([{ opacity: now ? 0 : 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }); } }
  };
  /* the pointer came too close while someone is working: a jump with a "!", then off to a far corner, and it carries on mucking around */
  const flee = async () => {
    fleeing = true; a.hide(false); a.drop(1); a.show('fright'); dog.classList.add('pet-caught'); prTry(() => prNoise(PET_YELP[id]));
    try {
      await move([{ transform: at(a.x, a.y) }, { transform: at(a.x, a.y - 16), offset: .35 }, { transform: at(a.x, a.y) }], { duration: PET_MS.fright, easing: 'cubic-bezier(.2,.8,.4,1)' });
      dog.classList.remove('pet-caught'); await a.go(a.spot(), 1, P.home || 'run', P.sp[1] * 1.3); await a.pose('stand', 500);
    } finally { dog.classList.remove('pet-caught'); fleeing = scared = false; }
  };
  /* petted (tame pets only): what she was doing stops, and she enjoys it for as long as it goes on. Too much and she nibbles, then tears off */
  const hearts = () => { for (let i = 0; i < 3; i++) { const h = document.createElement('i'); h.className = 'pr-heart'; h.textContent = '♥'; h.style.left = 25 + Math.random() * 50 + '%'; h.style.top = 5 + Math.random() * 25 + '%'; h.style.animationDelay = i * .12 + 's'; h.style.pointerEvents = 'none'; dog.appendChild(h); setTimeout(() => h.remove(), 1500); } };
  const love = async () => {
    loving = true; a.hide(false); a.drop(1); let i = 0, asked = false; const likes = ['nudge', 'belly', 'knead', 'roll', 'purr'];
    try {
      do {
        more = 0; hearts(); if (o.stay) o.stay();
        if (i >= 7) { await a.pose('nibble', 1300); for (let k = 0; k < 2; k++) await a.go([a.side(), a.spot()[1]], 1, 'run', 620); await a.pose('sly', 1300); return; }
        await a.pose(i ? likes[(i - 1) % likes.length] : 'purr', 1700); i++; asked = false;
        if (!more) { asked = true; await a.pose('beg', 2200); }   /* you stopped? */
      } while (more);
      if (asked) await a.pose('sit', 900);
    } finally { loving = pat = false; more = 0; }
  };
  const patted = () => {
    if (dead || !up || o.reduce || scared || napping) return; lastPat = playNow(); if (loving) { if (!more) hearts(); more++; return; } if (pat) return;
    pat = true; const r = dog.getBoundingClientRect(), k = z(); a.x = r.left / k; a.y = r.top / k; clearTimeout(tm); tm = 0; const j = rej; rej = null; if (an) an.cancel(); a.jump([a.x, a.y]); if (j) j(patErr);
  };
  if (P.tame) layer.querySelector('.pet-hit').addEventListener('click', e => { if (e.isTrusted !== false) prTry(patted); });
  /* the nap between plays: back beside the button, asleep, until wake() */
  const nap = async () => {
    napping = true; a.hide(false); a.drop(1); const [hx, hy] = home(), x1 = Math.max(8, hx - w * .8), y1 = Math.min(H() - h - 8, hy);
    if (Math.hypot(x1 - a.x, y1 - a.y) > 6) await a.go([x1, y1], 0);
    if (mode === 'rest') { a.show('sleep'); await new Promise((r, j) => { wakeUp = r; rej = j; }); }
    wakeUp = null; rej = null; napping = false; live();
  };
  (async () => {
    [a.x, a.y] = home(); btn.classList.add('pet-out');
    if (o.reduce) { a.x = Math.max(8, a.x - w * .75); a.y = Math.min(H() - h - 8, a.y); dog.style.transform = at(a.x, a.y); a.show('sleep'); if (fan) fan.cancel(); fan = null; return; }   /* asleep and still */
    try {
      a.show('stand'); const x1 = Math.max(16, a.x - w * .8), y1 = Math.min(H() - h - 12, a.y);
      await move([{ transform: at(a.x, a.y, .35), opacity: 0 }, { transform: at((a.x + x1) / 2, y1 - 60, .8), opacity: 1, offset: .55 }, { transform: at(x1, y1, 1), opacity: 1 }], { duration: 620, easing: 'cubic-bezier(.2,.7,.2,1)' });
      a.x = x1; a.y = y1; await a.wait(700); live();
      const order = o.visit ? PET_ROAM[id] : P.order, first = o.visit ? Math.floor(Math.random() * order.length) : 0;
      up = true; for (let i = first; ; i++) { try { await (P.acts[order[i % order.length]] || PET_ROAM.acts[order[i % order.length]])(a); } catch (e) { if (e === spookErr) await flee(); else if (e === patErr) { try { await love(); } catch (x) { if (x === restErr) await nap(); else if (x !== patErr) throw x; } } else if (e === restErr) await nap(); else throw e; } }
    } catch (e) { if (e !== stopErr && e !== restErr) o.fail(e); }
  })();
  return {
    rest() { if (dead || o.reduce || mode === 'rest') return; mode = 'rest'; if (napping) return; clearTimeout(tm); tm = 0; if (an) an.cancel(); if (rej) { const j = rej; rej = null; j(restErr); } },
    /* the pointer moved: X, Y in page pixels */
    near() {
      if (dead || !up || scared || o.reduce) return;
      if (P.tame) {   /* she stays. The pointer moving over her is a stroke */
        const q = o.ptr && o.ptr(), g = dog.getBoundingClientRect(), s = z(); if (!q) return; const on = q[0] > g.left / s && q[0] < g.right / s && q[1] > g.top / s && q[1] < g.bottom / s;
        if (on && seat) rub += Math.min(60, Math.hypot(q[0] - seat[0], q[1] - seat[1])); else if (!on) rub = 0; seat = on ? q : null;
        if (rub > 110 && playNow() - lastPat > 500) { rub = 0; patted(); } return;
      }
      const r = dog.getBoundingClientRect(), k = z(), X = r.left / k, Y = r.top / k; if (a.gap(X, Y) > w * .75) return;
      scared = true; a.x = X; a.y = Y; clearTimeout(tm); tm = 0; const j = rej; rej = null; if (an) an.cancel(); if (j) j(spookErr);
    },
    wake() { if (dead || mode === 'play') return; mode = 'play'; if (wakeUp) wakeUp(); },
    stop(fast, done) {
      if (dead) return; dead = true; clearTimeout(tm); tm = 0; const r = dog.getBoundingClientRect(), k = z(), [hx, hy] = home(), rx = r.left / k, ry = r.top / k;
      if (an) an.cancel(); if (ban) ban.cancel(); ball.remove(); if (rej) { const j = rej; rej = null; j(stopErr); }
      let ended = false; const end = () => { if (ended) return; ended = true; prTry(() => a.say()); if (fan) fan.cancel(); fan = null; btn.classList.remove('pet-out'); if (done) done(); };
      if (fast || o.reduce) return end();
      /* caught: a frightened jump on the spot with a "!" (PET_MS.fright), then a dash home in its own way of moving (PET_MS.dash at most) */
      const calm = fast === null; a.hide(false); a.show(calm ? P.home || 'run' : 'fright'); if (!calm) dog.classList.add('pet-caught');   /* null: the visit is over, so it just trots home */ face.style.transform = hx < rx ? 'scaleX(-1)' : '';
      an = dog.animate([{ transform: at(rx, ry) }, { transform: at(rx, ry - (calm ? 0 : 16)), offset: .35 }, { transform: at(rx, ry) }], { duration: calm ? 1 : PET_MS.fright, fill: 'forwards', easing: 'cubic-bezier(.2,.8,.4,1)' });
      an.finished.then(() => {
        if (ended) return; dog.classList.remove('pet-caught'); a.show(P.home || 'run', 1.8);
        const d = Math.hypot(hx - rx, hy - ry), ms = Math.max(PET_MS.dashMin, Math.min(PET_MS.dash, d / PET_MS.speed));
        an = dog.animate([{ transform: at(rx, ry, 1), opacity: 1 }, { transform: at(rx + (hx - rx) * .85, ry + (hy - ry) * .85, 1), opacity: 1, offset: .82 }, { transform: at(hx, hy, .4), opacity: .1 }], { duration: ms, fill: 'forwards' });
        an.finished.then(end, end);
      }, end);
    }
  };
}

/* what they get up to while someone is working (visits). The named moves are theirs above; these are extra, for all of them */
const PET_ROAM = {
  pip: ['patrol', 'fetch', 'wander', 'zoom', 'chase', 'visit', 'wander'], yognose: ['patrol', 'burrow', 'wander', 'visit', 'drama', 'wander', 'coil'],
  nekky: ['patrol', 'hunt', 'wander', 'wave', 'visit', 'lick', 'hunt'], ibby: ['patrol', 'bin', 'fly', 'wander', 'visit', 'bin', 'preen'],
  vipex: ['wander', 'perch', 'ambush', 'patrol', 'dangle', 'visit', 'ambush'],
  gappy: ['patrol', 'mud', 'wander', 'root', 'visit', 'zoom', 'wander'], beaky: ['slide', 'belly', 'wander', 'fish', 'slide', 'visit', 'belly'],
  snowflake: ['patrol', 'yarn', 'wander', 'groom', 'visit', 'zoom', 'loaf'],
  nexi: ['attention', 'mug', 'hunt', 'attention', 'box', 'gift', 'attention', 'zoom', 'wool', 'attention', 'loaf', 'stretch'],
  acts: {
    /* along the bottom of the screen, there and back */
    patrol: async a => { const y = a.floor(); await a.go([a.side(), y], 0); await a.go([a.side(), y], 1); await a.pose('stand', 900); },
    /* over to the pointer to see what is going on, stopping short, a look, then away */
    visit: async a => { const p = a.mouse(); if (!p) return a.go(a.spot(), 0); const l = a.x + 60 < p[0], X = Math.max(8, Math.min(a.W() - 140, p[0] + (l ? -300 : 180))), Y = Math.max(60, Math.min(a.H() - 110, p[1] - 40)); await a.go([X, Y], 1); a.face(p[0]); await a.pose('stand', 1600); await a.go(a.spot(), 0); }
  }
};
const PET_YELP = { pip: 'yip', yognose: 'hiss', nekky: 'chirp', ibby: 'honk', vipex: 'spit', gappy: 'squeal', beaky: 'bray', snowflake: 'hiss', nexi: 'mew' };

/* ---------- the pets react ----------
   Pointing at the helper button (mouse or pen) brings the chosen pet up over it for a trick with a speech bubble; the same happens over a pet card in
   My view. Now and then it mutters by itself. Words, tricks and noises are from Sanny's approved preview (23 Dec 2026).
   One pet or bubble at a time (PR.pop), in a layer of its own (#petPop) that never takes a click. Anything that covers the page takes it away. */
YG_POSE.faint = () => { const r = YG_POSE.roll(), d = YG_POSE.dead(); return [r[0], r[1], r[2], d[0], d[1], d[0], d[1], d[0], d[1]]; };
PET_ART.yognose.fps.faint = 3.3;   /* one full run is just longer than the trick, so he does not get up again at the end */
IB_POSE.flap = () => [1, .4, -.9, .1].map((w, i) => ibDraw({ hx: 49, hy: 12, a: -.2, wing: w, b: i === 2 ? 1 : 0, legs: [[3, 0, 0, 0], [-1, 0, 0, 0]] }));
PET_ART.ibby.fps.flap = 10;
/* [pose, what it says, noise, how long, extra movement] */
const PET_TRICKS = {
  pip: [['stand', 'Woof! Woof!', 'woof', 1300, 'hop'], ['chase', 'Got my tail… nope', 'growl', 1700], ['sit', 'Awoooo!', 'howl', 1600, 'tilt'], ['bow', 'Play? Play?', 'pant', 1600, 'wag']],
  yognose: [['hiss', 'Hissssss!', 'hiss', 1700, 'swell'], ['faint', '*dies dramatically*', 'faint', 2700], ['coil', 'thlp thlp', 'flick', 1500], ['pop', 'Boop!', 'dig', 1700, 'hop']],
  nekky: [['lick', 'mlem', 'mlem', 1500], ['wiggle', 'Wiggle wiggle…', 'rattle', 1500], ['munch', 'crunch crunch', 'crunch', 1400], ['wave', 'chirp! chirp!', 'chirp', 1500, 'hop']],
  ibby: [['chip', 'My chip!', 'crunch', 1800], ['look', 'HONK! HONK!', 'honk', 1200, 'hop'], ['flap', 'flap flap flap', 'flap', 1500, 'rise'], ['preen', 'So pretty', 'flick', 1700]],
  vipex: [['dangle', 'Just hanging out', 'flick', 1800], ['buzz', '*shakes tail*', 'rustle', 1500], ['strike', 'Snap!', 'snap', 1300, 'hop'], ['perch', 'I am a leaf', 'flick', 1900]],
  gappy: [['oink', 'Oink! Oink!', 'oink', 1400, 'hop'], ['roll', 'Mud! Glorious mud!', 'oink', 1900], ['munch', 'nom nom nom', 'crunch', 1500], ['sit', 'Belly rub?', 'oink', 1600, 'wag']],
  beaky: [['slide', 'Wheeeee!', 'slip', 1600], ['flap', 'flap flap flap', 'flap', 1500, 'hop'], ['fish', 'Fish!', 'crunch', 1600], ['call', 'Waaark!', 'bray', 1500]],
  snowflake: [['meow', 'Meow!', 'meow', 1300], ['groom', 'I woke up like this', 'mlem', 1800], ['loaf', 'purrrrr', 'purr', 1900], ['bat', 'Boop! Boop!', 'mew', 1500]],
  nexi: [['beg', 'Pet me. Now.', 'mew', 1700], ['roll', 'Look at my tummy!', 'purr', 1900], ['box', 'If I fits, I sits', 'rustle', 1800], ['sly', 'That mug looks lonely…', 'mew', 1700]]
};
/* the odd noise by themselves, the thank-you when picked, and what five fast clicks get */
const PET_MUTTER = { pip: [['woof', 'Woof?'], ['pant', 'heh heh heh']], yognose: [['flick', 'thlp'], ['hiss', 'hsss?']], nekky: [['chirp', 'chirp?'], ['mlem', 'mlem']], ibby: [['honk', 'honk?'], ['bin', '*smells chips*']], vipex: [['flick', 'thlp thlp'], ['spit', 'sss?']], gappy: [['oink', 'oink?'], ['oink', '*sniff sniff*']], beaky: [['bray', 'waark?'], ['slip', '*looks for ice*']], snowflake: [['mew', 'mew?'], ['purr', 'prrrp']], nexi: [['mew', 'Hello? I’m right here'], ['meow', 'Attention please']] };
const PET_PETTED = { pip: ['pant', 'Good boy? Good boy!', 'sit'], yognose: ['flick', 'Ssso nice', 'coil'], nekky: ['chirp', 'Happy chirp!', 'look'], ibby: ['honk', 'Got any chips?', 'look'], vipex: ['flick', 'Sssweet', 'coil'], gappy: ['oink', 'Happy oink!', 'sit'], beaky: ['bray', 'Got any fish?', 'flap'], snowflake: ['purr', 'Purrrfect', 'loaf'], nexi: ['purr', 'Finally. Keep going', 'purr'] };
const PET_POKED = { pip: ['howl', 'OK OK, I’m up!', 'chase'], yognose: ['faint', 'That’s it. I’m dead.', 'faint'], nekky: ['rattle', 'Hey! Mind the tail!', 'wiggle'], ibby: ['honk', 'HONK! Personal space!', 'flap'], vipex: ['spit', 'Back off, buddy!', 'buzz'], gappy: ['squeal', 'Wee wee wee!', 'muddy'], beaky: ['bray', 'Mind the feathers!', 'flap'], snowflake: ['hiss', 'It’s all fluff!', 'fright'], nexi: ['mew', 'Nibble!', 'nibble'] };
/* while out playing: the noise and words that go with a pose */
const PET_OUTSAY = {
  pip: { bow: ['woof', 'Woof!'], chase: ['growl', 'Grrr'], sleep: ['snore', 'zzz'] }, yognose: { hiss: ['hiss', 'Hissss!'], dead: ['faint', '*dies*'], dig: ['dig', 'dig dig dig'], pop: ['flick', 'Boop!'] },
  nekky: { munch: ['crunch', 'crunch'], lick: ['mlem', 'mlem'], wiggle: ['rattle', 'wiggle…'], wave: ['chirp', 'chirp!'] }, ibby: { rummage: ['bin', 'rustle rustle'], chip: ['crunch', 'CHIP!'], fly: ['flap', ''], look: ['honk', 'HONK!'] },
  vipex: { buzz: ['rustle', '*shakes tail*'], strike: ['snap', 'Snap!'], perch: ['flick', '*is a leaf*'], dangle: ['flick', 'Just hanging out'] },
  gappy: { oink: ['oink', 'Oink!'], roll: ['dig', 'Mud!'], munch: ['crunch', 'nom nom'], root: ['dig', 'sniff sniff'], sleep: ['snore', 'zzz'] }, beaky: { slide: ['slip', ''], flap: ['flap', ''], call: ['bray', 'Waaark!'], fish: ['crunch', 'Fish!'] },
  snowflake: { meow: ['meow', 'Meow!'], groom: ['mlem', 'mlem'], bat: ['mew', 'boop'], loaf: ['purr', 'purrrr'] },
  nexi: { beg: ['mew', ['Pet me!', 'Hello? Pets please', 'You have a free hand…', 'One more?', 'Don’t stop', 'Work can wait']], roll: ['mew', ['Look at my tummy!', 'Rub here please', 'I’m so cute right now']], belly: ['purr', ['purrrrrr', 'right there', 'best human']], purr: ['purr', ['purrrr', 'Mmm, yes', 'Finally!']], nudge: ['purr', ['*headbutt*', 'mine', 'more']],
    knead: ['purr', ['making biscuits', 'squish squish']], back: ['', ['Hmph.', 'Fine. Ignore me.', '*not talking to you*']], bat: ['', ['Got it!', 'Boop!', 'Mine!']], sly: ['', ['Oops?', 'It was like that', 'You saw nothing']], nibble: ['mew', 'Nibble!'], box: ['rustle', ['If I fits, I sits', 'My box']], meow: ['meow', ['For you!', 'Meow!']], groom: ['mlem', 'mlem'], stretch: ['mew', ['Big stretch', 'Streeetch']], loaf: ['', ['loaf mode', '*judging you*']] }
};
const PR_MS = { hover: 150, gap: 500, watch: 200, say: 2400, outSay: 1500, pokes: 2500, poked: 2400, petted: 1300, mutMin: 900000, mutMax: 1200000, active: 120000, wake: 250, hello: 1200, owed: 10000 };
const PR_UP = { hop: .09, swell: .09, rise: .28 };   /* how far each extra movement goes up, as a part of the pet's height, so it stays on screen and off its bubble */
const PR_STILL = { faint: 3, lick: 2 };   /* reduced motion: the frame that shows the trick, when it is not the first */
const PR = { pop: null, over: null, ht: 0, t: 0, w: 0, mt: 0, due: 0, seen: 0, last: {}, clicks: [], owed: 0, run: 0, by: '', ctx: null, out: null, src: [], tok: null };
/* an extra must never break Yatra: whatever goes wrong here takes the pet away and is only noted */
function prTry(f) { try { return f(); } catch (e) { try { console.warn('[pets] react', e); prStop(); } catch (x) { } } }
const prTimer = (f, ms) => setTimeout(() => prTry(f), ms);
const prStillOnly = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

/* noises: real recordings, one small file each in pet-sounds (all CC0, see the README there), fetched only once this person has switched noises on in My view.
   If a file cannot load, the simple noise made in the browser further down (PET_NOISE) plays instead. */
function petSoundOn() { return typeof VW !== 'undefined' && VW.d.petsound === 'on'; }
function prTone(t, f0, f1, d, type, v, lp) { const c = PR.ctx, o = c.createOscillator(), g = c.createGain(), l = c.createBiquadFilter(), n = c.currentTime + t; o.type = type; l.type = 'lowpass'; l.frequency.value = lp || 6000; o.frequency.setValueAtTime(f0, n); o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), n + d); g.gain.setValueAtTime(.0001, n); g.gain.exponentialRampToValueAtTime(v, n + Math.min(.02, d / 3)); g.gain.exponentialRampToValueAtTime(.0001, n + d); o.connect(l); l.connect(g); g.connect(PR.out); o.start(n); o.stop(n + d + .02); PR.src.push(o); }
function prAir(t, d, freq, q, v, type) { const c = PR.ctx, len = Math.ceil(c.sampleRate * d), b = c.createBuffer(1, len, c.sampleRate), x = b.getChannelData(0), n = c.currentTime + t; for (let i = 0; i < len; i++) x[i] = Math.random() * 2 - 1; const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; f.type = type || 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.setValueAtTime(.0001, n); g.gain.exponentialRampToValueAtTime(v, n + d * .2); g.gain.exponentialRampToValueAtTime(.0001, n + d); s.connect(f); f.connect(g); g.connect(PR.out); s.start(n); PR.src.push(s); }
const PET_NOISE = {
  woof: () => [0, .24].forEach(t => { prTone(t, 330, 130, .13, 'sawtooth', .16, 1300); prAir(t, .09, 700, 1, .12); }),
  pant: () => [0, .2, .4, .6, .8].forEach(t => prAir(t, .13, 1500, .8, .05)),
  growl: () => { for (let i = 0; i < 9; i++) prTone(i * .06, 105, 92, .06, 'sawtooth', .09, 500); },
  howl: () => { prTone(0, 260, 520, .45, 'triangle', .12); prTone(.42, 520, 390, .8, 'triangle', .12); },
  hiss: () => prAir(0, 1.1, 5200, .6, .12, 'highpass'),
  spit: () => prAir(0, .4, 6200, .6, .11, 'highpass'),
  snap: () => { prAir(0, .16, 6200, .6, .08, 'highpass'); prAir(.17, .04, 2200, 1, .2); },
  rustle: () => [0, .13, .3, .42, .6, .8].forEach(t => prAir(t, .12, 3000, .5, .035)),
  flick: () => [0, .14].forEach(t => prAir(t, .06, 3800, 3, .1)),
  faint: () => { prTone(0, 900, 180, .6, 'triangle', .1); prTone(.62, 95, 55, .16, 'sine', .3); },
  dig: () => [0, .16, .32, .48].forEach(t => prAir(t, .12, 900, .7, .1)),
  chirp: () => [0, .13, .26, .5].forEach(t => prTone(t, 1500, 2300, .06, 'square', .035)),
  mlem: () => { prTone(0, 420, 900, .09, 'sine', .13); prTone(.1, 900, 380, .12, 'sine', .1); },
  crunch: () => [0, .2, .4].forEach(t => { prAir(t, .07, 2600, 1, .16); prAir(t + .05, .05, 1500, 1, .1); }),
  rattle: () => { for (let i = 0; i < 10; i++) prAir(i * .07, .03, 4200, 4, .08); },
  honk: () => [0, .3].forEach(t => { prTone(t, 235, 185, .24, 'sawtooth', .13, 900); prTone(t, 352, 278, .24, 'square', .04, 1400); }),
  flap: () => [0, .15, .3, .45, .6].forEach(t => prAir(t, .11, 420, .7, .2)),
  bin: () => { prTone(0, 180, 120, .1, 'square', .06, 700); [.15, .32, .5].forEach(t => prAir(t, .1, 3200, 1, .09)); },
  oink: () => [0, .26].forEach(t => { for (let i = 0; i < 4; i++) prTone(t + i * .04, 150 + i * 22, 120 + i * 18, .045, 'sawtooth', .13, 900); prAir(t, .15, 620, 1.4, .1); }),
  squeal: () => { prTone(0, 700, 1500, .16, 'sawtooth', .07, 2600); prTone(.16, 1500, 850, .24, 'sawtooth', .07, 2600); },
  bray: () => [[0, 300, 420, .16], [.2, 320, 560, .3], [.54, 480, 260, .26]].forEach(q => { prTone(q[0], q[1], q[2], q[3], 'sawtooth', .1, 1500); prTone(q[0], q[1] * 1.5, q[2] * 1.5, q[3], 'square', .03, 1800); }),
  slip: () => { prAir(0, .7, 2600, .5, .07); prTone(0, 1100, 420, .55, 'sine', .035); },
  meow: () => { prTone(0, 520, 900, .18, 'sawtooth', .08, 2200); prTone(.18, 900, 480, .36, 'sawtooth', .08, 2000); },
  mew: () => { prTone(0, 700, 1100, .14, 'triangle', .1); prTone(.14, 1100, 720, .22, 'triangle', .1); },
  purr: () => { for (let i = 0; i < 26; i++) prTone(i * .045, 70, 55, .04, 'sawtooth', .08, 320); }
};
const PET_SND = { v: 1, buf: {}, load: {} };
['yip', 'snore', 'bounce', 'cricket'].forEach(k => { PET_NOISE[k] = () => { }; });   /* only as recordings */
/* the recording, or null. Asked for once; a failed one is not asked for again on this page */
function prLoad(k) {
  return PET_SND.load[k] = PET_SND.load[k] || (async () => { try { const r = await fetch('pet-sounds/' + k + '.mp3?v=' + PET_SND.v); if (!r.ok) return null; const raw = await r.arrayBuffer(); return PET_SND.buf[k] = await PR.ctx.decodeAudioData(raw); } catch (e) { return null; } })();
}
/* the chosen pet's noises, ahead of time, so the first one is not late */
function prLoadPet() {
  if (!petSoundOn() || !PR.ctx || !PR.ctx.decodeAudioData || typeof fetch !== 'function') return; const id = petPick().id, s = new Set([PET_YELP[id], PET_PETTED[id][0], PET_POKED[id][0]]);
  PET_TRICKS[id].forEach(t => s.add(t[2])); PET_MUTTER[id].forEach(m => s.add(m[0])); Object.values(PET_OUTSAY[id]).forEach(m => m[0] && s.add(m[0])); if (id === 'pip' || id === 'snowflake' || id === 'nexi') s.add('bounce'); if (id === 'nexi') s.add('bin'); if (id === 'nekky') s.add('cricket');
  s.forEach(k => { prLoad(k); });
}
function prPlay(k) {
  const b = PET_SND.buf[k]; if (!b) return PET_NOISE[k]();
  const s = PR.ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = .95 + Math.random() * .1; s.connect(PR.out); s.start(); PR.src.push(s);   /* never quite the same twice */
}
/* stop the noise that is playing. rest: nothing follows straight away, so the browser's sound can sleep too */
function prQuiet(rest) {
  PR.tok = null; PR.src.forEach(s => { try { s.stop(); } catch (e) { } }); PR.src = [];
  if (PR.out) { try { PR.out.disconnect(); } catch (e) { } PR.out = null; }
  if (rest && PR.ctx) { try { const p = PR.ctx.suspend(); if (p && p.catch) p.catch(() => { }); } catch (e) { } }
}
/* one noise, taking the place of any other. If the browser will not play it now (nothing clicked yet), it is skipped, never kept for later */
function prNoise(k, view, wait) {
  prQuiet();
  if (!petSoundOn() || !PET_NOISE[k] || playCovered(view)) return;
  try {
    const C = window.AudioContext || window.webkitAudioContext, ua = typeof navigator !== 'undefined' && navigator.userActivation;
    if (!C || (ua && !ua.hasBeenActive)) return;
    const c = PR.ctx = PR.ctx || new C(), tok = PR.tok = {}, at = playNow();
    prLoadPet(); const first = c.decodeAudioData && typeof fetch === 'function' && !PET_SND.buf[k] ? Promise.race([prLoad(k), new Promise(r => setTimeout(r, wait ? 700 : 150))]) : 0;
    Promise.all([c.resume(), first]).then(() => {
      if (PR.tok !== tok || c.state !== 'running' || playNow() - at > (wait || PR_MS.wake) || playCovered(view)) return;
      PR.out = c.createGain(); if (PET_SND.buf[k] && PR.out.gain) PR.out.gain.value = PLAY.visit ? .3 : .5; PR.out.connect(c.destination); prPlay(k);
    }).catch(() => { });
  } catch (e) { }
}
/* switched on in My view: one hello, so they hear what they get. The first time, the browser may need a moment to start its sound */
function petHello() { prTry(() => prNoise(PET_PETTED[petPick().id][0], true, PR_MS.hello)); }

/* take the pet and its bubble away at once */
function prKill() {
  const p = PR.pop; PR.pop = null; clearTimeout(PR.t); clearTimeout(PR.w); PR.t = PR.w = 0; if (!p) return;
  p.ans.forEach(a => { try { a.cancel(); } catch (e) { } }); p.L.remove(); if (PLAY.fab) PLAY.fab.classList.remove('pr-up');
}
/* everything here, at once: pet, bubble, timers and noise. Pointing has to start again */
function prStop() { PR.over = null; clearTimeout(PR.ht); PR.ht = 0; prKill(); prQuiet(true); }
/* a dialog is opening (openModal in pl-ui.js) or My view is closing (pl-view.js) */
function petHush() { prTry(() => { prStop(); if (PLAY.layer && !PLAY.visit && PLAY.stage !== 'home') playWait(); }); }   /* one that is visiting stays: dialogs are drawn over it (Sanny, 28 Dec 2026) */
/* the layer: as big as the screen, so nothing can make a scrollbar. In My view it lives in the dialog, so it shows over the cards but under anything newer */
function prLayer(T) {
  prKill(); const L = document.createElement('div'); L.id = 'petPop'; L.className = 'nx-noprint'; L.setAttribute('aria-hidden', 'true');
  (T.view ? VW.panel.el : document.body).appendChild(L);
  const s = playSize(), r = L.getBoundingClientRect(); L.style.width = s[0] + 'px'; L.style.height = s[1] + 'px'; L.style.left = -r.left / s[2] + 'px'; L.style.top = -r.top / s[2] + 'px';   /* a scrolled dialog on a small screen */
  const p = PR.pop = { L, T, stage: null, fan: null, ans: [], busy: true, going: false, at: T.at.getBoundingClientRect() };
  PR.w = prTimer(prWatch, PR_MS.watch); return p;
}
/* while something shows: is the page covered, has the button or card moved, is the pet out? Then it goes */
function prWatch() {
  const p = PR.pop; if (!p) return; const r = p.T.at.getBoundingClientRect();
  if (playCovered(p.T.view) || PLAY.layer || Math.hypot(r.left - p.at.left, r.top - p.at.top) > 6 || (p.mut && document.getElementById('pipSay'))) return prStop();
  PR.w = prTimer(prWatch, PR_MS.watch);
}
function prBubble(p, text) { const b = document.createElement('div'); b.className = 'pr-say'; b.textContent = text; p.L.appendChild(b); return b; }
const prIn = (v, lo, hi) => Math.max(lo, Math.min(Math.max(lo, hi), v));
/* bottom middle of the bubble at x, y; under (x, low) when there is no room above */
function prSayAt(b, x, y, low) {
  const s = playSize(), w = b.offsetWidth || 0, h = b.offsetHeight || 0;
  b.style.left = prIn(x - w / 2, 4, s[0] - w - 4) + 'px'; b.style.top = prIn(y - h < 4 ? low : y - h, 4, s[1] - h - 4) + 'px';
}
/* one trick over T: { btn, at (what it stands on), id, view (a card in My view) } */
function prTrick(T, k, hearts) {
  if (playCovered(T.view) || PLAY.layer) return;
  const still = prStillOnly(), s = ppStrip(T.id, k[0]), fresh = !(PR.pop && PR.pop.T.btn === T.btn && PR.pop.stage && !PR.pop.going);
  const p = fresh ? prLayer(T) : PR.pop, z = playSize()[2];
  if (fresh) {
    const e = p.stage = document.createElement('div'); e.className = 'pr-stage'; e.innerHTML = '<div class="pr-body"><div class="pr-face"></div></div>'; p.L.appendChild(e);
    if (!T.view) PLAY.fab.classList.add('pr-up');
    if (!still) p.ans.push(e.animate([{ transform: 'translateY(45%) scale(.35)', opacity: 0 }, { transform: 'translateY(-6%) scale(1.04)', opacity: 1, offset: .7 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' }));
  }
  clearTimeout(PR.t); p.busy = true; if (p.fan) { p.fan.cancel(); p.ans = p.ans.filter(a => a !== p.fan); } p.fan = null; p.L.querySelectorAll('.pr-say,.pr-heart').forEach(b => b.remove());
  const body = p.L.querySelector('.pr-body'), face = p.L.querySelector('.pr-face'), svg = (face.innerHTML = s.svg, face.firstChild);
  body.className = 'pr-body' + (k[4] && !still ? ' pr-' + k[4] : '');
  if (still) svg.style.transform = 'translateX(-' + (PR_STILL[k[0]] || 0) / s.n * 100 + '%)';
  else if (s.n > 1) { p.fan = svg.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-100%)' }], { duration: s.n / PET_ART[T.id].fps[k[0]] * 1000, iterations: Infinity, easing: 'steps(' + s.n + ')' }); p.ans.push(p.fan); }
  /* where: over the button or card, whole on the screen with its movement, and the bubble over its head */
  const [W, H] = playSize(), r = p.at, w = T.view ? 120 : 150, h = w * 58 / 72, up = still ? 0 : (PR_UP[k[4]] || 0) * h, side = k[4] === 'tilt' && !still ? 4 + h * .2 : 4;
  const x = prIn((r.left + r.width / 2) / z - w / 2, side, W - w - side), y = prIn((r.top + r.height * (T.view ? .35 : .5)) / z - h, 4 + up - s.top * h, H - h - 4);
  Object.assign(p.stage.style, { width: w + 'px', height: h + 'px', left: x + 'px', top: y + 'px' });
  prSayAt(prBubble(p, k[1]), x + w / 2, y + s.top * h - up - 4, y + h + 4);
  if (hearts && !still) for (let i = 0; i < 4; i++) { const e = document.createElement('i'); e.className = 'pr-heart'; e.textContent = '♥'; Object.assign(e.style, { left: x + w * (.25 + i * .16) + 'px', top: y + h * .1 + 'px', animationDelay: i * 90 + 'ms' }); p.L.appendChild(e); }
  prNoise(k[2], T.view);
  PR.t = prTimer(() => { p.busy = false; if (prOn(T) && ++PR.run < 8) PR.t = prTimer(() => prNext(PR.over), PR_MS.gap); else prDown(); }, k[3]);   /* a mouse left lying on it: after 8 tricks it goes back in until it is pointed at again */
}
const prOn = T => !!(PR.over && PR.over.btn === T.btn);
/* a random trick, never the one it did last */
function prNext(T) { const L = PET_TRICKS[T.id], was = PR.last[T.id], i = was == null ? Math.floor(Math.random() * L.length) : (was + 1 + Math.floor(Math.random() * (L.length - 1))) % L.length; PR.last[T.id] = i; prTrick(T, L[i]); }
/* drop back into the button */
function prDown() {
  const p = PR.pop; if (!p || p.going) return; if (p.mut || prStillOnly()) { prKill(); return prQuiet(true); }
  p.going = true; clearTimeout(PR.t); prQuiet(true); p.L.querySelectorAll('.pr-say,.pr-heart').forEach(b => b.remove());
  const an = p.stage.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(45%) scale(.35)', opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' }), end = () => { if (PR.pop === p) prKill(); };
  p.ans.push(an); an.finished.then(end, end);
}
/* pointing at it, with a mouse or pen only. A quick pass does nothing; moving away lets the trick finish */
function prEnter(T, e) {
  if (!e || (e.pointerType !== 'mouse' && e.pointerType !== 'pen')) return;
  clearTimeout(PR.ht); PR.over = null; if (!T.view && PLAY.layer) return;   /* out playing: it gets its fright and runs home instead */
  PR.over = T; PR.run = 0; PR.ht = prTimer(() => { PR.ht = 0; const p = PR.pop; if (prOn(T) && !(p && p.T.btn === T.btn && !p.mut && !p.going)) prNext(T); }, PR_MS.hover);
}
function prLeave(T) { if (!prOn(T)) return; clearTimeout(PR.ht); PR.ht = 0; PR.over = null; const p = PR.pop; if (p && p.T.btn === T.btn && !p.busy) prDown(); }
/* the pet's button: a press gets a thank-you with hearts or, after five fast ones, a pet that has had enough */
function prButton(fab) {
  const T = () => ({ btn: fab, at: fab, id: petPick().id });
  fab.addEventListener('pointerenter', e => prTry(() => prEnter(T(), e))); fab.addEventListener('pointerleave', () => prTry(() => prLeave(T())));
  fab.addEventListener('pointerdown', e => { PR.by = e.pointerType; });
  fab.addEventListener('click', e => prTry(() => {
    prStop(); if (e.isTrusted === false) return;
    const n = playNow(); PR.clicks = PR.clicks.filter(c => n - c < PR_MS.pokes).concat(n); if (PR.clicks.length >= 5) { PR.clicks = []; PR.owed = n; }
    const id = petPick().id, fed = PR.owed && n - PR.owed < PR_MS.owed, p = (fed ? PET_POKED : PET_PETTED)[id]; PR.owed = 0;
    prTrick(T(), [p[2], p[1], p[0], fed ? PR_MS.poked : PR_MS.petted], !fed);
  }));
}
/* one pet card in My view: pointing shows that pet's tricks, picking it gets a thank-you with hearts */
const prCard = b => ({ btn: b, at: b.querySelector('svg') || b, id: b.dataset.pet, view: true });
function petCard(b) { b.addEventListener('pointerenter', e => prTry(() => prEnter(prCard(b), e))); b.addEventListener('pointerleave', () => prTry(() => prLeave(prCard(b)))); }
function petThanks(b) { prTry(() => { const p = PET_PETTED[b.dataset.pet]; prTrick(prCard(b), [p[2], p[1], p[0], PR_MS.petted], true); }); }
/* the odd noise by itself, every 15 to 20 minutes. A turn that comes at a bad time is skipped */
function prArm(fresh) {
  clearTimeout(PR.mt); PR.mt = 0; if (PLAY.dead || document.hidden) return; const n = playNow();
  if (fresh || PR.due <= n) PR.due = n + PR_MS.mutMin + Math.random() * (PR_MS.mutMax - PR_MS.mutMin);
  PR.mt = setTimeout(() => { prTry(prMutter); prArm(true); }, PR.due - n);
}
function prMutter() {
  if (playBlocked() || PLAY.layer || PR.pop || !PLAY.fab || document.getElementById('pipSay') || playNow() - PR.seen > PR_MS.active) return;
  const id = petPick().id, m = PET_MUTTER[id][Math.floor(Math.random() * 2)], p = prLayer({ btn: PLAY.fab, at: PLAY.fab, id }), z = playSize()[2]; p.mut = true;
  prSayAt(prBubble(p, m[1]), (p.at.left + p.at.width / 2) / z, p.at.top / z - 8, (p.at.top + p.at.height) / z + 8); prNoise(m[0]);
  if (!prStillOnly()) p.ans.push(PLAY.fab.animate([{ transform: 'none' }, { transform: 'rotate(-7deg) translateY(-3px)' }, { transform: 'rotate(7deg)' }, { transform: 'none' }], { duration: 420 }));
  PR.t = prTimer(prDown, PR_MS.say);
}

/* ---------- when the pet comes out ----------
   After 10 minutes with nothing touched in this tab or any other Nexus or Yatra tab (the shared stamp oscars_idle_last, read only; idleguard.js writes it).
   One timer: it waits for the 10 minutes, then while the pet is out it looks every 750 ms for anything it must never cover. Any input sends it home.
   While someone IS working it also comes out for short visits (playVisitDue): it roams and mucks around, clicks go straight through it, it keeps away from the pointer,
   runs off if the pointer comes close, and goes home by itself. My view says how often: all the time, now and then (the standard), or only when away.
   When nobody is around it plays about 75 seconds, naps 2 to 4 minutes beside the button, and plays again; once it has been out 30 minutes it plays once every 10. */
const PLAY_MS = { idle: 600000, play: 75000, restMin: 120000, restMax: 240000, late: 1800000, gap: 600000, skew: 60000, look: 750, home: PET_MS.fright + PET_MS.dash + 100, busy: 15000,
  visit: { '': [60000, 240000, 360000], lots: [150000, 15000, 40000] }, vfirst: 45000, vsoon: 1500, vbusy: 4000, typing: 6000, stay: 25000 };   /* visit: how long it stays, and the shortest and longest time until the next */
const PLAY = { bound: false, fab: null, last: 0, sx: null, sy: null, t: 0, due: 0, stage: 'off', out: 0, playAt: 0, next: 0, layer: null, actor: null, dead: false, visit: false, vdue: 0, px: null, py: 0, typed: 0 };
const PLAY_INPUT = ['pointermove', 'pointerdown', 'keydown', 'touchstart', 'touchmove', 'wheel'];
const PLAY_BLOCK = ['mfa', 'lock', 'hrsLock', '__gate', 'ogPanel', 'ogCover'];

function playNow() { return Date.now(); }
/* the last activity in any tab. A stamp more than 60 seconds ahead (a clock moved back) is not believed */
function playStamp() { let v = 0; try { v = parseInt(localStorage.getItem('oscars_idle_last'), 10) || 0; } catch (e) { v = 0; } return v > playNow() + PLAY_MS.skew ? 0 : v; }
function playLast() { return Math.max(PLAY.last, playStamp()); }
function playSeen(id) { const e = document.getElementById(id); return !!(e && !e.hidden && e.getClientRects().length); }
/* never over a dialog, the tour, the sign-in, lock and sign-out screens, or a hidden app; never when switched off or the tab is hidden */
function playBlocked() { return !petOn() || playCovered(); }
/* view: asking for a pet card in My view, so that one dialog does not count (one on top of it does) */
function playCovered(view, behind) {   /* behind: an open dialog does not count, the pet carries on under it */
  if (PLAY.dead || document.hidden) return true;
  if (typeof locked !== 'undefined' && locked) return true;
  if (typeof HRS !== 'undefined' && HRS && HRS.locked) return true;
  const top = typeof modalStack !== 'undefined' && modalStack.length ? modalStack[modalStack.length - 1] : null;
  if (behind ? false : view ? !(top && typeof VW !== 'undefined' && VW.panel && VW.panel.el === top.el) : top) return true;
  if ((typeof TOUR_ST !== 'undefined' && TOUR_ST && TOUR_ST.el) || document.querySelector('.nx-tour')) return true;
  const app = document.getElementById('app'); if (!app || app.hidden) return true;
  return PLAY_BLOCK.some(playSeen);
}
function playArm(at) { clearTimeout(PLAY.t); PLAY.due = at; PLAY.t = setTimeout(playTick, Math.max(0, at - playNow())); }
/* the screen in page pixels, without the strip the scrollbar takes (a pet or bubble there would be cut off). Measured like the menus in pl-ui.js */
function playSize() { const k = bodyZoom() || 1, r = document.body.getBoundingClientRect().right; return [(r > 0 ? Math.min(innerWidth, r) : innerWidth) / k, innerHeight / k, k]; }
function playFit() { if (!PLAY.layer) return; const s = playSize(); PLAY.layer.style.width = s[0] + 'px'; PLAY.layer.style.height = s[1] + 'px'; }
/* take the pet away at once: no animation, nothing left behind */
function playDrop() {
  const L = PLAY.layer, act = PLAY.actor; PLAY.layer = null; PLAY.actor = null; if (PLAY.visit) { PLAY.visit = false; if (L) playVisitNext(); }
  if (act) { try { act.stop(true); } catch (e) { } }
  if (L) L.remove();
  if (PLAY.fab) PLAY.fab.classList.remove('pet-out');
  window.removeEventListener('resize', playFit);
}
/* wait for the next 10 quiet minutes (counted from the last activity anywhere) */
function playWait() {
  playDrop();
  if (PLAY.dead) { PLAY.stage = 'off'; clearTimeout(PLAY.t); return; }
  PLAY.stage = 'wait'; playArm(Math.min(playLast() + PLAY_MS.idle, playVisitDue()));
}
/* '' now and then, 'lots' all the time, 'away' only when nobody is around */
function petRoam() { const r = typeof VW !== 'undefined' && VW.d && VW.d.petroam; return r === 'lots' || r === 'away' ? r : ''; }
/* the next visit while someone is working; never for reduced motion */
function playVisitDue() {
  if (!petOn() || petRoam() === 'away' || prStillOnly()) return Infinity;
  if (!PLAY.vdue) PLAY.vdue = playNow() + (petRoam() === 'lots' ? PLAY_MS.vsoon : PLAY_MS.vfirst); return PLAY.vdue;
}
function playVisitNext() { const v = PLAY_MS.visit[petRoam()] || PLAY_MS.visit['']; PLAY.vdue = playNow() + v[1] + Math.random() * (v[2] - v[1]); }
/* the pointer, in page pixels, or null when there is none (a touch screen, or it left the window) */
function playPtr() { const k = bodyZoom() || 1; return PLAY.px == null ? null : [PLAY.px / k, PLAY.py / k]; }
function playRestFor(n) { return n - PLAY.out >= PLAY_MS.late ? Math.max(PLAY_MS.restMin, PLAY.playAt + PLAY_MS.gap - n) : PLAY_MS.restMin + Math.random() * (PLAY_MS.restMax - PLAY_MS.restMin); }
function playOut(visit) {
  const pet = petPick(), art = PET_ART[pet.id];
  if (!art || !PLAY.fab) return playWait();
  prStop();   /* a mouse left on the button: the pet over it makes way */
  const n = playNow(), L = document.createElement('div'); L.id = 'petLayer'; L.className = 'nx-noprint'; L.setAttribute('aria-hidden', 'true'); L.dataset.pet = pet.id;
  document.body.appendChild(L); PLAY.layer = L; PLAY.visit = !!visit; if (visit) L.dataset.visit = '1'; playFit(); window.addEventListener('resize', playFit);
  const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const tok = PLAY.tok = {};   /* an old pet's late error must not take away a new one */
  try { PLAY.actor = playMake(L, PLAY.fab, pet.id, { reduce, size: playSize, visit: !!visit, ptr: playPtr, typing: () => playNow() - PLAY.typed < PLAY_MS.typing, stay: () => { if (PLAY.visit) PLAY.next = Math.max(PLAY.next, playNow() + PLAY_MS.stay); }, fail: e => { if (PLAY.tok === tok) playFail(e); } }); } catch (e) { return playFail(e); }
  PLAY.out = PLAY.playAt = n; PLAY.stage = reduce ? 'still' : 'play'; PLAY.next = reduce ? Infinity : n + (visit ? PLAY_MS.visit[petRoam()] || PLAY_MS.visit[''] : [PLAY_MS.play])[0];
  playArm(n + PLAY_MS.look);
}
/* something went wrong in the drawing: the pet goes, Yatra carries on, and it tries again after the next quiet 10 minutes */
function playFail(e) { try { console.warn('[pets]', e); } catch (x) { } PLAY.last = playNow(); playWait(); }
function playTick() {
  PLAY.t = 0; const n = playNow(), late = n - PLAY.due > PLAY_MS.skew;
  if (PLAY.stage === 'off' || PLAY.stage === 'home') return;
  if (late) { PLAY.last = n; return playWait(); }   /* the computer was asleep: that does not count as 10 quiet minutes */
  if (PLAY.stage === 'wait') {
    const due = playLast() + PLAY_MS.idle, vis = playVisitDue();
    if (n < due && n >= vis) { if (playBlocked()) return playArm(n + PLAY_MS.vbusy); return playOut(true); }   /* a visit; a dialog is up: look again shortly */
    if (n < due) return playArm(Math.min(due, vis));
    if (playBlocked()) return playArm(n + PLAY_MS.busy);   /* a dialog or lock screen is up: look again shortly, still without showing */
    return playOut();
  }
  if (PLAY.visit ? !petOn() || playCovered(false, true) : playBlocked()) return playWait();   /* out, and something it must not cover came up: gone at once */
  if (PLAY.visit) { if (n >= PLAY.next) return playHome(null); return playArm(n + PLAY_MS.look); }
  if (playStamp() > PLAY.out) return playHome();   /* someone used another tab */
  if (PLAY.stage === 'play' && n >= PLAY.next) { PLAY.stage = 'rest'; PLAY.next = n + playRestFor(n); try { PLAY.actor.rest(); } catch (e) { return playFail(e); } }
  else if (PLAY.stage === 'rest' && n >= PLAY.next) { PLAY.stage = 'play'; PLAY.playAt = n; PLAY.next = n + PLAY_MS.play; try { PLAY.actor.wake(); } catch (e) { return playFail(e); } }
  playArm(n + PLAY_MS.look);
}
/* the frightened jump and the dash back into the button (under a second), then a fresh 10 minutes */
function playHome(calm) {
  if (!PLAY.actor) return playWait();
  PLAY.stage = 'home'; clearTimeout(PLAY.t);
  const act = PLAY.actor; PLAY.actor = null;
  let gone = false; const done = () => { if (gone) return; gone = true; if (PLAY.stage !== 'home') return; clearTimeout(PLAY.t); playWait(); };   /* hidden, stopped or changed meanwhile: that already cleaned up */
  try { act.stop(calm === null ? null : false, done); } catch (e) { return done(); }
  PLAY.t = setTimeout(done, PLAY_MS.home);   /* the same one timer, as a backstop */
}
/* any trusted input. Nothing is stopped or changed: the click or key still does its normal job */
function playInput(e) {
  if (!e || e.isTrusted === false) return;
  if (e.type === 'pointermove') { if (e.screenX === PLAY.sx && e.screenY === PLAY.sy) return; PLAY.sx = e.screenX; PLAY.sy = e.screenY; }
  PLAY.last = PR.seen = playNow(); if (e.type === 'keydown') PLAY.typed = PLAY.last; if (/^pointer/.test(e.type)) { if (e.pointerType === 'touch') PLAY.px = null; else if (e.clientX != null) { PLAY.px = e.clientX; PLAY.py = e.clientY; } }
  if (PLAY.visit) { if (PLAY.actor && PLAY.actor.near && PLAY.px != null && e.type === 'pointermove' && PLAY.last - (PLAY.nearAt || 0) > 80 && (PLAY.nearAt = PLAY.last)) prTry(() => PLAY.actor.near()); return; }   /* a visit is not disturbed by work; it only keeps out of the pointer's way */
  /* a tame pet is glad you are back: she does not run home, she stays as a visitor */
  if (PLAY.actor && PLAY.layer && (PLAY.stage === 'play' || PLAY.stage === 'rest') && (PET_ART[PLAY.layer.dataset.pet] || {}).tame && petRoam() !== 'away') { PLAY.visit = true; PLAY.layer.dataset.visit = '1'; PLAY.stage = 'play'; PLAY.next = PLAY.last + PLAY_MS.visit[''][0]; prTry(() => PLAY.actor.wake()); return; }
  if (PLAY.stage === 'play' || PLAY.stage === 'rest' || PLAY.stage === 'still') playHome();
}
function playSeenTab() { if (document.hidden) { clearTimeout(PLAY.t); clearTimeout(PR.mt); prStop(); playDrop(); PLAY.stage = 'off'; } else { PLAY.last = playNow(); if (PLAY.vdue) PLAY.vdue = Math.max(PLAY.vdue, PLAY.last + 8000); playWait(); prArm(); } }
function playStorage(e) { if (e && e.key === 'oscars_idle_last' && playStamp() > PLAY.last) { PLAY.last = playStamp(); if (!PLAY.visit && PLAY.stage !== 'wait' && PLAY.stage !== 'off' && PLAY.stage !== 'home') playHome(); } }

/* nexiInit (pl-pip.js), once the pet's button exists */
function petPlayInit(fab) {
  PLAY.fab = fab;
  if (PLAY.bound) return; PLAY.bound = true;
  PLAY_INPUT.forEach(t => window.addEventListener(t, playInput, { capture: true, passive: true }));
  document.addEventListener('visibilitychange', playSeenTab);
  window.addEventListener('storage', playStorage);
  PLAY.last = playNow();
  if (!document.hidden) playWait(); else PLAY.stage = 'off';
  prTry(() => { prButton(fab); prArm(); });
}
/* signing out, or the opening-hours lock: gone at once. After sign-out it never comes back on this page */
function petStop() { clearTimeout(PLAY.t); clearTimeout(PR.mt); prStop(); playDrop(); if (typeof locked !== 'undefined' && locked) { PLAY.dead = true; PLAY.stage = 'off'; if (PR.ctx) { try { PR.ctx.close(); } catch (e) { } PR.ctx = null; } return; } PLAY.last = playNow(); if (PLAY.bound && !document.hidden) { playWait(); prArm(); } else PLAY.stage = 'off'; }
/* the pet was changed or switched off in My view. A card in My view keeps its pet: that is the one being picked */
function petPlayChanged() { if (!petSoundOn()) prQuiet(true); if (PR.pop && !PR.pop.T.view) prStop(); if (!PLAY.bound || PLAY.dead) return; if (PLAY.stage === 'off') return; PLAY.vdue = petRoam() === 'away' ? 0 : playNow() + PLAY_MS.vsoon; playWait(); }   /* so they see what they picked as soon as My view closes */
