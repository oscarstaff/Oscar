-- run after aged_care_recur_tests.sql (run-aged-care-shift-times.sh). Fake names only. Card f2 is still due.
reset role;
select public.ok('old cards start as the same time for all', (select bool_and(orientation_same)::text from public.nex_batch_facilities), 'true');
update public.nex_batch_facilities set orientation_same = false, orientation_time = null, orientation_am = '09:00', orientation_pm = '14:00', start_time = '09:00', am_start = '07:00', am_end = '15:00', pm_start = '14:30', pm_end = '22:00' where id::text like '%f2';
set role authenticated; select public.who('a');
select public.ok('the next intake is made', public.try('f2', public.day(9)), 'made true');
select public.ok('the shift times and orientation times are copied; there is no single time', (select concat_ws('|', c.am_start, c.am_end, c.pm_start, c.pm_end, c.night_start is null, c.orientation_same, c.orientation_am, c.orientation_pm, c.orientation_time is null, c.start_time)
  from public.nex_batch_facilities c join public.nex_batches b on b.id = c.batch_id where c.facility_id = 'f0000000-0000-0000-0000-000000000002' and b.starts_on = public.day(9)), '07:00:00|15:00:00|14:30:00|22:00:00|t|f|09:00:00|14:00:00|t|09:00:00');
reset role;
select public.ok('grants are as before', concat_ws(' ', has_function_privilege('anon', 'public.nex_aged_care_rollover(uuid,date)', 'execute'), has_function_privilege('authenticated', 'public.nex_aged_care_rollover(uuid,date)', 'execute')), 'f t');
