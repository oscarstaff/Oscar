/**
 * @OnlyCurrentDoc
 * The line above limits this script to the one spreadsheet it is pasted into: Google does not let it open any other file.
 */
/* Yatra class bookings -> a "Yatra bookings" tab, best in a spreadsheet of its own. One way: nothing typed in the sheet goes back to Yatra.
   In the sheet: Extensions > Apps Script > + > Script (a NEW file; leave any other file there as it is), paste this in, press Save. Then:
   1. Pick bookingsSetup at the top, press Run, and allow access. The log shows a 64 letter code. Send that code to whoever looks after Yatra.
      The code is only a fingerprint of the key, so it is safe to send. The key itself stays in this script and is never shown.
   2. Once the code has been added to Yatra, run bookingsSync. After that it runs by itself every 5 minutes.
   Only the "Yatra bookings" tab is written, never another tab. Anything typed in that tab is overwritten.
   It is laid out like MAIN BOOKING SHEET: a block for each class day, today and later first, then the last 30 days (newest first).
   To change the 30, add the script property BOOKINGS_DAYS (0 to 120).
   To stop it, run bookingsStop. */
const BK_URL = 'https://kokvtrlhdbxwtbcppzuo.supabase.co/rest/v1/rpc/nex_bookings_for_sheet';
const BK_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtva3Z0cmxoZGJ4d3RiY3BwenVvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc2NTQxMjQsImV4cCI6MjExMzIzMDEyNH0.zt0BUhXnh6Kv3dXY87dxJp2b-7UDI-65ugXZ39pY2io';   // public anon key, already in the Yatra page; it opens nothing on its own
const BK_TAB = 'Yatra bookings';
const BK_HEAD = ['', '', '', 'NAME', 'SEAT NO.', 'NOTES', 'AGENT', 'NUMBER', 'BOOKED BY', 'ATTENDENCE', 'PAYMENT', 'EMAIL', 'QUIZ', 'PLACEMENT PLAN', 'Education PLan'];   // the same columns, in the same places and with the same words, as MAIN BOOKING SHEET
const BK_WIDTH = [46, 506, 24, 349, 110, 541, 241, 155, 116, 165, 300, 419, 128, 136, 118];
/* the usual times of a class day; keep in step with FA_PLANS in pipeline/pl-firstaid.js */
const BK_STD = { info: ['09:00', '11:00'], first_aid: ['11:00', '13:00'], cpr: ['14:00', '16:00'], manual: ['16:00', '17:00'] };
const BK_ANJU = { first_aid: ['09:00', '12:00'], cpr: ['12:00', '14:15'], manual: ['14:15', '15:00'], info: ['15:00', '17:00'] };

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
    const got = JSON.parse(txt); if (!got || !Array.isArray(got.rows) || !Array.isArray(got.days)) throw new Error('Yatra sent something unexpected. Nothing was changed.');
    bookingsWrite_(bookingsLay_(got));
  } finally { lock.releaseLock(); }
}

function bookingsTime_(t) { const m = /^(\d\d?):(\d\d)/.exec(t || ''); if (!m) return ''; const h = Number(m[1]); return (h % 12 || 12) + (m[2] === '00' ? '' : ':' + m[2]) + (h < 12 ? 'am' : 'pm'); }

/* the words down the left of a class day: the day, the trainer, and the times of each part, in the order they happen */
function bookingsSide_(d) {
  const x = new Date(d.date + 'T00:00:00Z'), M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], W = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const day = M[x.getUTCMonth()] + ' ' + x.getUTCDate() + ', ' + W[x.getUTCDay()];
  if (d.renewal) return [day + ', SIGNATURE'];
  const p = d.plan || (/\banju\b/i.test(d.trainer) ? BK_ANJU : BK_STD), part = (n, a, b) => a && b ? [[a[0], n + ': ' + bookingsTime_(a[0]) + ' - ' + bookingsTime_(b[1])]] : [];
  const parts = [].concat(part('INFO SESSION', p.info, p.info), part('FCPR', p.first_aid, p.cpr), part('MH', p.manual, p.manual)).sort((a, b) => a[0] < b[0] ? -1 : 1).map(a => a[1]);
  return [day, "Trainer's Name: " + (d.trainer ? d.trainer.toUpperCase() : 'NOT SET'), ''].concat(parts);
}

