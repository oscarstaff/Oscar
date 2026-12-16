# Yatra architecture

Last updated: 16 Dec 2026. Yatra is the student tracker for Oscars Training Centre (leads, students, enrolments, payments, classes, placement). It is one web page, `nex.html`, plus plain JavaScript files in `pipeline/`, talking straight to Supabase (project `jcfgldqrdbfkgbixszds`). There is no build step and no server of our own.

**Keep this file current.** If a change adds a file, a table or a column, or changes a rule below, update this file in the same PR.

## 1. How the app loads

- `index.html` is the hub. Its Yatra card opens `nex.html?v=N`. **Bump N on every change** to anything Yatra loads; it is the cache-buster for every file.
- `nex.html` holds the page shell, CSS and a small loader. The loader reads `PL_FILES` (around line 1526) and loads `pipeline/<name>.js` one after another.
- All the `pl-*.js` files share **one global scope**, so order matters: `pl-core` first, `pl-start` last. Adding a file = create it and add its name to `PL_FILES`.
- The page has a Content-Security-Policy that lists the loader script by its sha256. If you edit the loader, `node scripts/check.mjs` prints the new hash.
- `scripts/check.mjs` runs on every PR (`.github/workflows/check.yml`). It checks for merge-conflict markers, that every script parses, the CSP hash, that `pl-core` is first and `pl-start` last, and that the loader list matches the files on disk.

## 2. File map (`pipeline/`)

In load order.

| File | What it does |
|---|---|
| `pl-core` | Constants, team rules (`canPay()` and friends), helpers, sign-in, `api()`, the journaled writes `ins / upd / del` that feed Undo, the view-only lock |
| `pl-ui` | Reference lists, status pill, toast / modal / `formModal` / `fieldHtml` / `readFields`, student picker, existing-person lookup |
| `pl-router` | Hash router, tabs, press feedback, `boot()` |
| `pl-students` | Overview, Leads / Students / Search lists, the student record (tabs including Money) |
| `pl-payments` | Payments list, Drafts (New, Ready to Process) and Processed queue, Edit payment, the Accounts review of payments a hub admin added, Move / Void / Restore / Delete a payment (`pm*`) |
| `pl-firstaid` | First Aid and CPR class days and the seat map |
| `pl-placement` | Placement requests, placements, facilities, blacklist |
| `pl-map` | Map of aged care facilities |
| `pl-batches` | Placement batches: a batch is a start date, each aged care is a card with AM / PM / Night quotas, students are placed on a card with a shift. Cards take the operator's `brand_color` |
| `pl-readyq` | Placement Ready list, On hold list, each student's placement profile |
| `pl-tasks` | Task Manager |
| `pl-admin` | Admin tab: status lists, qualifications, agents, audit |
| `pl-staff` | Who am I as staff (`loadMe`, team) |
| `pl-quizzes` | Quizzes: taking them, and admin Manage (access, results, retakes, CSV report, edit questions, publish, delete) plus the quiz builder (manual or AI via the generate-quiz edge function). "Make quiz" is on Documents |
| `pl-profile` | Documents (admins upload and delete; files live in private Google Drive via the Apps Script web app, so the CSP allows `script.google.com`), Profile, Team achievements, Staff profile view |
| `pl-teamreport` | Team report |
| `pl-faq` | Pip FAQ questions and help panel |
| `pl-convreport` | Conversion report |
| `pl-calls` | Call Log (copied from Nexus) |
| `pl-logbooks` | Logbook receipts |
| `pl-classes` | Class attendance, booking a lead into a class, no-show follow-ups |
| `pl-pip` | Pip, the pixel Tibetan mastiff |
| `pl-motion` | Sliding tabs and page arrivals (the v32 motion pass in `nex.html` sets the timings: pages arrive over 360ms, Glass pages also materialise, a placeholder stays at least 450ms, `SK_MIN` in `pl-router.js`) |
| `pl-security` | Two-step login check, the code card (`stepUpCode`) and the Admin security card |
| `pl-signin` | Yatra's own sign-in page (name, password, authenticator code or set-up) and Sign Out |
| `pl-lock` | Opening-hours lock: the lock screen overlay, the checks that decide it (`lockCheck`, `lockPaint`, `lockStart`, `lockMsgFor`), all its wording (`HRS_TEXT`), and the Admin card (`lockCard`, `bindLock`) |
| `pl-live` | Live updates (listens to `nex_live_ping`) |
| `pl-start` | Starts the app once every route is registered. Always last |

`theme.js` is separate (colours and theme).

Training (quizzes) and Documents no longer exist in Nexus (`index.html`, `nexus-*.js`). They live only in Yatra (`pl-quizzes`, `pl-profile`). Old Nexus links to them land on Home. Staff need Yatra access to take quizzes.

Other things in the repo:
- `scripts/edge/` : Supabase edge functions that send email (`nex-send-welcome`, `nex-send-followup`, `nex-send-class-confirm`, `nex-send-placement-docs`, plus the email templates). Emails are plain HTML, not designed, never text-only, with the key parts highlighted.
- `scripts/*.gs` : Google Apps Script files (mail relays and the form-sync scripts for the enrolment and self-placement forms). These are pasted into Apps Script by hand and redeployed; merging a PR does not update them.
- `scripts/sql/` : SQL kept for reference.
- `scripts/test-clock.mjs` : date-logic test.

## 3. Database (Supabase)

Everything the app uses is a `nex_` table, reached through PostgREST with the staff member's own login. Row-level security and triggers decide what each team can change.

### How the main tables link

