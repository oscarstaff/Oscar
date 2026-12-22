// Only hub admins may change the lock for everyone: on the lock screen, on the Admin card, and in the database.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const js = fs.readFileSync('pipeline/pl-lock.js', 'utf8'), sql = fs.readFileSync('scripts/sql/yatra-lock-hub-only.sql', 'utf8');
const line = js.match(/^const hrsAdmin = .*$/m)[0], can = (me, s) => new Function('ME', 's', line + ' return hrsAdmin(s);')(me, s);
assert.equal(can({ admin: true, hub: false }, { admin: false }), false, 'a Yatra admin does not see the switches');
assert.equal(can({ admin: true, hub: true }, { admin: true }), true); assert.equal(can({ admin: false, hub: false }, { admin: true }), true, 'before the profile has loaded, the database says who');
assert.equal((js.match(/if \(!ME\.hub\) return showError/g) || []).length, 2, 'both handlers on the Admin card check it');
assert.equal((js.match(/lockIf\(ME\.hub, LOCK\.hub\)/g) || []).length, 2);
assert.doesNotMatch(js, /ME\.admin/);
assert.equal((sql.match(/is_current_user_hub_admin\(\)/g) || []).length >= 4, true); assert.match(sql, /not in \('', 'service_role'\)/);
console.log('ok  only hub admins can change the lock for everyone');
