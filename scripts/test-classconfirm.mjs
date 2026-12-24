// The class confirmation email has the welcome email's card and one logo; the wording stays plain (no bank details, prices or links) and the text and HTML versions say the same thing.
import { readFileSync } from 'fs';
import assert from 'assert/strict';
import { stripTypeScriptTypes } from 'module';
const src = readFileSync(new URL('./edge/class-confirm-email.ts', import.meta.url), 'utf8');
const url = t => 'data:text/javascript;base64,' + Buffer.from(stripTypeScriptTypes(t)).toString('base64'), tpl = readFileSync(new URL('./edge/email-template.ts', import.meta.url), 'utf8');
const m = await import(url(src.replace('"./template.ts"', JSON.stringify(url(tpl))))), html1 = m.classConfirmHtml('Robin', '09/01/2027', '9', {}, 'S. Sample');
const info = { iso: '2027-01-09', span: '11 AM - 4 PM', lines: ['First Aid: 11 AM - 1 PM', 'CPR: 2 PM - 4 PM'] };
for (const c of [info, { iso: '2027-01-09' }]) {
  const text = m.classConfirmText('Robin', '09/01/2027', '8:45 AM - 5 PM', c), html = m.classConfirmHtml('Robin', '09/01/2027', '8:45 AM - 5 PM', c);
  for (const t of [text, html]) {
    assert(!/BSB|062235|11104627|\$\d|account n|date of birth|screenshot|<a |https?:/i.test(t.replace(/<img [^>]*>/, '')));
    assert(t.includes('Saturday 09/01/2027') && t.includes('0402 462 830') && t.includes('attached PDF') && t.includes(c.span || '8:45 AM - 5 PM'));
    assert.equal(t.includes('CPR: 2 PM - 4 PM'), !!c.lines);
  }
  const plain = html.replace(/<li[^>]*>/g, '\n* ').replace(/<br>|<\/p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&quot;/g, '"');
  assert.equal(plain.replace(/\s+/g, ' ').trim(), text.replace(/\s+/g, ' ').trim());
}
const wel = readFileSync(new URL('./edge/welcome-email.ts', import.meta.url), 'utf8'), frame = /<table role="presentation" width="100%"[\s\S]*?text-align:left">/;
assert.equal(frame.exec(html1)[0].replace(/\s/g, ''), frame.exec(wel)[0].replace(/\s/g, ''), 'the same card as the welcome email');
assert.equal((m.classConfirmHtml('Robin', '09/01/2027', '9').match(/<img /g) || []).length, 1);
// signed by whoever sends it, in their own sign-off style, and just the team when nobody is known
assert(html1.includes('Kind regards,<br><b style="color:#21477d">S. Sample</b><br><b style="color:#21477d">First Aid Team</b>') && /firstaidcpr\.oscarstraining@gmail\.com/.test(html1));
assert(m.classConfirmText('Robin', '09/01/2027', '9').includes('Kind regards,\nFirst Aid Team'));
assert(!m.classConfirmHtml('Robin', '09/01/2027', '9', {}, '<img src=x>').includes('<img src=x'));
assert(!m.classConfirmHtml('<b>x', '09/01/2027', '9').includes('<b>x'));
assert.equal(m.classConfirmSubject('09/01/2027', '2027-01-09'), 'Your First Aid and CPR class on Saturday 09/01/2027');
const fn = readFileSync(new URL('./edge/nex-send-class-confirm.ts', import.meta.url), 'utf8');
stripTypeScriptTypes(fn);
assert(!/draft\(|062235|11104627/.test(fn));
console.log('class confirmation email: ok');