/* a booking in the team's columns. Yatra sends: 3 name, 4 seat, 5 agent, 6 phone, 7 booked by, 8 attendance, 9 payment, 10 email, 11 quiz, 12 and 13 plans, 14 parts of the day, 15 note, 16 class day, 17 true when the confirmation email was sent. */
function bookingsRow_(r) {
  const up = v => String(v || '').toUpperCase(), a = String(r[8] || ''), who = a.indexOf('Yes - ') === 0 ? a.slice(6) : '';
  const att = /^Yes/.test(a) ? (who && !/import/i.test(who) ? 'YES - ' + up(who.split(' ')[0]) : 'YES') : up(a).replace(/_/g, ' ');
  const part = r[14] && r[14] !== 'Whole day' ? up(r[14]).replace('FIRST AID, CPR', 'FCPR').replace('MANUAL HANDLING', 'MH') + ' ONLY' : '';
  let by = r[7], note = String(r[15] || '');
  if (/import|sheet/i.test(by)) { const m = /(?:^|\. )Booked by (.+?) \(First Aid sheet\)/.exec(note); by = m ? m[1] : ''; if (m) note = (note.slice(0, m.index) + note.slice(m.index + m[0].length)).replace(/^ · /, ''); }   // brought in from the team's sheet: show who booked it, not the name of the import. Marking a booking adds words after it, so it can be in the middle.
  return ['', '', '', r[3], r[4], [part, note].filter(String).join(' - '), r[5], bookingsPhone_(r[6]), by, att, up(r[9]), r[10], up(r[11]), up(r[12]), up(r[13])];
}

/* the whole tab as rows. bar = a coloured line between days. green = the student said yes (the confirmation email is only sent after that), so their name is green. A coming day is numbered up to its seats, so the free places show; a booking that is off (cancelled, rescheduled, no show) is listed without a number. */
function bookingsLay_(got) {
  const by = {}, out = []; got.rows.forEach(r => (by[r[16]] = by[r[16]] || []).push(r));
  const next = got.days.filter(d => d.date >= got.today), past = got.days.filter(d => d.date < got.today && by[d.id]).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  next.concat(past).forEach(d => {
    const off = r => /^(No show|Cancelled|Rescheduled)$/.test(r[8]), mine = by[d.id] || [], live = mine.filter(r => !off(r)), side = bookingsSide_(d);
    const rows = live.map((r, i) => { const y = bookingsRow_(r); y[2] = i + 1; y.green = r[17] === true; return y; }).concat(mine.filter(off).map(bookingsRow_));
    if (d.date >= got.today) for (let n = live.length + 1; n <= (d.renewal ? 10 : Number(d.seats) || 50); n++) { const y = BK_HEAD.map(() => ''); y[2] = n; rows.push(y); }
    while (rows.length < side.length) rows.push(BK_HEAD.map(() => ''));
    side.forEach((t, i) => { rows[i][1] = t; });
    out.push({ bar: true, v: BK_HEAD.map(() => '') }); rows.forEach(v => out.push({ green: !!v.green, v: v.map(bookingsCell_) }));
  });
  return out;
}

function bookingsWrite_(rows) {
  const ss = SpreadsheetApp.getActive(), w = BK_HEAD.length, need = rows.length + 1;
  let sh = ss.getSheetByName(BK_TAB);
  if (!sh) {
    sh = ss.insertSheet(BK_TAB, ss.getNumSheets());
    sh.protect().setWarningOnly(true).setDescription('Filled from Yatra. Anything typed here is overwritten.');
  }
  if (sh.getMaxColumns() < w) sh.insertColumnsAfter(sh.getMaxColumns(), w - sh.getMaxColumns());
  if (sh.getMaxRows() < need) sh.insertRowsAfter(sh.getMaxRows(), need - sh.getMaxRows());
  if (sh.getFrozenRows() !== 1) { sh.setFrozenRows(1); BK_WIDTH.forEach((n, i) => sh.setColumnWidth(i + 1, n)); }
  if (rows.length) sh.getRange(2, 1, rows.length, w).setNumberFormat('@').setFontWeight('normal').setHorizontalAlignment('center').setBackgrounds(rows.map(r => BK_HEAD.map((h, i) => r.bar ? '#c27ba0' : r.green && i === 3 ? '#6aa84f' : '#ffffff'))).setValues(rows.map(r => r.v));   // plain text, so a phone keeps its first 0
  const old = sh.getMaxRows(); if (old > need) sh.getRange(need + 1, 1, old - need, w).clearContent().setBackground('#ffffff');   // what is left of the last run, below the new rows
  const head = BK_HEAD.slice(); head[1] = 'FROM YATRA, UPDATED ' + Utilities.formatDate(new Date(), 'Australia/Sydney', 'd MMM, h:mm a') + '. BOOK IN YATRA, NOT HERE: ANYTHING TYPED HERE IS OVERWRITTEN';
  sh.getRange(1, 1, 1, w).setNumberFormat('@').setValues([head]).setFontWeight('bold').setHorizontalAlignment('center').setBackground('#a64d79');
}
