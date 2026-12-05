-- Placement queue: the "N calls" next to a student now counts only Placement calls (5 Dec 2026, Sanny's request).
-- A Placement call = logged "for" the Placement team, or, when no "for" team was picked, logged by someone in Placement.
-- Same view, same columns, same order; the only change is the extra line marked  -- NEW  in the three call counts.
-- Used by nex_placement_ready (Add student list, Ready queue), so their "calls" and "most calls first" ordering change too.
-- Rollback: run this file again without the three  -- NEW  lines.

create or replace view public.nex_placement_queue as
 WITH by_stu AS (
         SELECT call_log.student_id,
            count(*) AS n
           FROM call_log
          WHERE ((call_log.deleted_at IS NULL) AND (call_log.student_id IS NOT NULL)
            AND (lower(btrim(COALESCE(NULLIF(btrim(call_log.for_team), ''), call_log.team, ''))) = 'placement'))   -- NEW
          GROUP BY call_log.student_id
        ), req AS (
         SELECT t.name,
            lower(TRIM(BOTH FROM t.name)) AS nm,
            t."position"
           FROM nex_doc_types t
          WHERE ((t.group_key = 'placement'::text) AND t.active)
        ), reqk AS (
         SELECT (count(*))::integer AS k,
            string_agg(req.name, ', '::text ORDER BY req."position") AS names
           FROM req
        ), rcv AS (
         SELECT d_1.enrolment_id,
            lower(TRIM(BOTH FROM dt.name)) AS nm,
            min(d_1.received_on) AS got_on
           FROM (nex_enrolment_docs d_1
             JOIN nex_doc_types dt ON ((dt.id = d_1.doc_type_id)))
          GROUP BY d_1.enrolment_id, (lower(TRIM(BOTH FROM dt.name)))
        ), pd AS (
         SELECT e2.id AS enrolment_id,
            (count(*))::integer AS missing_total,
            (count(*) FILTER (WHERE (g.got_on IS NULL)))::integer AS missing,
                CASE
                    WHEN ((count(*) > 0) AND (count(*) FILTER (WHERE (g.got_on IS NULL)) = 0)) THEN max(g.got_on)
                    ELSE NULL::date
                END AS complete_on,
            string_agg(r.name, ', '::text ORDER BY r."position") FILTER (WHERE (g.got_on IS NULL)) AS missing_names
           FROM ((nex_enrolments e2
             CROSS JOIN req r)
             LEFT JOIN rcv g ON (((g.enrolment_id = e2.id) AND (g.nm = r.nm))))
          WHERE ((e2.deleted_at IS NULL) AND (e2.id IN ( SELECT rcv.enrolment_id
                   FROM rcv)))
          GROUP BY e2.id
        )
 SELECT e.id AS enrolment_id,
    e.student_id,
    s.first_name,
    s.last_name,
    e.qualification_id,
    e.stage,
    p.paid_total,
    pd.complete_on AS docs_complete_on,
    (((COALESCE(bs.n, (0)::bigint) + x.n1) +
        CASE
            WHEN ((x.n2 > 0) AND ((x.n1 = 0) OR (x.k1 IS DISTINCT FROM x.k2))) THEN x.n2
            ELSE (0)::bigint
        END))::integer AS calls,
    (EXISTS ( SELECT 1
           FROM nex_placements pl
          WHERE ((pl.enrolment_id = e.id) AND ((pl.status IS NULL) OR (pl.status <> ALL (ARRAY['withdrawn'::text, 'cancelled'::text, 'denied'::text, 'not_accommodated'::text, 'rejected'::text])))))) AS has_placement,
        CASE
            WHEN (pd.enrolment_id IS NOT NULL) THEN pd.missing
            WHEN (rq.k > 0) THEN rq.k
            ELSE NULL::integer
        END AS placement_docs_missing,
        CASE
            WHEN (pd.enrolment_id IS NOT NULL) THEN pd.missing_names
            ELSE rq.names
        END AS placement_docs_missing_names,
    (p.paid_total >= nex_placement_min_paid()) AS paid_ok,
    d.suburb,
    d.postcode,
    COALESCE(pp.pref_shifts, '{}'::text[]) AS pref_shifts,
    COALESCE(pp.availability, 'regular'::text) AS availability,
    pp.availability_note,
    pp.english_check,
    pp.english_note,
    COALESCE(pp.hold, false) AS hold,
    pp.hold_reason,
    pp.hold_contact,
    pp.hold_note,
    pp.hold_on,
    pp.hold_until,
    pp.hold_by,
    e.fee,
    s.agent_id,
    pp.state,
    pp.interest_area,
    pp.readiness,
    pp.placement_note,
    pp.want_start,
    pp.want_facility_id,
    pp.want_facility_text,
    pp.want_note
   FROM ((((((((nex_enrolments e
     JOIN nex_students s ON ((s.id = e.student_id)))
     JOIN nex_student_paid p ON ((p.student_id = s.id)))
     LEFT JOIN pd ON ((pd.enrolment_id = e.id)))
     LEFT JOIN by_stu bs ON ((bs.student_id = e.student_id)))
     LEFT JOIN nex_student_details d ON ((d.student_id = s.id)))
     LEFT JOIN nex_placement_profile pp ON ((pp.student_id = s.id)))
     CROSS JOIN reqk rq)
     CROSS JOIN LATERAL ( SELECT kk.k1,
            kk.k2,
                CASE
                    WHEN (kk.k1 <> ''::text) THEN ( SELECT count(*) AS count
                       FROM call_log c
                      WHERE ((c.deleted_at IS NULL) AND (c.student_id IS NULL) AND (c.phone_e164 IS NOT NULL) AND ("right"(regexp_replace(c.phone_e164, '\D'::text, ''::text, 'g'::text), 9) = kk.k1)
                        AND (lower(btrim(COALESCE(NULLIF(btrim(c.for_team), ''), c.team, ''))) = 'placement')))   -- NEW
                    ELSE (0)::bigint
                END AS n1,
                CASE
                    WHEN (kk.k2 <> ''::text) THEN ( SELECT count(*) AS count
                       FROM call_log c
                      WHERE ((c.deleted_at IS NULL) AND (c.student_id IS NULL) AND (c.phone_e164 IS NOT NULL) AND ("right"(regexp_replace(c.phone_e164, '\D'::text, ''::text, 'g'::text), 9) = kk.k2)
                        AND (lower(btrim(COALESCE(NULLIF(btrim(c.for_team), ''), c.team, ''))) = 'placement')))   -- NEW
                    ELSE (0)::bigint
                END AS n2
           FROM ( SELECT "right"(regexp_replace(COALESCE(s.phone, ''::text), '\D'::text, ''::text, 'g'::text), 9) AS k1,
                    "right"(regexp_replace(COALESCE(s.phone2, ''::text), '\D'::text, ''::text, 'g'::text), 9) AS k2) kk) x)
  WHERE ((e.deleted_at IS NULL) AND (s.deleted_at IS NULL) AND (p.paid_total >= (200)::numeric) AND ( SELECT nex_open() AS nex_open));
