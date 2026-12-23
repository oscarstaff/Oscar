-- Tests for lead-outside-sydney.sql, on a throwaway Postgres (run-lead-outside-sydney.sh). Made-up people only.
create role anon; create role authenticated;
create table public.nex_students (id int primary key, outside_sydney boolean default false, deleted_at timestamptz, writes int default 0);
create table public.nex_student_details (student_id int primary key references public.nex_students, address text, postcode text);
create function public.t_count() returns trigger language plpgsql as $$ begin if new.id = 9 then raise exception 'locked'; end if; new.writes := old.writes + 1; return new; end $$;
create trigger t_count before update on public.nex_students for each row execute function public.t_count();
insert into public.nex_students (id, outside_sydney) values (1, false), (2, null), (3, true), (4, false), (5, true), (9, false);
insert into public.nex_student_details values (5, 'Old', '2000');
\i :rule
\i :rule
create function public.t(what text, ok boolean) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok %', what; end $$;
create function public.o(i int) returns text language sql as $$ select coalesce(outside_sydney::text, 'null') || writes from public.nex_students where id = i $$;
select t('nobody is changed by running it', o(5) = 'true0');
select t('in, out, unknown', nex_outside_sydney('2000') = false and nex_outside_sydney(' 2780 ') and nex_outside_sydney('0800') and nex_outside_sydney('1235') = false and nex_outside_sydney('2003') is null and nex_outside_sydney('') is null and nex_outside_sydney(null) is null and nex_outside_sydney('44600') is null and nex_outside_sydney('abc') is null);
insert into nex_student_details values (1, 'A', '2500'), (2, 'B', '2000'), (3, 'C', '44600'), (4, 'D', null);
select t('insert: outside, Sydney over blank, overseas and blank left alone', o(1) = 'true1' and o(2) = 'false1' and o(3) = 'true0' and o(4) = 'false0');
update nex_students set outside_sydney = false where id = 1; update nex_student_details set address = 'E', postcode = '2500' where student_id = 1;
select t('a tick changed by hand stays while the postcode is the same', o(1) = 'false2');
update nex_student_details set postcode = '2780' where student_id = 1; select t('a new postcode decides again', o(1) = 'true3');
update nex_student_details set postcode = '2790' where student_id = 1; select t('the same answer writes nothing', o(1) = 'true3');
update nex_student_details set postcode = null where student_id = 1; select t('clearing it leaves the tick', o(1) = 'true3');
insert into nex_student_details values (4, 'D', '3000') on conflict (student_id) do update set postcode = excluded.postcode; select t('an upsert, as the form intake does', o(4) = 'true1');
insert into nex_student_details values (9, 'F', '2500'); select t('the tick is refused: the details are saved all the same', o(9) = 'false0' and (select postcode from nex_student_details where student_id = 9) = '2500');
select t('staff cannot run either function', not exists (select 1 from unnest(array['anon', 'authenticated']) r, unnest(array['public.nex_outside_sydney(text)', 'public.nex_details_zone()']) f where has_function_privilege(r, f, 'execute')));
select t('one trigger after running it twice', (select count(*) from pg_trigger where tgname = 'zz_details_zone') = 1);
