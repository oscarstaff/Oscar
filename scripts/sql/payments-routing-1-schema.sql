-- NOT APPLIED. Do NOT run on the live project (jcfgldqrdbfkgbixszds) until Sanny has said go.
-- Payments verification routing, STEP 1 of 2: columns and indexes only. Additive. No behaviour changes until payments-routing-2-logic.sql.
-- Run between 19:30 and 8:00 Sydney (the file refuses outside it). Safe to run twice. One transaction.
-- Read payments-routing-step0-read-only.sql first and paste the answers back.
--
-- nex_payments.auto_verified            true when a hub admin added the payment and the database verified it for them (set by trigger in step 2, never by the browser)
-- nex_payments.auto_verified_by / _at   who and when (the hub admin)
-- nex_payments.auto_review_by / _at     who in Accounts (or an admin) acknowledged it, and when. NULL _at = still to be reviewed (the banner counts these)
-- nex_payment_queue.instalment_no       which payment this is for its enrolment (1 = first, 2 = 2nd instalment, ...). Set by step 2 when the payment is verified. NULL = not worked out yet.
-- The app (payReady() in pipeline/pl-core.js) asks for these columns and hides the banner and the badge until they exist, so the app works before and after this step.

begin;
-- >>> sydney guard
do $$ begin
  if (now() at time zone 'Australia/Sydney')::time between time '08:00' and time '19:30' then
    raise exception 'Not now: run this between 19:30 and 8:00 Sydney time.';
  end if;
  -- the new columns are covered by the table-level grants. If a table were using column grants they would not be: stop and add the grants.
  if not (has_table_privilege('authenticated', 'public.nex_payments', 'SELECT') and has_table_privilege('authenticated', 'public.nex_payments', 'INSERT') and has_table_privilege('authenticated', 'public.nex_payments', 'UPDATE')
      and has_table_privilege('authenticated', 'public.nex_payment_queue', 'SELECT') and has_table_privilege('authenticated', 'public.nex_payment_queue', 'INSERT') and has_table_privilege('authenticated', 'public.nex_payment_queue', 'UPDATE')) then
    raise exception 'nex_payments or nex_payment_queue does not have table-level grants for authenticated. Read step0 query 5 first.';
  end if;
end $$;
-- <<< sydney guard

alter table public.nex_payments
  add column if not exists auto_verified    boolean not null default false,
  add column if not exists auto_verified_by text,
  add column if not exists auto_verified_at timestamptz,
  add column if not exists auto_review_by   text,
  add column if not exists auto_review_at   timestamptz;
comment on column public.nex_payments.auto_verified is 'True when a hub admin added this payment and it was verified at once for them (trigger zz_pay_auto_verify). Accounts check it later: see auto_review_*.';
comment on column public.nex_payments.auto_review_at is 'When Accounts (or an admin) acknowledged an auto-verified payment. NULL on an auto-verified payment = still to be reviewed.';

alter table public.nex_payment_queue add column if not exists instalment_no smallint;
comment on column public.nex_payment_queue.instalment_no is 'Which payment this is for its enrolment: 1 = first, 2 = 2nd instalment. Worked out when the payment is verified (nex_route_queue). NULL = not worked out yet.';

-- counting earlier processed payments of one enrolment
create index if not exists nex_pq_enrol_processed_idx on public.nex_payment_queue (enrolment_id) where processing_step = 'processed';
-- the Accounts banner and list
create index if not exists nex_pay_autoreview_idx on public.nex_payments (created_at) where auto_verified and auto_review_at is null;

notify pgrst, 'reload schema';
commit;
-- VERIFY:  select column_name from information_schema.columns where table_schema = 'public' and column_name in ('auto_verified','auto_verified_by','auto_verified_at','auto_review_by','auto_review_at','instalment_no') order by 1;   -- six rows
--          select indexname from pg_indexes where indexname in ('nex_pq_enrol_processed_idx','nex_pay_autoreview_idx');   -- two rows
-- ROLLBACK (only after step 2's rollback, which removes the triggers that use these columns):
--   drop index if exists public.nex_pay_autoreview_idx;  drop index if exists public.nex_pq_enrol_processed_idx;
--   alter table public.nex_payment_queue drop column if exists instalment_no;
--   alter table public.nex_payments drop column if exists auto_review_at, drop column if exists auto_review_by, drop column if exists auto_verified_at, drop column if exists auto_verified_by, drop column if exists auto_verified;
--   notify pgrst, 'reload schema';
