-- NOT APPLIED. READ ONLY. Nothing here changes data, schema, functions or triggers. Run in the Supabase SQL editor, between 19:30 and 8:00 Sydney (Sanny's rule), and read the answer BEFORE
-- payments-routing-3-cleanup-stuck.sql. It lists the queue rows that file would mark as processed, and the look-alikes it will leave alone.
--
-- "Stuck" = a queue row still at draft_not_made, draft_made or ready_to_process, whose payment is confirmed, on an enrolment where ANOTHER confirmed payment that is already
-- processed has a NEWER paid_on. The application was processed after this payment arrived, so this one is part of it. If the processed payment is OLDER, this is a real
-- repeat payment waiting for Ready to Process and is left alone.

select now() at time zone 'Australia/Sydney' as sydney_now;   -- confirm it is between 19:30 and 8:00 before anything else

-- 1. How many rows each rule puts where (a count, no names)
with c as (
  select q.id, q.enrolment_id, q.processing_step, p.paid_on,
         exists (select 1 from public.nex_payment_queue q2 join public.nex_payments p2 on p2.id = q2.payment_id
                  where q2.enrolment_id = q.enrolment_id and q2.id <> q.id and q2.processing_step = 'processed' and p2.verify_status = 'confirmed' and p2.paid_on > p.paid_on) as newer_processed,
         exists (select 1 from public.nex_payment_queue q2 join public.nex_payments p2 on p2.id = q2.payment_id
                  where q2.enrolment_id = q.enrolment_id and q2.id <> q.id and q2.processing_step = 'processed' and p2.verify_status = 'confirmed' and p2.paid_on is not distinct from p.paid_on) as same_day_processed,
         exists (select 1 from public.nex_payment_queue q2 join public.nex_payments p2 on p2.id = q2.payment_id
                  where q2.enrolment_id = q.enrolment_id and q2.id <> q.id and q2.processing_step = 'processed' and p2.verify_status = 'confirmed' and p2.paid_on < p.paid_on) as older_processed
    from public.nex_payment_queue q join public.nex_payments p on p.id = q.payment_id
   where q.processing_step in ('draft_not_made', 'draft_made', 'ready_to_process') and p.verify_status = 'confirmed' and q.enrolment_id is not null)
select case when newer_processed then 'WILL BE MARKED processed (a newer payment of the enrolment is processed)'
            when same_day_processed then 'left alone: a processed payment on the same day (decide by hand)'
            when older_processed then 'left alone: a repeat payment, the processed one is older'
            else 'left alone: nothing processed on this enrolment' end as what, processing_step, count(*) as rows
  from c group by 1, 2 order by 1, 2;

-- 2. The rows that WOULD be marked, with the evidence. Row ids only; open the payment in Yatra to see who it is.
select q.id as queue_id, q.enrolment_id, q.processing_step, q.updated_by, p.paid_on as this_paid_on, p.amount as this_amount,
       (select max(p2.paid_on) from public.nex_payment_queue q2 join public.nex_payments p2 on p2.id = q2.payment_id
         where q2.enrolment_id = q.enrolment_id and q2.id <> q.id and q2.processing_step = 'processed' and p2.verify_status = 'confirmed' and p2.paid_on > p.paid_on) as newest_processed_paid_on
  from public.nex_payment_queue q join public.nex_payments p on p.id = q.payment_id
 where q.processing_step in ('draft_not_made', 'draft_made', 'ready_to_process') and p.verify_status = 'confirmed' and q.enrolment_id is not null
   and exists (select 1 from public.nex_payment_queue q2 join public.nex_payments p2 on p2.id = q2.payment_id
                where q2.enrolment_id = q.enrolment_id and q2.id <> q.id and q2.processing_step = 'processed' and p2.verify_status = 'confirmed' and p2.paid_on > p.paid_on)
 order by q.enrolment_id, p.paid_on;
