# Oscar repo – working notes for Claude

Apps in this repo: Nexus hub (`index.html`, `nexus-*.js`), YatraLine (`nex.html`, `pipeline/pl-*.js`), Oprs EMS, formerly ShiftOps (`shiftops.html`, `shiftops/js/*.js`). Data is Supabase with RLS. GitHub Pages deploys `main`.

## Agents: use the set that fits the job

The agents are in `.claude/agents/`. Use only the ones the job needs, in this order.

| Job | Agents |
|---|---|
| Small fix | `yatra-builder`, `yatra-tester` |
| New screen, popup or feature | `yatra-researcher`, `yatra-planner`, `yatra-preview` (then wait for Sanny's yes), `yatra-builder`, `yatra-ui-manager`, `yatra-tester`, `yatra-reviewer` |
| Payments, logins or access | `yatra-planner`, `yatra-database`, `yatra-builder`, `yatra-tester`, `yatra-reviewer` |
| "How do modern apps do this?" or "why does ours feel old?" | `yatra-researcher` alone: answer Sanny first, build only if he says yes |
| Import or data fix | `yatra-database`, `yatra-reviewer` |
| Student email | `yatra-preview` (then wait for Sanny's yes), `yatra-builder`, `yatra-tester`, `yatra-reviewer` |

- If a job fits two rows, use the agents from both. Anything that reads or writes a new table or column also needs `yatra-database`.
- `yatra-reviewer` covers code and security. It is never skipped for payments, logins, access, uploads, emails, SQL or imports.
- `yatra-researcher` finds out how current apps do the job and recommends one approach; `yatra-planner` turns it into a plan for our code. Skip the researcher when Sanny has already said exactly what he wants, or the screen copies one we already have.
- **Preview first, then build** (Sanny, 30 Dec 2026): anything new that staff or students will see is shown to him as a clickable preview before any app code is written. A small fix to something that already exists does not need one.
- A one-line wording change needs no agents.
- Fix what the tester and reviewer find. If the fix is more than a line or two, run that agent again.
- Every PR ends with an **Agents** line: who ran, what they found, and who was skipped and why. If usage limits stopped one, say "not run".
- Staff announcements are written only when Sanny asks.

Open PRs with `gh api repos/oscarstaff/Oscar/pulls` (GraphQL is blocked).

## Always
- Never commit to `main`. Never run SQL on the live project without Sanny's go-ahead.
- For any Yatra change, put the same new number in `index.html` (`nex.html?v=N`), `yatra-version.json` and `VR.mine` in `pipeline/pl-live.js`; bump the script's `?v=` in `shiftops.html` for an Oprs EMS change.
- `node scripts/check.mjs` must pass before a PR.
- **Query check** (31 Dec 2026, after Drafts broke in 393): every Yatra change also passes `python3 scripts/query-check/run.py STRUCTURE.json` before it is merged. It sends the pages' real requests to an empty copy of the live database. Take a fresh `structure.sql` answer first, and never commit it. After a release, open the changed pages once and look for new database errors.
