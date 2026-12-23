// Asks the 40 questions in scripts/pip-questions.json for real, on the deployed edge function pip-ask. Run once before Pip's typed questions are switched on.
//   PIP_TOKEN=<your own Yatra sign-in token> node scripts/pip-ask-live.mjs
// It waits between questions (5 a minute are allowed), so it takes about 9 minutes, and it uses 40 of the day's questions: raise per_user to 60 for that day, and put it back to 30 after.
// Never put the token in a file or a commit. It runs out by itself after about an hour.
import fs from 'node:fs';
const core = fs.readFileSync(new URL('../pipeline/pl-core.js', import.meta.url), 'utf8'), get = n => new RegExp("^const " + n + " = '([^']+)'", 'm').exec(core)[1];
const token = process.env.PIP_TOKEN; if (!token) { console.error('Set PIP_TOKEN first.'); process.exit(1); }
const list = JSON.parse(fs.readFileSync(new URL('./pip-questions.json', import.meta.url), 'utf8'));
let bad = 0;
for (const [i, x] of list.entries()) {
  if (i) await new Promise(r => setTimeout(r, 13000));
  let j; try { j = await (await fetch(get('SB') + '/functions/v1/pip-ask', { method: 'POST', headers: { apikey: get('KEY'), Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ question: x.ask }) })).json(); } catch (e) { j = { error: 'network' }; }
  if (['signin', 'refused', 'off', 'no_key', 'user', 'all'].includes(j.error)) { console.error('Stopped at question ' + (i + 1) + ': ' + j.message); process.exit(1); }
  const ok = !j.error && (x.want.length ? j.found === true && x.want.some(w => j.sources.includes(w)) : j.found === false);
  if (!ok) bad++;
  console.log((ok ? 'ok   ' : 'LOOK ') + x.ask + '\n       ' + (j.error || (j.found ? j.sources.join(', ') + ': ' + j.answer : 'does not know')));
}
console.log(`\n${list.length - bad} of ${list.length} as expected. Read the LOOK lines, and check the answers read well.`);
process.exit(bad ? 1 : 0);