```
nex_students ─┬─< nex_enrolments ─┬─< nex_payments ──< nex_payment_queue
              │    (one per       ├─< nex_refunds
              │     course)       ├─< nex_class_bookings >─ nex_class_sessions
              │                   ├─< nex_followups
              │                   ├─< nex_enrolment_docs >─ nex_doc_types
              │                   ├─< nex_placement_requests >─ nex_facilities
              │                   └─< nex_placements >─ nex_batches / nex_batch_facilities / nex_facilities
              ├─< nex_payments        (student_id as well as enrolment_id)
              ├─< nex_student_details, nex_student_notes
              └─< nex_class_bookings, nex_followups
nex_enrolments >─ nex_qualifications, nex_agents
```

**Class needed** (`nex_enrolments.class_needed`, text, not null, default `full`, check `full` / `fcpr_mh` / `none`, SQL in `scripts/sql/class-needed.sql`, not applied until Sanny approves): per enrolment, `full` = a normal class, `fcpr_mh` = First Aid, CPR and Manual Handling only, `none` = no class needed. It changes only the Conversion report (`classDoneFor` and `classPersonFor` in `pl-classes.js`) and, if Part 2 of the SQL is ever applied, the book-a-class chase. It is not used by the placement or document checks (`nex_placement_*`, `nex_enrol_stage_rules`), which are unchanged. Run the SQL before merging the app: the report query selects the column.

A student can have several enrolments. A payment belongs to an enrolment (and also carries the student). One shared bank payment for two students is two rows, one per student.

### Contact details: the record is the one source

`nex_students` holds a person's name, phone and email. A class booking (`nex_class_bookings`), logbook receipt (`nex_logbook_receipts`) or call (`call_log`) with a `student_id` is shown, searched, exported, duplicate-checked and emailed with the record's **current** values (`ctApplyBooking`, `ctApplyReceipt`, `callName` in the app; the same rule in the email edge functions). A new linked entry does store a snapshot of the record's values as they were when it was made; later changes to the record are never copied into it. The stored columns stay "as entered" and are the fallback, field by field, when the record value is blank or the record is archived or unreadable. A call always shows the number that was logged. Calls made on someone's behalf (`call_log.for_other`) keep the caller's own name and number.

- Second email: `nex_students.email2`; a booking picks it with `use_email2` (a choice, not a copied address).
- Once an entry has a `student_id`, only Yatra admins can change or remove it (trigger `zz_contact_link_guard`). Adding a first link is open.
- SQL: `scripts/sql/contact-single-source.sql`. Until it is run, the app hides the second email and "Calling for someone else" (`ctReady()`).
- Release order: the SQL first, then deploy the three edge functions (`nex-send-class-confirm`, `nex-send-placement-docs`, `nex-send-welcome`) and merge the app close together, outside opening hours.

### Placement status on the enrolment

