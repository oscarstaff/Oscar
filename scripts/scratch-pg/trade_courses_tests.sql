-- Checks for trade-courses.sql (THROWAWAY Postgres only).
\set ON_ERROR_STOP 1
create table nex_qualifications (id uuid primary key default gen_random_uuid(), code text not null unique, name text not null, default_fee numeric, active boolean not null default true, position int not null default 0, doc_group text);
create table nex_doc_types (id uuid primary key default gen_random_uuid(), group_key text not null, name text not null, note text, position int not null default 0, active boolean not null default true, only_if text check (only_if in ('care_work', 'optional')));
create function ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok %', n; end $$;
insert into nex_qualifications (code, name, doc_group) values ('BUILD-CON', 'Building and Construction', 'building'); insert into nex_doc_types (group_key, name) values ('building', 'Reference letters'), ('cookery', 'Payslips');
\i :rule
\i :rule
select ok('15 courses, once', (select count(*) || '/' || count(distinct name) from nex_qualifications), '15/15');
select ok('every course has a list that asks for the form, a passport and a USI number', (select count(*)::text from nex_qualifications q where q.doc_group <> 'building' and (select count(*) from nex_doc_types t where t.group_key = q.doc_group and t.name in ('Enrolment form', 'Passport', 'USI number') and t.only_if is null) <> 3), '0');
select ok('each document once per list, in its own place', (select count(*)::text from (select 1 from nex_doc_types group by group_key, name having count(*) > 1 union all select 1 from nex_doc_types group by group_key, position having count(*) > 1) x), '0');
select ok('sizes', (select string_agg(g || ' ' || n || '/' || o, ', ' order by g) from (select group_key g, count(*) n, count(*) filter (where only_if = 'optional') o from nex_doc_types where group_key not in ('building', 'cookery') group by 1) x), 'aircon 15/1, automotive 11/1, baking4 12/0, beauty 13/2, landscaping 15/2, mechanical 14/2, mentalhealth 9/1, roofing 12/1, security 10/1, youthwork 10/1');
select ok('renamed, no fee made up', (select name || ' ' || (select count(default_fee) from nex_qualifications) from nex_qualifications where code = 'BUILD-CON'), 'Certificate IV in Building and Construction 0');
insert into nex_doc_types (group_key, name) values ('kitchen', 'Passport');
\i :more
\i :more
select ok('27 courses, once', (select count(*) || '/' || count(distinct name) from nex_qualifications), '27/27');
select ok('the new lists are whole', (select string_agg(g || ' ' || n || '/' || o, ', ' order by g) from (select group_key g, count(*) n, count(*) filter (where only_if = 'optional') o from nex_doc_types where group_key in ('hair', 'glazing', 'massage', 'training', 'realestate') group by 1) x), 'glazing 12/0, hair 11/0, massage 14/3, realestate 9/1, training 9/0');
select ok('no document or place twice, no course without a list', (select count(*)::text from (select 1 from nex_doc_types group by group_key, name having count(*) > 1 union all select 1 from nex_doc_types group by group_key, position having count(*) > 1 union all select 1 from nex_qualifications q where not exists (select 1 from nex_doc_types t where t.group_key = q.doc_group)) x), '0');
