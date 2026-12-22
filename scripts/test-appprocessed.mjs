// Source checks for "a processed payment means a processed application" (scripts/sql/application-processed-*.sql and the Payments labels).
// The rule was changed by scripts/sql/shared-status-1-logic.sql (scripts/test-sharedstatus.mjs, scripts/scratch-pg/run-shared-status.sh); the first file is kept as the record of what was applied.
// The SQL itself is proven on a throwaway Postgres by scripts/scratch-pg/run-app-processed.sh. Nothing here touches the network or a database.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const read = f => fs.readFileSync(f, 'utf8');
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
const rule = read('scripts/sql/application-processed-1-rule.sql'), fill = read('scripts/sql/application-processed-2-backfill.sql'), js = read('pipeline/pl-payments.js');
t('rule: only early stages move, never placement or later', () => {
  assert.equal((rule.match(/'checklist_sent', 'incomplete_docs', 'docs_completed'/g) || []).length, 2);
  assert.ok(!/'placement'|'certificate_issued'|'hold'/.test(rule.replace(/^--.*$/mg, '')));
});
t('rule: confirmed, not voided payment and the $200 line', () => {
  assert.match(rule, /verify_status = 'confirmed' and p\.voided_at is null/); assert.match(rule, /paid, 0\) < 200/);
});
t('rule: trigger on insert or update of processing_step, only when processed; not callable by the browser', () => {
  assert.match(rule, /after insert or update of processing_step, enrolment_id on public\.nex_payment_queue/); assert.match(rule, /when \(new\.processing_step = 'processed'\)/);
  assert.match(rule, /revoke all on function public\.nex_queue_app_processed\(\) from public, anon, authenticated/);
});
t('rule: an issues row and another student\'s payment never move an application', () => {
  assert.match(rule, /new\.queue_status is not distinct from 'issues' then return new/); assert.match(rule, /p\.student_id = sid/);
});
t('backfill: backup first, same conditions, rollback line', () => {
  assert.match(fill, /zz_app_processed_bak/); assert.match(fill, /enable row level security/); assert.match(fill, /paid_total, 0\) >= 200/); assert.match(fill, /ROLLBACK/); assert.match(fill, /revoke all on public\.zz_app_processed_bak from anon, authenticated/); assert.match(fill, /p\.student_id = e\.student_id/);
});
t('Payments: Processing step reads Application, and the drawer shows the status', () => {
  assert.ok(!/fld\('Processing step'|for="pdSt">Processing step|<th>Processing<\/th>|data-l="Processing"/.test(js));
  assert.match(js, /fld\('Application'/); assert.match(js, /for="pdSt">Application</); assert.match(js, /id="pdStage"><div class="nx-lbl">Status</); assert.match(js, /pill\('enrolment', cur\)/);
  assert.match(js, /qualification_id,stage,fee/);
});
console.log('\n' + n + ' tests passed');