- **`nex_enrolments.placement_status`** (text; check: `plc_interested`, `plc_nyc`, `plc_done`, `confirmed_no_plc`) is the one Placement status. It belongs to the enrolment, not to a payment, and can be set before any payment. Staff see four words, fixed in code (`PLC_STATUS` in `pl-core.js`, applied over the Admin list in `loadRef`, so the Admin screen does not show this list): **Not decided** = `plc_nyc`, **Yes** = `plc_interested`, **No** = `confirmed_no_plc`, **Done** = `plc_done`. The stored keys are the old ones, nothing was rewritten, and the old `plc_not_required` was removed. A blank status is shown as Not decided and stays blank in the database (picking Not decided on a blank status is treated as no change, so an unrelated save never turns a blank into Not decided). The dropdowns have no empty choice. New lead and New enrolment start on Yes; for a person already in Yatra, the preselected Yes is "not filled in" and never overwrites.
- **Who can change it: anyone with Yatra access.** No team check, no `canX()`, no guard trigger. Only view-only (`LOCK.vo`) and the opening-hours lock apply. Saving it sends no email.
- **Evershine class entry rule** (database trigger `nex_plc_sync_booking`, step 4): when a person enters class (booking INSERT) or the booking's Placement plan flag changes, the status of the enrolment THE BOOKING BELONGS TO is set to match the flag (Yes -> `plc_interested`, No -> `confirmed_no_plc`, Done -> `plc_done`), including over a blank or Not decided. The flag wins. A flag that is not set does nothing. A booking with no enrolment follows only when the student has exactly one live enrolment, otherwise nothing changes. It does nothing while the "documents are back" rule runs, and a refused write never fails the booking. Staff can change the status afterwards. Policy (decided): the "documents are back" trigger (`zz_plc_back_enrol`) runs for every Yatra user whenever the status changes to Yes, and it writes the booking's flag to yes without going through the Evershine flag guard (`nex.flag_bypass`); that is how staff putting a student back on Yes also corrects the booking. Activity reads "placement status: A -> B (Evershine class entry: placement plan flag X)", worked out in the app (`plcClassEntry`, `pl-students.js`) from the audit rows of the enrolment and the booking written in the same save. A flag INSERT always counts; a flag UPDATE counts only when the new status is not Yes, because a staff member's own change to Yes makes the back trigger write the flag to yes in the same save and must not read as a class entry. So an Evershine flag update to Yes is not labelled in Activity.
- Where it is set: the enrolment card on the student's Enrolments and payments tab (Placement status, Change, beside Class needed), Edit enrolment (Class and placement block) and New lead. The Payments drawer shows it read only. The Payments list has no Placement column any more.
- **Placement documents off:** No (`confirmed_no_plc`) and Not decided (`plc_nyc`) switch placement documents off (`PLC_OFF` / `plcOff` in `pl-core`, the same rule as the database function `nex_plc_off`, which also still lists the retired `plc_not_required`). A blank status does not switch them off. The student leaves the Placement Ready list. If the student already has a live placement (not withdrawn, cancelled, denied, not accommodated or rejected), choosing No or Not decided shows a warning on the first Save and saves on the second ("Save anyway"); the placement itself is not touched. Yes and Done bring the documents back; a change to Yes also puts the booking's Placement plan back to Yes and removes a skipped placement-documents email row (`zz_plc_back_enrol`).
- **Stage stays the path.** Stage `placement` is set by the database when a placement gets a batch (trigger `nex_placement_stage_sync`, skips certificate issued, hold and blended) and put back by `nex_placement_stage_revert` when the last live batch placement ends. Placement status never changes Stage, and `nex_enrol_stage_rules` fires only on a change of stage.
- **Placement email rule** (#274, `psPlacementState` in `pl-placement.js`) reads the status through `psPlcOf`: Yes = yes; Not decided, No and Done = no; blank = unknown. Outside Sydney, a student at any "no" value gets no send-the-email hint. Sydney: ready when the status is Yes, paid at least `placement_min_paid`, attended a non-renewal class or has First Aid held, and no email sent or skipped yet. Outside Sydney: a hint once paid at least the minimum and the status is not "no". `class_only` students are never prompted. Nothing is sent by itself: the Placement team presses Review and send (`nex-send-placement-docs`, `student_id` mode).
- `nex_enrolments.has_first_aid` (already holds First Aid and CPR) and `nex_students.course_type` ('full' / 'class_only', about the person) come from `scripts/sql/placement-status-enrolment.sql`, which no longer creates the old Yes / No `plc_status` (replaced by `placement_status`, never applied). Booking a class never creates or changes an enrolment and never overwrites a Course type already on the record (`psCourseOf`, `psSaveCourse` in `pl-classes.js`).
- **Readiness flags** (`psReady()` in `pl-core.js`, asked once, again after 5 minutes if the column was missing): `PS.plc` = `placement_status` exists (shows the Placement status control); `PS.ready` = `has_first_aid` and `course_type` exist (First Aid held, Course type; the placement email prompt needs both). Until the SQL is run the app hides the controls and shows no error.
- **Database side** (SQL files in `scripts/sql/`, all NOT APPLIED until Sanny says go, each step at night 19:30 to 8:00 Sydney): `placement-status-enrolment-step0-read-only.sql`, `-move.sql` (step 1 column and backups, step 2 backfill from each enrolment's newest queue row, step 3 temporary queue-to-enrolment mirror for old open tabs), `-labels.sql` (optional: tidies the stored Admin words), `-step4-switch.sql` (`nex_plc_off_enrol` reads the enrolment, `zz_plc_back_enrol` replaces `t_plc_back`, `nex_plc_sync_booking` (Evershine class entry rule) and `nex_plc_on_queue_insert` write the enrolment, temporary enrolment-to-queue mirror), `-verify.sql`, `-retire.sql` (about two weeks after the app is live: mirrors removed, `nex_payment_queue.placement_status` renamed to `placement_status_retired`, not dropped). Release: SQL steps 1 to 4 first, then merge the app.
- Shown on the Overview (`psMailLoad`, `psMailCard`; a student already on the older Placement plan box is left off it) and on the student's placement email section.

### Other tables worth knowing

- History and logs: `nex_audit` (every change, written by trigger), `nex_status_history`, `nex_email_log`, `nex_view_log`, `nex_enrolment_form_log`, `nex_enrolment_merge_log` (rows hidden by the 19 Nov 2026 duplicate-enrolment merge, kept so it can be undone).
- Opening-hours lock (Dec 2026, see section 5): `yatra_lock_config` (one row: mode off / warn / on, hours, grace seconds, require published, only teams), `yatra_lock_passes` (one-day passes), `yatra_lock_exempt` (overseas people), `yatra_lock_log` (who was or would have been locked). Plus `roster_shifts.is_remote` / `remote_set_by` / `remote_set_at`.
- Settings and lists: `nex_config` (includes the `view_only` switch), `nex_status_options`, `nex_qualifications`, `nex_agents`, `nex_trainers`, `nex_doc_types`, `app_access`, `staff_settings`.
- Placement: `nex_facilities` (37 rows, `brand_color` is the operator's colour as `#rrggbb`, NULL = default colour), `nex_batches`, `nex_batch_facilities`, `nex_placements`, `nex_placement_requests`, `nex_placement_profile`, `nex_blacklist`.
- Email queues: `nex_welcome_mail`, `nex_class_confirm_mail`, `nex_placement_doc_mail`, `nex_mail_attachments`.
- Forms: `formcraft_fills`, `nex_form_responses`, `nex_intake_keys`, `nex_name_keys` (used to spot the same person arriving twice).
- Other: `nex_tasks`, `nex_lead_followup`, `nex_live_ping`, `nex_logbook_receipts` (with `qualification_id`, `sent_qualification_id`, `sent_source` and the generated `qualification_mismatch`), `nex_logbook_handouts` (one row each time the front desk records which logbook they gave a student from the placement card; newest per placement is current; `scripts/sql/logbook-qualification.sql`), `nex_learnforge_*` (LearnForge link and sync), `nex_student_paid` (per-student paid total).

Row counts on 25 Nov 2026 (approximate): students 13.5k, enrolments 12.5k, payments 14.8k, payment queue 5.5k, class bookings 5.3k, followups 15.8k, audit 39k.

## 4. Payments

### `nex_payments`

`id, enrolment_id, student_id, payer_name, amount (required), paid_on, method, reference, note, created_by, created_at, updated_at`, plus `verify_status` (default `confirmed`), `verified_by/at/note` and `handover_status/by/at/note`. Payments routing adds `auto_verified`, `auto_verified_by/at` and `auto_review_by/at` (`scripts/sql/payments-routing-1-schema.sql`, not applied yet), and `nex_payment_queue.instalment_no`.

Methods in the app: Bank transfer, Cash, Card, Agent, Other.

Triggers on the table:
- `nex_pay_guard`: only the Processing and Accounts teams may change payments (the payment queue no longer holds the Placement status once `placement-status-enrolment-retire.sql` has run; until then it carries a copy for old open tabs).
- `nex_pay_status`: for normal staff, a bank payment starts as `pending_verification` and cash as awaiting handover. The service role and the SQL editor are trusted and skip this.
- `nex_guard`, `a_view_only`: the view-only lock.
- `zz_pay_auto_verify` (before insert), `zz_pay_auto_cols_guard` (before update of the auto_* columns), `zz_pay_route_verify` (after a payment becomes confirmed), plus `zz_queue_route_ins`, `zz_queue_route_relink` and `zz_queue_sibling_processed` on the queue: Payments routing, see below. They fire after `nex_pay_status` (name order), and are not applied until `payments-routing-2-logic.sql` has been run.

### Payments routing (hub admins, Drafts, instalments)

Files: `pl-payments.js` (tabs, banner, review actions), `pl-core.js` (`payReady()`, `payQueueFilter()`, `payStatusHtml()`), `pl-students.js` (Overview), SQL in `scripts/sql/payments-routing-*.sql` (step 0 read only, step 1 columns, step 2 rules). Nothing is applied yet.

- **Tabs.** Payments has All payments, Drafts, Processed, To verify, Cash receipts (admins) and Unmatched. The old Process tab is gone: **Drafts** has two lists, **New** (`draft_not_made`, `draft_made`) and **Ready to Process** (`ready_to_process`). The Drafts count is New plus Ready. Old links (`view=toprocess`, `view=attention`) open Drafts > Ready to Process; `#/payments?view=drafts&sub=ready` is the direct link and the Overview "Payments to process" row uses it, with the same count function as the tab (`payQueueCount('ready')`).
- **Drafts and Ready list confirmed payments only** (`nex_payments!inner` and `nex_payments.verify_status=eq.confirmed`). A pending or rejected payment shows only under To verify. Processed is unchanged.
- **First or repeat payment** (`nex_route_queue`, server side): when a payment is confirmed, count the earlier payments of the SAME ENROLMENT whose queue row is `processed` and whose payment is still confirmed. None: the row stays in Drafts > New with `instalment_no` 1. One or more: `instalment_no` = count + 1 (2nd, 3rd instalment) and the row goes straight to Ready to Process, `updated_by` = `Auto: instalment`. Only a row at `draft_not_made` is ever moved, once per verification. It runs when a payment is verified (`zz_pay_route_verify`), when a queue row is inserted for an already confirmed payment (cash, card, a hub admin's payment: `zz_queue_route_ins`) and when a draft is linked to another enrolment (`zz_queue_route_relink`). The Processing cell shows an "2nd instalment" pill from `instalment_no`; the Amount cell keeps its own date-based line and drops its ordinal when the two numbers differ.
- **Processing is about the application, not each payment.** When a queue row becomes `processed`, `zz_queue_sibling_processed` marks every OTHER queue row of the SAME ENROLMENT (same `enrolment_id`, never the whole student) that is still `draft_not_made`, `draft_made` or `ready_to_process` and whose payment is confirmed as `processed` too, in the same transaction, `updated_by` = `Auto: application processed`. Pending and rejected payments are never touched, rows never move backwards, a second processing does nothing, and it does not run on insert. There is no `processed_at` or `processed_by` column in the repo; the Process action only sets `processing_step`, `queue_status`, `note` and `updated_by`, so the auto rows get the same fields.
- **A payment that arrives while nothing is processed** stays in Drafts > New and is not labelled 2nd instalment (the label and the skip to Ready need at least one OTHER confirmed payment of the same enrolment already processed; `instalment_no` 1 is internal and only 2 or more is shown). In New the payments of one enrolment sit next to each other with a "Same enrolment" cue, and are processed together. The grouping is done in the browser on the page of results (the list stays in date order, a group sits where its first payment is), so two payments of one enrolment that fall on different pages of 50 are not next to each other.
- **Stuck rows from before.** `payments-routing-3-stuck-list-read-only.sql` lists, and `payments-routing-3-cleanup-stuck.sql` (guarded, not applied, with a rollback from the private table `zz_payments_routing_stuck_bak`) marks as processed, only the draft or Ready rows with a confirmed payment where ANOTHER confirmed payment of the same enrolment is already processed with a NEWER `paid_on`. A processed payment that is older or on the same day is left alone (a real repeat payment waiting in Ready). The cleanup is not part of the logic file and does not cascade. The Drafts and Ready counts exclude nothing but unconfirmed payments.
- **Hub admins are auto-verified.** A payment added by someone with `staff_settings.is_hub_admin` (`is_current_user_hub_admin()`) is confirmed at insert by `zz_pay_auto_verify`, whatever the method: `auto_verified` true, `verified_by` the hub admin, note "Auto-verified: added by a hub admin". Yatra-only admins, Processing, Accounts and Enrolment keep the manual flow. The browser can never set the auto_* columns (the trigger clears them; `zz_pay_auto_cols_guard` refuses edits). The SQL editor and the service role (no login) are trusted and keep their values, so imports are not affected.
- **Cash by a hub admin skips the handover check** (Sanny's decision, a reduction in control). The database writes `handover_status` `verified` with the note "Not checked by a second person: added by a hub admin"; Yatra shows "Cash handover not checked", never "checked". Accounts still see it in the banner.
- **Who acknowledges.** Accounts and admins (`canVerify()`). A hub admin who is also on Accounts has the payment stamped reviewed at insert, so it is not counted. The banner on Payments says "n payments added by non-Accounts" (counts `auto_verified` and `auto_review_at` null) with a Review button; the list (`view=autoreview`) has Acknowledge per row, "Acknowledge all shown" (up to 200) and Not found (note required; sets `verify_status` rejected, so it leaves Drafts and the paid totals). All three call `nex_review_auto_verified(p_ids, p_action, p_note)`, which checks the opening-hours lock, the team and the 200 limit. The Overview has a matching "Payments added by non-Accounts to review" row for Accounts and admins.
- **Until the SQL is run:** `payReady()` asks for the new columns once (again after 5 minutes if they are missing); without them the banner, the Overview row and the Auto-verified tag stay hidden and nothing errors. The Drafts tabs and the confirmed-only filter work without any SQL.

- `t_audit`, `t_live_ping`, `t_paid_payment`, `t_touch`: audit row, live update, student paid total, timestamps.

### Moving, voiding and deleting a payment (NOT APPLIED until Sanny says go)

Files: `pl-payments.js` (the `pm*` functions: dialogs, buttons, history lines), `pl-core.js` (`payMovesReady()`, `payVoidReady()`, `payVoidQ()`, `payStatusHtml()`, `payVoidNote()`, `payMoveWhy()`, `payDupes()`, `payReasonErr()`, `enrClosed()`, `ENR_CLOSED`), `pl-students.js` (Money tab buttons, Activity tab history), SQL in `scripts/sql/payment-moves-1-schema.sql` and `payment-moves-2-logic.sql`, tests in `scripts/test-paymoves.mjs`.

- **Void** (`nex_void_payment`, HUB ADMINS only: `is_current_user_hub_admin()`, or the SQL editor / service role; `nex_admin_ok()` is wider because it also takes Yatra-only admins; the client flag is `ME.hub`): the row is kept; `voided_at/voided_by/void_reason` are set and `verify_status` becomes `rejected`, so every query that counts only confirmed money stays right. A reason of 5 to 500 characters is required. An auto-verified payment nobody reviewed is stamped reviewed, so it leaves the Accounts banner. **Restore** (`nex_undo_payment_event`, hub admins) puts it back, including the banner state.
- **Delete** (`nex_delete_payment`, hub admins only): writes a `nex_payment_events` row first, holding the whole payment row (`row_snapshot`), its queue rows and its refund links, then erases the payment and its queue rows. Linked refunds stay on the enrolment (the link to the payment is cleared). A delete cannot be undone from the app.
- **Move** (`nex_move_payment`, Processing, Accounts and admins): to another enrolment of the SAME student only. The queue row follows the payment; a `processed` row is reset to `draft_not_made` so Processing checks it again; refunds with `payment_id` = the payment move with it. A possible duplicate (same student, date, amount, and reference when both have one; voided and rejected ignored) is refused unless a hub admin passes `p_force_duplicate`. A closed target (`enrClosed()`: `closed_at` set or stage in `ENR_CLOSED` = certificate_issued, not_interested, blended, issue) is allowed: the app shows a warning and asks for a tick, and the same warning and tick appear when a payment is added to a closed enrolment. **Move back** (`nex_undo_payment_event`) undoes a move.
- **Not built:** moving a payment to a different student. The name will be `nex_transfer_payment`, its history rows use `kind = 'transfer'` (already allowed by the check), and a request and approval table (two staff) can sit beside `nex_payment_events`. Splitting a payment between two students is not planned.
- **History:** `nex_payment_events` (one row per move, void, restore, delete: who, when, why, the payment row as it was). `payment_id` has no foreign key so the history outlives a deleted payment. Read-only for staff (select policy `nex_open()`, restrictive `yatra_lock_hours`); only the security definer functions write. Only the newest event of a payment can be undone, and only while the payment is still where it left it. `reverses` points at the event an undo reverses. The Activity tab of the student shows the events of both students.
- **`nex_pay_status` and `nex.pay_verify`.** On UPDATE, `nex_pay_status` silently copies the old `verify_status`, `verified_*` and `handover_*` back over the new row unless the transaction-local setting `nex.pay_verify` is `on`, and it puts a bank payment back to `pending_verification` when the amount or method changes. Void and Restore switch the setting on for their one UPDATE and off straight after; Move touches neither amount nor method nor verify_status. Any new function that changes `verify_status` or `verify_note` must do the same.
- **Guards** (security invoker triggers, same pattern as `nex_pay_auto_cols_guard`): `zz_pay_move_guard` (student_id and enrolment_id change only through the functions, except Link to student, giving a payment with no enrolment one, and the 2-minute Undo of a link), `zz_pay_void_ins` / `zz_pay_void_guard` (voided_* and the verify_status of a voided payment), `zz_pay_delete_guard` (a delete is allowed only through the function, or the Undo of a payment you added under 2 minutes ago with no refund and no history). The functions tell the guards "this is mine" with a setting that holds the current transaction id. The old `nex_payments_del` policy is left in place; the guard is what closes the direct delete. Trusted: the SQL editor and the service role.
- **Until the SQL is run:** `payMovesReady()` checks the `voided_at` column and calls `nex_payment_moves_ready()` (a 400 or 404 is asked again after 5 minutes); until both answer yes the Move, Void, Restore and Delete buttons stay hidden and no query asks for `voided_at`. Once the column exists (`payVoidReady()`), To verify, Unmatched, Cash receipts, Auto-review, Drafts and Processed leave voided payments out, and All payments shows them greyed with a Voided pill and the reason. After one of these calls no Undo toast is offered (a database function was called), so Restore and Move back are the way back.

### Rules that must not be broken

- **Amounts come from the payment processing sheet.** Always check an amount against it before changing it.
- The First Aid sheet is matched by emails and names only, never by amount.
- **Same name does not mean same person.** Match on email first.
- Nothing is deleted or overwritten silently. Changes through the app go through `ins / upd / del` so Undo works.
- A payment is never deleted, moved or voided by a plain API call: only through the functions in `payment-moves-2-logic.sql`, which write the history row first. A voided payment never counts as received.

### Tagging imports

Every imported row sets `created_by` to a label such as `Import 24 Nov 2026 (2025 payments)`, so a whole import can be found and reversed with one query. Do the same for every future import.

### Standard import template

`Yatra_import_template.xlsx` (tabs: How to fill, Payments, Students, Lists). Payments columns: payment date, student first name, student last name, **student email (the key)**, student phone, amount, method (dropdown), name on the payment, bank reference / receipt no., course (dropdown), note, and a Check column.

Rules for the data:
- One row per payment. A payment shared by two students is one row per student.
- No status words in the amount or date columns.
- If the payer is unknown, leave the email empty and put the name in "Name on the payment".
- Dates are real dates, not text, and not in the future.

Matching rule for an import: **email + date + amount (+ reference)**. A row that matches an existing payment is skipped as a duplicate. Rows with no email match are listed for a person to decide, never guessed.

Status: the template exists. The importer that reads it (preview, then confirm, with Undo) is **not built yet**.

## 5. Permissions, Undo and the lock

- Teams: Enrolment, Processing, Placement, Evershine, Accounts, Education, plus admin. Team checks live in `pl-core` (`canPay()` = admin, Processing or Accounts may change a payment; anyone may add one; `canVerify()` = admin or Accounts check bank payments against the statement and acknowledge the payments a hub admin added; `canFlag()` = admin or Evershine for class flags; `canClassNeeded()` = anyone except view-only accounts may change Class needed on an enrolment; Placement status on an enrolment: anyone with Yatra access, no `canX()` and no guard trigger (view-only and the lock still apply); the team guard trigger `zz_enrol_class_needed_guard` is removed by `scripts/sql/class-needed-anyone.sql`, once Sanny approves it). The database enforces the same rules with triggers, so hiding a button is never the only protection.
- Undo: writes made through `ins / upd / del` are journaled and the toast offers Undo. **Emails are the one thing Undo cannot take back.**
- View-only: when `nex_config.view_only` is on, everyone except admins can look but not change anything.
- Two-step login is in `pl-security`.
- **One way in: Yatra's own sign-in (no SQL).** Nexus sign-in is name and password only (`NEX_SIGNIN_CODE = false` in `nexus-ui.js`); the authenticator code is asked only in Yatra. The Yatra card on the Nexus Nodes page opens plain `nex.html` with no launch token and no Nexus session handed over, and the inline gate in `nex.html` ignores (and removes) any `#t=` in the address. Unless the tab already holds an own session (`nex_mode` = `own` in sessionStorage), the gate keeps its card up and `pl-signin.js` draws the sign-in (name matched exactly in JS against `staff_names`, password grant, the access and name checks, then the authenticator code only when `nex_mfa_state` says required and `nex_second_step_ok` says the session is not accepted yet; no authenticator app = set-up card). A Nexus session never counts as Yatra's second step. The refresh token lives only in localStorage `nx_yt_rt` (one copy for every Yatra tab) with `nx_yt_t0` (start of the visit, 12 hour cap); a tab renews it under `navigator.locks` (`nx-yatra-refresh`, a short localStorage mark if locks are missing) and shares the new access token on the `nx-yatra` BroadcastChannel. A new tab finds the stored token and carries on without asking. Yatra ignores the Nexus `out` message, `oscars_idle_out` and the Nexus `idle-out` message, and never sends them; Yatra's Sign Out (Profile) ends this browser's Yatra session only, while the Nexus Sign Out is global and also ends Yatra's session at the sign-in service (an open Yatra tab notices within about an hour, when its access token runs out, and then asks to sign in again). A password change in Nexus Profile does the same for the person's other sign-ins. Passkeys: Yatra can use a passkey as the second step, with the code as a fallback. After name and password, a person who has a verified authenticator app and a passkey that counts (every passkey newer than the app) sees the card "Confirm it is you" with two equal buttons, Use my passkey and Use code instead (`pkStep`, `secondStep` and `pkEligible` in `pl-security.js`); everyone else sees the code card, which carries a one-line hint to add a passkey in Nexus Profile. A person whose passkey is older than their app is told to add it again and sees the code card. Yatra has no sign-in library, so it makes plain requests to `/auth/v1/passkeys/authentication/options` and `/verify`; the prompt opens straight from the tap (the options are fetched before the card is drawn). The verify reply is a new session of the same person; it must be the same user as the password session (`ownSameStrict`), then it replaces the password session (`siLogoutTok` and `siKeep` at sign-in; `ownSwap` in `pl-core.js` under the refresh lock for "Stay signed in" and step-ups) and `nex_second_step_ok` is asked about it; if the database does not count it, the code card is shown on that session. Yatra's sign-in page asks for the password first, and passkeys are added only in Nexus Profile. The Passkeys card in Nexus Profile is unchanged and Nexus sign-in still does not ask for a passkey. The database still enforces the second step (`nex_open` -> `nex_second_step_ok`). Changing a password in Nexus Profile asks for the authenticator code when Supabase wants one (`changePassword`, like the forced reset). Test: `node scripts/test-yatra-signin.mjs`.
- **Inactivity sign-out** (`idleguard.js` in the repo root, `window.OscarIdle`). Loaded by `index.html`, `nex.html`, `shiftops.html`, `formcraft.html` and `slip.html`; `scripts/check.mjs` fails if any page is missing it or the `?v=` values differ. Bump the `?v=` on all five pages together.
  - **Rule:** 12 hours with no activity in any Nexus or app tab signs out Nexus and every app. The clock is the shared stamp `localStorage.oscars_idle_last` (last activity), not the time of sign-in. Thirty seconds before the end every open tab shows a red panel (slides in from the right, a full-width sheet on phones). Activity counted: trusted pointer, key, touch, wheel, scroll, and navigation. Not counted: mouse move, focus, timers, polling, programmatic clicks. Once the warning is up, ordinary activity extends nothing.
  - **Stay signed in** is checked in the Nexus tab only (it alone holds the refresh token; an own Yatra session asks for its authenticator code itself): `nexReconfirm()` in `nexus-ui.js` asks for the password, for everyone (Nexus sign-in is name and password only). App tabs ask the Nexus tab over BroadcastChannel `oscars-idle` (`stay-ask`). The 30-second count pauses for at most 120 seconds while the check is open; a failure, "Cancel and sign out" or the 120 seconds running out signs out. A pass restarts the 12 hours and hands the apps the new token.
  - **Sign-out:** Nexus `doLogout({scope:'local', why:'idle'})` (this browser only; the Sign Out button and the 16-hour limit still end every device). Apps clear their own token and lock: Yatra `endSession('idle')`, Oprs EMS (a full-screen cover), Formcraft `fcEnforce()`, Slip `slipEnforce()`. Formcraft and Slip also lock at once when Nexus signs out (`out`). `oscars_idle_out` tells a tab that was asleep. A saved Nexus session whose stamp is more than 12 hours old is signed out on page load (`restoreAuthSession`), not restored.
  - **Yatra:** the old 1-hour idle lock (`IDLE_MS`) is gone. `MAX_SESSION_MS` (12 hours) stays, and so does `sessionlimit.js` (16 hours, Nexus only) as backstops. "Stay signed in" in Yatra (`idleguard.js` calling `stepUpCode`) offers the same card as sign-in: passkey first, then Use code instead. A passkey there makes a new session of the same person, which replaces the old one inside the refresh lock (`ownSwap`), and the old one is ended at the login service. A passkey counts for the database for 16 hours (`nex_second_step_ok`, 57600 s). (`MFA_RECHECK_MS` and `PK_OPEN_FRESH_S` belong to the Nexus code only.) No SQL.
  - **`sessionlimit.js`:** `sessionLimitKeep()` keeps the original marker for a restored saved session (it used to restart the 16 hours on every reload); every fresh sign-in still calls `sessionLimitMark()`.
  - **Kill switch:** `IDLE_ON = false` at the top of `idleguard.js`, then bump its `?v=` on all five pages.
  - **Honest limits:** a policy control, not a security one. A copied access token stays valid until it expires (about an hour); the Supabase session time-box (16 hours) is the server-side backstop. Unsaved work: Oprs EMS saves at 30 seconds left and again at the end (`forceSave()`); Yatra's lock wipes the screen on purpose, and Formcraft has no draft store.
- **Opening-hours lock** (`pl-lock`, SQL in `scripts/sql/yatra-lock-1-schema.sql` to `-5-nex-open.sql` (five files), read-only checks in `yatra-lock-preflight.sql`). Switch: `yatra_lock_config.mode` = off, warn or on (Admin > Opening hours lock). Warn never blocks; it shows a note and logs who would have been locked. All of it is judged on **server time, Australia/Sydney**, never the browser clock. Yatra is usable only when ALL are true:
  1. **Window:** 8:00 am up to 7:30 pm, every day Monday to Sunday (`opens` / `closes` in the config row).
  2. **Rostered:** a `roster_shifts` row for the person's Sydney date with status `assigned` or `pending_release` (`open` never counts), names matched by trim + lower case + collapsed spaces, and that shift's week is **published** (`roster_published.week_start` = the Monday; `require_published`, default on). A shift dated yesterday whose end time is not after its start still counts until its end time. A one-day admin pass (`yatra_lock_passes`) counts as rostered.
  3. **Clocked in:** the person's newest `clock_log` row (exact `staff_name`) is an `in` from today (a forgotten `in` from yesterday fails, except for that overnight shift). Clock-out locks Yatra on the next check. The shift end time does not lock it (overtime is fine); only a clock-out or 7:30 pm does.
  - **Exemptions:** admins are NOT exempt. The only database bypass is no login at all (auth.uid() is null: SQL editor, cron, service key), like the `clock_log` triggers. People in `yatra_lock_exempt` (overseas) skip all three rules; their first use each day is logged as `overseas_exempt`. `only_teams` limits the lock to the listed teams.
  - **Remote shifts:** `roster_shifts.is_remote` (set by admins only, trigger `roster_remote_guard`) skips only the GPS test when clocking in (`nexus-clock.js`, `ccIsRemoteToday`). The person must still be rostered and clocked in. The GPS test is browser-only, so it is a policy control, not a security one. A remote punch is saved with `origin = 'remote'`, and trigger `trg_clock_log_zzremote` refuses that unless a remote shift exists today. The lock itself never trusts `clock_log.origin`.
  - **How it is enforced:** `yatra_lock_eval()` gives the full answer, `yatra_session_state()` is what the page asks (also logs), `yatra_lock_ok()` is the yes/no used by one RESTRICTIVE policy `yatra_lock_hours` on each `nex_*` base table (step 3) and by a first-line guard in the security-definer RPCs the page calls (step 4). It is true unless mode is On, honours `grace_seconds` for in-flight saves, and fails closed in On mode. `nex_config`, `nex_live_ping`, `nex_status_options`, `nex_doc_types`, `nex_facilities`, `nex_intake_keys`, the roster, `clock_log` and the `yatra_lock_*` tables are not covered.
  - **On screen:** an overlay over a frozen page (`#app` and `#modalRoot` inert, so unsaved typing survives; it lifts without a reload). `api()` and `fn()` refuse everything except `HRS_OPEN` while it is up; live updates wait. It is not `endSession()`. Banners: closing-time heads-up at 15 and 5 minutes before, "would be locked" in Warn, "could not check" after 5 minutes without an answer (the database still decides in On).
  - **Step 5 (`yatra-lock-5-nex-open.sql`) folds the lock into `nex_open()`**, the check 133 policies already use. That one change also covers the two owner-run views `nex_placement_queue` and `nex_placement_ready` (they bypass table policies; `nex_name_twins` is security_invoker and follows the tables), the storage policies `class_files_*` / `placement_files_*`, and `nex_find_or_create_lead`. It also adds the lock to `nex_lead_open()`. Apply after steps 1 and 2. `yatra_lock_eval` and the functions it calls never call `nex_open()` (checked in the file header, and by preflight queries 12 and 13).
  - **`call_log` rule (step 3):** call_log is shared with DialTrac, so its restrictive policy `yatra_lock_hours_calls` locks only calls linked to a student (`student_id` is set). General calls keep working at any time.
  - **Roster publishing (`roster-published-lead-only.sql`, needs Sanny's approval):** the lock depends on `roster_published`, so only team leads and admins (`is_current_user_lead_or_admin()`) may write it. Everyone can still read it.
  - **Audit:** passes, the overseas list and the settings write `yatra_lock_log` rows by trigger (`pass_added`, `pass_changed`, `pass_removed`, `exempt_added`, `exempt_changed`, `exempt_removed`, `mode_changed`, `config_changed`), naming who did it. `created_by` / `set_by` are stamped by the database. A non-admin who moves a remote shift to another person or day clears its remote tag. The opening time must be before the closing time.
  - **Run order:** preflight, 1, 2, switch the mode to Warn and watch the list, `roster-published-lead-only.sql`, 3, 4, 5, then switch to On. **Rollback order is the reverse and starts at step 5** (STEP 0: run the step 5 rollback first, because `nex_open()` and `nex_lead_open()` call `yatra_lock_ok()`; then steps 4 and 3, then 2 and 1). Steps 2 to 5 refuse to run if an earlier step is missing.
  - **Tables "not covered" by step 3** (`nex_status_options`, `nex_doc_types`, `nex_facilities`, the `nex_live_ping` read policy, and so on) are still locked in 'on' mode after step 5 if their existing policy calls `nex_open()`. `nex_config` and `nex_intake_keys` are not affected.
  - **Honest limits:** the clock-in rule is a policy control, not a security one (a signed-in person can write their own `in` row to `clock_log` by REST; the existing triggers only limit how far the time can move). Until `roster-published-lead-only.sql` is applied, anyone signed in can publish a week. A Yatra admin can add a one-day pass for themselves (each pass is logged with who added it). The 90-second grace means saves are still accepted for up to 90 seconds after a clock-out or the closing time, though the lock screen appears on the next check. The overnight carry-over (a shift dated yesterday that ends after the opening time) is kept but cannot be made in the shift editor today.
  - **Warn mode** shows the "would be locked" note only. There is no 15 and 5 minute closing-time heads-up in Warn mode (only in On).
  - **Break-glass:** `update public.yatra_lock_config set mode = 'off';` in the SQL editor (if the audit trigger ever gets in the way: `alter table public.yatra_lock_config disable trigger yatra_lock_config_audit;`, update, then enable it again), or an admin presses Switch lock off / Set to warn on the lock screen (`yatra_lock_set_mode`, admins only, not blocked by the lock).
  - Edge functions that take user calls should check `yatra_lock_ok()` too (done in `scripts/edge/nex-send-followup.ts`; the other `nex-send-*` functions still read through the user's login, so the table policies cover their reads).

## 6. How we work on it

- Branch from `main`, one change per branch, open a PR. The owner merges. Never force-push.
- Run `node scripts/check.mjs` before pushing.
- Bump the hub card `nex.html?v=N` in `index.html` whenever Yatra code changes.
- Verify in the database after any data change, not just in the screen.
- Keep student personal details out of screenshots and documents, including this one.

## 7. Known gaps

- Placement status: until step 4 of the move SQL has run, the database documents rule still follows the payment queue, so the app must be merged only after it. The payment queue rows with no enrolment keep their old value in the queue column and are never copied. Steps 0 queries 4, 5, 6 and 9 (merge function, other readers of the column, values, guard bodies) are still to be read before step 4.
- Class needed, chase: the book-a-class chase (`nex_lead_open`) does not know about Class needed yet. Part 2 of `scripts/sql/class-needed.sql` would end the chase for a student whose live enrolments are all `none`, but it must not be run until the live body of `nex_lead_open` and the triggers on `nex_enrolments` and `nex_class_bookings` have been read. `fcpr_mh` students leave the chase when they book, like `full`. Only the report waits for attendance.
- Importer for the standard template is not built.
- `nex_find_or_create_lead`, `nex_log_call` and `nex_form_intake` match on `email2` once `scripts/sql/contact-single-source.sql` is applied; `nex_enrolment_form_intake` does not.
- The staff profile in Oprs EMS (`shiftops/js/08-employee-profile-staff-form.js`) still shows the caller name as logged, not the record's current name.
- Scalabrini and Ashfield Baptist Homes have no `brand_color` yet.
- Payment edits made in the app are not yet checked against the processing sheet automatically.
