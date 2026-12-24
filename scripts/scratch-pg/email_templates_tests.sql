-- Scratch checks for email-templates.sql (THROWAWAY Postgres only). Made-up data.
\set ON_ERROR_STOP 1
create role anon; create role authenticated; create role service_role bypassrls; grant usage on schema public to anon, authenticated, service_role;
create function g(k text) returns boolean language sql as $$ select coalesce(current_setting('t.' || k, true), '') = 'on' $$;
create function public.nex_open() returns boolean language sql as $$ select g('open') $$; create function public.yatra_lock_ok() returns boolean language sql as $$ select g('lock') $$;
create function public.is_current_user_hub_admin() returns boolean language sql as $$ select g('hub') $$; create function public.current_staff_name() returns text language sql as $$ select 'Test Staff'::text $$;
create function public.nex_view_only_guard() returns trigger language plpgsql as $$ begin if g('vo') then raise exception 'view-only'; end if; if tg_op = 'DELETE' then return old; end if; return new; end $$;
create table public.nex_audit (table_name text, action text); create function public.nex_audit_row() returns trigger language plpgsql security definer as $$ begin insert into public.nex_audit values (tg_table_name, tg_op); return coalesce(new, old); end $$;
\i :rule
\i :rule
create function public.try(who text, flags text, q text, want text) returns void language plpgsql as $$ declare n int; got text; f text;
begin
  foreach f in array array['open','lock','hub','vo'] loop perform set_config('t.' || f, case when f = any (string_to_array(flags, ',')) then 'on' else '' end, true); end loop;
  begin execute 'set local role ' || who; execute q; get diagnostics n = row_count; got := n::text; exception when others then got := 'refused'; end;
  execute 'reset role'; if got is distinct from want then raise exception 'FAIL % [%] %: got % wanted %', who, flags, q, got, want; end if; raise notice 'ok % [%] % -> %', who, flags, left(q, 60), got;
end $$;
\set b '''Dear [First name], this is long enough.'''
select try('authenticated','open,lock','insert into nex_email_templates(id,subject,body) values (''welcome'',''Hello'',''Dear [First name], this is long enough.'')','refused');
select try('anon','open,lock,hub','insert into nex_email_templates(id,subject,body) values (''welcome'',''Hello'',''Dear [First name], this is long enough.'')','refused');
select try('authenticated','open,hub','insert into nex_email_templates(id,subject,body) values (''welcome'',''Hello'',''Dear [First name], this is long enough.'')','refused');
select try('authenticated','open,lock,hub,vo','insert into nex_email_templates(id,subject,body) values (''welcome'',''Hello'',''Dear [First name], this is long enough.'')','refused');
select try('authenticated','open,lock,hub','insert into nex_email_templates(id,subject,body) values (''other'',''Hello'',''Dear [First name], this is long enough.'')','refused');
select try('authenticated','open,lock,hub','insert into nex_email_templates(id,subject,body) values (''welcome'',E''Hello\nBcc: x'',''Dear [First name], this is long enough.'')','refused');
select try('authenticated','open,lock,hub','insert into nex_email_templates(id,subject,body) values (''welcome'',''Hello'',''short'')','refused');
select try('authenticated','open,lock,hub','insert into nex_email_templates(id,subject,body,updated_by) values (''welcome'',''Hello'',''Dear [First name], this is long enough.'',''Somebody Else'')','1');
select try('authenticated','open,lock','select * from nex_email_templates','1'); select try('authenticated','lock','select * from nex_email_templates','0'); select try('anon','open,lock,hub','select * from nex_email_templates','refused'); select try('service_role','','select * from nex_email_templates','1');
select try('authenticated','open,lock','update nex_email_templates set subject = ''Changed''','0'); select try('authenticated','open,lock','delete from nex_email_templates','0'); select try('service_role','','update nex_email_templates set subject = ''Changed''','refused');
select try('authenticated','open,lock,hub','update nex_email_templates set subject = ''Changed'', updated_by = ''Nobody''','1');
do $$ begin if (select updated_by from nex_email_templates) <> 'Test Staff' then raise exception 'FAIL stamp'; end if; raise notice 'ok the name comes from the sign-in'; end $$;
select try('authenticated','open,lock,hub','delete from nex_email_templates','1');
do $$ begin if (select string_agg(action, ',') from nex_audit) <> 'INSERT,UPDATE,DELETE' then raise exception 'FAIL audit'; end if; raise notice 'ok every change is in the audit'; end $$;
