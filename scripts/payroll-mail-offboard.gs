// ===== OFFBOARDING EMAIL: add this to the script that already sends the shift and leave emails =====
//
// 1. Open that project in script.google.com, signed in to the payroll Gmail.
// 2. Paste this whole block at the very bottom of the file.
// 3. Find   function doPost(e){   and, a line or two under it,   const d = JSON.parse(e.postData.contents);
//    Add this line straight after it:
//        if(d.action === 'sendOffboardEmail') return _offboardEmail(d);
// 4. Save, then Deploy > Manage deployments > pencil > Version: New version > Deploy. The address stays the same.
//
// It has its own check, so it needs no password: the database is asked, with the sender's own Oprs EMS sign-in, whether they are a hub admin with their code confirmed,
// who the person is and what their email address is. Nothing in the request can choose the address. (The key below is the public one that is in the web pages too.)
var OFB_URL = 'https://kokvtrlhdbxwtbcppzuo.supabase.co/rest/v1/';
var OFB_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imtva3Z0cmxoZGJ4d3RiY3BwenVvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc2NTQxMjQsImV4cCI6MjExMzIzMDEyNH0.zt0BUhXnh6Kv3dXY87dxJp2b-7UDI-65ugXZ39pY2io';
function _offboardEmail(d){
  var out = function(o){ return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); };
  var no = function(m){ return out({ ok:false, message:m }); };
  try{
    var tok = String(d.sbAccessToken || ''), id = String(d.id || '');
    if(!tok || tok.length > 4000) return no('Your session has ended. Open Oprs EMS again from Nexus.');
    if(!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) return no('Pick the last day first.');
    var subject = String(d.subject || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200), body = String(d.body || '').replace(/\r\n?/g, '\n').trim().slice(0, 7900);
    if(!subject || body.length < 20) return no('The subject and message cannot be empty.');
    var ask = function(path, post){
      var r = UrlFetchApp.fetch(OFB_URL + path, { method: post ? 'post' : 'get', headers:{ apikey:OFB_KEY, Authorization:'Bearer ' + tok }, contentType:'application/json', payload: post ? JSON.stringify(post) : undefined, muteHttpExceptions:true });
      if(r.getResponseCode() >= 300) throw new Error('refused');
      return JSON.parse(r.getContentText() || 'null');
    };
    var hub = false; try{ hub = ask('rpc/is_current_user_hub_admin', {}) === true && (ask('rpc/nex_mfa_required', {}) === false || ask('rpc/nex_second_step_ok', {}) === true); }catch(e){}
    if(!hub) return no('Only hub admins can send this, with their 6-digit code confirmed in Nexus.');
    var row = ask('staff_offboarding?id=eq.' + id + '&status=eq.scheduled&select=staff_name')[0];
    if(!row) return no('This is already finished or cancelled.');
    var them = ask('staff_credentials?staff_name=eq.' + encodeURIComponent(row.staff_name) + '&select=email')[0], to = String((them && them.email) || '').trim();
    if(!/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(to) || /\.local$/i.test(to)) return no('There is no email address on their staff profile.');
    if(MailApp.getRemainingDailyQuota() < 1) return no('The payroll Gmail has reached its daily sending limit. Try again tomorrow.');
    GmailApp.sendEmail(to, subject, body, { name:'Oscars Training Centre', htmlBody:_offboardHtml(body) });
    var noted = true; try{ ask('rpc/staff_offboard_emailed', { p_id:id, p_to:to, p_subject:subject, p_body:body }); }catch(e){ noted = false; }
    return out({ ok:true, to:to, noted:noted });
  }catch(err){ return no('The payroll Gmail did not send it. Try again.'); }
}
// plain, like an email typed by hand: paragraphs, and "* " lines as a list
function _offboardHtml(text){
  var esc = function(s){ return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#222222">' + text.split(/\n{2,}/).map(function(p){
    var h = '', open = '';
    p.split('\n').forEach(function(l){ var li = /^\* (.*)$/.exec(l), k = li ? 'ul' : 'p';
      if(k !== open){ if(open) h += '</' + open + '>'; h += k === 'ul' ? '<ul style="margin:0 0 14px;padding-left:24px">' : '<p style="margin:0 0 14px">'; open = k; } else if(k === 'p') h += '<br>';
      h += li ? '<li style="margin:0 0 4px">' + esc(li[1]) + '</li>' : esc(l); });
    return h + '</' + open + '>';
  }).join('') + '</div>';
}
