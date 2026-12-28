\set ON_ERROR_STOP 1
do $$ begin create role anon; exception when duplicate_object then null; end $$; do $$ begin create role authenticated; exception when duplicate_object then null; end $$; do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create schema extensions; create extension pgcrypto schema extensions; create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims', true), '')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
create table auth.sessions (id uuid primary key, user_id uuid); create table auth.webauthn_credentials (user_id uuid, created_at timestamptz);
create table auth.mfa_factors (id uuid primary key, user_id uuid, factor_type text, status text, secret text, created_at timestamptz default now());
grant usage on schema auth to authenticated; grant execute on all functions in schema auth to authenticated;
\i :chk
\i :chk
-- RFC 6238 test values (key 12345678901234567890), last 6 digits
do $$ declare k text := 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; begin
  assert nex_totp(k, 59/30) = '287082'; assert nex_totp(k, 1111111109/30) = '081804'; assert nex_totp(k, 1111111111/30) = '050471'; assert nex_totp(k, 1234567890/30) = '005924'; assert nex_totp(k, 2000000000/30) = '279037'; assert nex_totp(k, 20000000000/30) = '353130';
  assert nex_totp('{"enc":1}', 1) is null and nex_totp(null, 1) is null; end $$;
insert into auth.sessions values ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-0000000000a2','00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-00000000000b');
insert into auth.mfa_factors values ('00000000-0000-0000-0000-0000000000fa','00000000-0000-0000-0000-00000000000a','totp','verified','GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'), ('00000000-0000-0000-0000-0000000000fb','00000000-0000-0000-0000-00000000000b','totp','verified','JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP');
create function be(u text, s text, extra jsonb default '{}') returns void language sql as $$ select set_config('request.jwt.claims', (jsonb_build_object('sub','00000000-0000-0000-0000-00000000000'||u,'session_id','00000000-0000-0000-0000-0000000000'||s,'aal','aal1')||extra)::text, false) $$;
create function code(d int default 0, k text default 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ') returns text language sql as $$ select nex_totp(k, floor(extract(epoch from clock_timestamp())/30)::bigint + d) $$;
do $$ declare w text; begin
  if extract(epoch from clock_timestamp())::int % 30 > 25 then perform pg_sleep(6); end if;
  perform be('a','a1'); assert not nex_second_step_ok(); assert nex_check_code(code(5))->>'why' = 'wrong'; assert nex_check_code('12a')->>'why' = 'wrong'; assert nex_check_code(null)->>'why' = 'wrong'; assert nex_check_code(code(0,'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'))->>'why' = 'wrong', 'someone else''s code'; assert not nex_second_step_ok();
  assert (nex_check_code(code())->>'ok')::boolean; assert nex_second_step_ok(), 'this sign-in is done'; assert (select count(*) from auth.sessions) = 3, 'nobody is signed out';
  perform be('a','a2'); assert not nex_second_step_ok(), 'another sign-in of the same person is not'; assert nex_check_code(code())->>'why' = 'used'; assert nex_check_code(code(-1))->>'why' = 'used'; assert (nex_check_code(code(1))->>'ok')::boolean, 'the next code works';
  perform be('b','a1'); assert not nex_second_step_ok(), 'another person with that session id is not'; assert nex_check_code(code())->>'why' = 'none', 'a session that is not theirs';
  perform be('b','b9'); assert nex_check_code(code(0,'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'))->>'why' = 'none', 'an ended sign-in';
  perform be('b','b1'); for i in 1..10 loop assert nex_check_code('x')->>'why' = 'wrong'; end loop; assert nex_check_code(code(0,'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'))->>'why' = 'rate', 'even a right code waits'; perform be('a','a1'); assert nex_check_code('x')->>'why' = 'wrong', 'only that person waits';
  update nex_code_tries set at = at - interval '11 minutes'; perform be('b','b1'); assert (nex_check_code(code(0,'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'))->>'ok')::boolean;
  insert into nex_code_tries (user_id, factor_id, at) select '00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-0000000000fb', now() - interval '2 hours' from generate_series(1,25); assert nex_check_code(code(1,'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'))->>'why' = 'rate', '30 in a day';
  perform be('a','a1'); update nex_code_ok set ok_at = now() - interval '17 hours' where session_id::text like '%a1'; assert not nex_second_step_ok(), '16 hours'; update nex_code_ok set ok_at = now(); assert nex_second_step_ok();
  update auth.mfa_factors set secret = '{"enc":1}' where id::text like '%fa'; assert nex_check_code('123456')->>'why' = 'none';
  delete from auth.mfa_factors where id::text like '%fa'; assert not nex_second_step_ok(), 'an admin''s reset ends it'; insert into auth.mfa_factors values ('00000000-0000-0000-0000-0000000000fc','00000000-0000-0000-0000-00000000000a','totp','verified','GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'); assert not nex_second_step_ok(), 'a new app needs a new code';
  perform be('a','a1','{"aal":"aal2"}'); assert nex_second_step_ok(); perform be('a','a1', jsonb_build_object('amr', jsonb_build_array(jsonb_build_object('method','passkey','timestamp',floor(extract(epoch from now()))::bigint)))); assert nex_second_step_ok(), 'a passkey still counts';
  perform set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000a","session_id":"zz"}',false); assert not nex_second_step_ok(); assert nex_check_code('123456')->>'why' = 'none'; perform set_config('request.jwt.claims','',false); assert not nex_second_step_ok(); assert nex_check_code('123456')->>'why' = 'none';
  assert not has_table_privilege('authenticated','nex_code_ok','select,insert,update,delete') and not has_table_privilege('authenticated','nex_code_tries','select,insert,update,delete') and not has_table_privilege('anon','nex_code_ok','select,insert,update,delete');
  assert not has_function_privilege('authenticated','nex_totp(text,bigint)','execute') and not has_function_privilege('anon','nex_check_code(text)','execute') and has_function_privilege('authenticated','nex_check_code(text)','execute');
end $$;
do $$ begin raise notice 'ok own-code-check: all passed'; end $$;
