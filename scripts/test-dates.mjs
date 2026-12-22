// Dates sent to the database must be YYYY-MM-DD in every browser. Some Safari versions write en-CA dates as 12/22/2026, which stopped Placement loading.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
const files = execSync('git ls-files', { encoding: 'utf8' }).split('\n').filter(f => /\.(js|html)$/.test(f) && !f.startsWith('vendor/') && fs.existsSync(f));
for (const f of files) assert.ok(!/['"]en-CA['"]/.test(fs.readFileSync(f, 'utf8')), f + ' uses en-CA for a date: use sv-SE');
assert.equal(new Date('2026-12-21T14:00:00Z').toLocaleDateString('sv-SE', { timeZone: 'Australia/Sydney' }), '2026-12-22');
console.log('ok  no page depends on the en-CA date format');
