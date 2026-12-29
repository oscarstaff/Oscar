-- Checks for class-placement-by-course.sql (THROWAWAY Postgres only). Made-up data.
\set ON_ERROR_STOP 1
create role anon; create role authenticated;
create table nex_qualifications (id uuid primary key, code text, doc_group text);
create table nex_enrolments (id uuid primary key, qualification_id uuid, class_needed text not null default 'full', placement_status text, stage text, deleted_at timestamptz);
create function q(n int) returns uuid language sql immutable as $$ select ('00000000-0000-0000-0000-00000000000' || n)::uuid $$;
insert into nex_qualifications values (q(1), 'CERT3-IS', 'care'), (q(2), 'CERT3-ECC', 'childcare'), (q(3), 'CERT3 Cookery', 'cookery'), (q(4), 'DIP-COMM', null), (q(5), 'FACPR', null);
create function ok(n text, got text, want text) returns void language plpgsql as $$ begin if got is distinct from want then raise exception 'FAIL %: got "%" wanted "%"', n, got, want; end if; raise notice 'ok %', n; end $$;
create function e(n int) returns uuid language sql immutable as $$ select (lpad(n::text, 8, '0') || '-0000-0000-0000-000000000000')::uuid $$;
create function s(i int) returns text language sql as $$ select class_needed || '|' || coalesce(placement_status, '-') || '|' || coalesce(stage, '-') from nex_enrolments where id = e(i) $$;
insert into nex_enrolments values (e(6), q(3), 'full', null, 'x', now()); insert into nex_enrolments (id, qualification_id, class_needed, placement_status, stage) values (e(1), q(1), 'full', 'plc_interested', 'processed'), (e(2), q(3), 'full', null, 'processed'), (e(3), q(3), 'full', 'plc_done', 'x'), (e(4), q(5), 'full', null, 'x'), (e(5), null, 'full', null, null), (e(7), q(4), 'full', 'plc_interested', 'x'), (e(8), q(2), 'full', null, 'x');
\i :s
\i :s
select ok('care untouched', s(1), 'full|plc_interested|processed'); select ok('cookery', s(2), 'none|confirmed_no_plc|processed'); select ok('Done is kept', s(3), 'none|plc_done|x'); select ok('First Aid keeps its class', s(4), 'full|confirmed_no_plc|x');
select ok('no course yet', s(5), 'full|-|-'); select ok('a removed one is left', s(6), 'full|-|x'); select ok('community services', s(7), 'none|confirmed_no_plc|x'); select ok('childcare untouched', s(8), 'full|-|x'); select ok('the copy has what they had', (select string_agg(coalesce(placement_status, '-'), ' ' order by id) from zz_course_takes_bak where id in (e(2), e(7))), '- plc_interested');
insert into nex_enrolments (id, qualification_id, placement_status) values (e(10), q(3), 'plc_interested'), (e(11), q(1), 'plc_interested'), (e(12), q(2), 'plc_nyc'), (e(13), q(5), null);
select ok('new cookery', s(10), 'none|confirmed_no_plc|-'); select ok('new Cert III', s(11), 'full|plc_interested|-'); select ok('new childcare', s(12), 'full|plc_nyc|-'); select ok('new First Aid', s(13), 'full|confirmed_no_plc|-');
update nex_enrolments set qualification_id = q(1) where id = e(10); select ok('the course was wrong: back to Full class, Not decided', s(10), 'full|-|-');
update nex_enrolments set qualification_id = q(3) where id = e(11); select ok('Cert III to cookery', s(11), 'none|confirmed_no_plc|-'); update nex_enrolments set qualification_id = q(1), class_needed = 'full', placement_status = 'plc_interested' where id = e(11); select ok('what the form said wins', s(11), 'full|plc_interested|-');
update nex_enrolments set class_needed = 'none', placement_status = 'confirmed_no_plc' where id = e(11); update nex_enrolments set qualification_id = q(2) where id = e(11); select ok('care to childcare keeps their answers', s(11), 'none|confirmed_no_plc|-'); update nex_enrolments set stage = 'hold' where id = e(2); select ok('other changes do nothing', s(2), 'none|confirmed_no_plc|hold');
select ok('nobody can call them', has_function_privilege('authenticated', 'nex_course_takes(uuid)', 'execute')::text || has_table_privilege('authenticated', 'zz_course_takes_bak', 'select')::text, 'falsefalse');
