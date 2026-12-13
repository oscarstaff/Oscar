-- NOT APPLIED. OPTIONAL. Needs Sanny's go-ahead; run between 19:30 and 8:00 Sydney. Safe to run twice. Changes only words in the Admin status list, no student data.
-- The app does NOT need this: since the four-word rule (Not decided, Yes, No, Done) Yatra fixes the Placement status words in code (PLC_STATUS in pl-core.js) and ignores what the Admin list
-- holds for this list, and the Admin screen no longer shows it. This file only tidies the stored list so nothing else that reads it (a report, a future screen) shows the old words.
-- The stored keys do not change, so no enrolment or payment row is touched:  plc_nyc = Not decided, plc_interested = Yes, confirmed_no_plc = No, plc_done = Done.
-- plc_not_required is hidden (active = false), not deleted.
-- NOT touched: the separate list "Payment queue statuses" (context payment_queue). It has its own entries with the words "Confirmed no PLC" and similar, shown on the Payments page as the queue status.
begin;
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.'; end if;
end $$;
update public.nex_status_options set label = 'Not decided', position = 1, active = true where context = 'placement_queue' and key = 'plc_nyc';
update public.nex_status_options set label = 'Yes',         position = 2, active = true where context = 'placement_queue' and key = 'plc_interested';
update public.nex_status_options set label = 'No',          position = 3, active = true where context = 'placement_queue' and key = 'confirmed_no_plc';
update public.nex_status_options set label = 'Done',        position = 4, active = true where context = 'placement_queue' and key = 'plc_done';
update public.nex_status_options set active = false                                     where context = 'placement_queue' and key = 'plc_not_required';
commit;
-- VERIFY: select key, label, position, active from public.nex_status_options where context = 'placement_queue' order by position;
-- ROLLBACK: put the old labels back by hand from Admin (the previous words were: plc_interested "Plc Interested", plc_nyc "PLC NYC", plc_done "Plc Completed", confirmed_no_plc "Confirmed no PLC", plc_not_required "Placement Not Required"; check against the Admin list before running this file, if they differ).
