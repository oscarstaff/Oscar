-- READ ONLY. Applications at stage 'processed' with no processed, confirmed payment. On 19 Dec 2026: 3,264 (47 have payments in the queue but none processed; 3,217 have no payment in the queue at all, mostly older applications). For Sanny to review; nothing is changed.
select e.id, s.first_name, s.last_name, e.qualification_id, e.updated_at::date,
       (select count(*) from public.nex_payment_queue q where q.enrolment_id = e.id) queue_rows,
       (select coalesce(paid_total, 0) from public.nex_student_paid where student_id = e.student_id) paid_total
  from public.nex_enrolments e join public.nex_students s on s.id = e.student_id
 where e.deleted_at is null and e.stage = 'processed'
   and not exists (select 1 from public.nex_payment_queue q join public.nex_payments p on p.id = q.payment_id
                    where q.enrolment_id = e.id and q.processing_step = 'processed' and p.verify_status = 'confirmed' and p.voided_at is null)
 order by e.updated_at desc;
