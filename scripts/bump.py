"""Sets the next Yatra version in every place that carries it, and nothing else: python3 scripts/bump.py 402
(A plain search and replace once changed a number inside the logo on the hub card.)"""
import re, sys
new, old = int(sys.argv[1]), int(re.search(r'\d+', open('yatra-version.json').read())[0])
for f, a in [('index.html', 'nex.html?v=%d'), ('yatra-version.json', '{"v":%d}'), ('pipeline/pl-live.js', 'mine: %d,'), ('scripts/test-pipplay.mjs', r'\?v=%d/'), ('scripts/test-adminparity.mjs', r'\?v=%d/'), ('scripts/test-payfilters.mjs', r'\?v=%d/')]:
    s = open(f).read(); assert s.count(a % old) == 1, (f, s.count(a % old)); open(f, 'w').write(s.replace(a % old, a % new))
print('version', old, '->', new)
