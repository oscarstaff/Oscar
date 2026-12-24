/* Yatra class bookings -> the "Yatra bookings" tab of the First Aid Google Sheet. One way: nothing typed in the sheet goes back to Yatra.
   In the sheet: Extensions > Apps Script > + > Script (a NEW file; leave any other file there as it is), paste this in, press Save. Then:
   1. Pick bookingsSetup at the top, press Run, and allow access. The log shows a 64 letter code. Send that code to whoever looks after Yatra.
      The code is only a fingerprint of the key, so it is safe to send. The key itself stays in this script and is never shown.
   2. Once the code has been added to Yatra, run bookingsSync. After that it runs by itself every 5 minutes.
   Only the "Yatra bookings" tab is written, never another tab. Anything typed in that tab is overwritten.
   It shows class days from 30 days ago onwards. To change that, add the script property BOOKINGS_DAYS (0 to 120).
   To stop it, run bookingsStop. */
const BK_URL = 'https://kokvtrlhdbxwtbcppzuo.supabase.co/rest/v1/rpc/nex_bookings_for_sheet';
const BK_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtva3Z0cmxoZGJ4d3RiY3BwenVvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc2NTQxMjQsImV4cCI6MjExMzIzMDEyNH0.zt0BUhXnh6Kv3dXY87dxJp2b-7UDI-65ugXZ39pY2io';   // public anon key, already in the Yatra page; it opens nothing on its own
const BK_TAB = 'Yatra bookings';
const BK_HEAD = ['DATE', 'CLASS', 'TRAINER', 'NAME', 'SEAT NO.', 'AGENT', 'NUMBER', 'BOOKED BY', 'ATTENDANCE', 'PAYMENT', 'EMAIL', 'QUIZ', 'PLACEMENT PLAN', 'EDUCATION PLAN', 'SECTIONS'];

function bookingsSetup() {
  const p = PropertiesService.getScriptProperties();
  let key = p.getProperty('BOOKINGS_KEY');
  if (!key) { key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''); p.setProperty('BOOKINGS_KEY', key); }
  bookingsStop();
  ScriptApp.newTrigger('bookingsSync').timeBased().everyMinutes(5).create();
  const code = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, key, Utilities.Charset.UTF_8).map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
  Logger.log('Send this code: ' + code);
}

function bookingsStop() { ScriptApp.getProjectTriggers().forEach(t => { if (t.getHandlerFunction() === 'bookingsSync') ScriptApp.deleteTrigger(t); }); }

/* text that starts like a formula would be run by the sheet, so it gets a space in front */
function bookingsCell_(v) { const s = v == null ? '' : String(v); return /^[=+\-@\t\r\n']/.test(s) ? ' ' + s : s; }
function bookingsPhone_(v) { let d = String(v || '').replace(/[^\d+]/g, ''); d = d.replace(/^\+?61(?=4\d{8}$)/, '0'); return /^04\d{8}$/.test(d) ? d.replace(/(\d{4})(\d{3})(\d{3})/, '$1 $2 $3') : String(v || ''); }

function bookingsSync() {
  const lock = LockService.getScriptLock(); if (!lock.tryLock(1000)) return;   // the last run is still going
  try {
    const p = PropertiesService.getScriptProperties(), key = p.getProperty('BOOKINGS_KEY');
    if (!key) throw new Error('Run bookingsSetup first.');
    const days = p.getProperty('BOOKINGS_DAYS'), body = { p_key: key, p_days: days && !isNaN(days) ? Number(days) : 30 };
    let r, txt = '';
    for (let i = 0; i < 3; i++) {
      r = null;
      try { r = UrlFetchApp.fetch(BK_URL, { method: 'post', contentType: 'application/json', muteHttpExceptions: true, headers: { apikey: BK_ANON, Authorization: 'Bearer ' + BK_ANON }, payload: JSON.stringify(body) }); txt = r.getContentText(); if (r.getResponseCode() < 500) break; } catch (e) { txt = 'no answer'; }
      if (i < 2) Utilities.sleep(2000 * (i + 1));
    }
    const code = r ? r.getResponseCode() : 0;
    if (/Not allowed/.test(txt)) throw new Error('Yatra does not know this sheet yet. Run bookingsSetup and send the code from the log.');
    if (code !== 200) throw new Error('Yatra did not answer (' + code + '). The tab keeps the last bookings and tries again in 5 minutes.');
    const got = JSON.parse(txt); if (!got || !Array.isArray(got.rows)) throw new Error('Yatra sent something unexpected. Nothing was changed.');
    bookingsWrite_(got.rows);
  } finally { lock.releaseLock(); }
}

function bookingsWrite_(rows) {
  const ss = SpreadsheetApp.getActive(), w = BK_HEAD.length;
  let sh = ss.getSheetByName(BK_TAB);
  if (!sh) {
    sh = ss.insertSheet(BK_TAB, ss.getNumSheets());
    sh.setFrozenRows(2);
    sh.protect().setWarningOnly(true).setDescription('Filled from Yatra. Anything typed here is overwritten.');
  }
  const out = rows.map(x => { const y = BK_HEAD.map((h, i) => bookingsCell_(x[i])); y[6] = bookingsCell_(bookingsPhone_(x[6])); return y; });
  const need = out.length + 2;
  if (sh.getMaxColumns() < w) sh.insertColumnsAfter(sh.getMaxColumns(), w - sh.getMaxColumns());
  if (sh.getMaxRows() < need) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());
  if (out.length) {
    sh.getRange(3, 2, out.length, w - 1).setNumberFormat('@');            // plain text, so a phone keeps its first 0
    sh.getRange(3, 1, out.length, 1).setNumberFormat('ddd d mmm yyyy');    // a real date, so it sorts
    sh.getRange(3, 1, out.length, w).setValues(out);
  }
  const old = sh.getLastRow(); if (old > need) sh.getRange(need + 1, 1, old - need, w).clearContent();   // rows that are gone; the new ones are already written, so the tab is never empty
  sh.getRange(2, 1, 1, w).setValues([BK_HEAD]).setFontWeight('bold');
  sh.getRange(1, 1).setValue('From Yatra, updated ' + Utilities.formatDate(new Date(), 'Australia/Sydney', 'd MMM yyyy, h:mm a') + '. Make changes in Yatra: anything typed here is overwritten.');
}
