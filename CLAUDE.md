# Oscar repo – working notes for Claude

Apps in this repo: Nexus hub (`index.html`, `nexus-*.js`), YatraLine (`nex.html`, `pipeline/pl-*.js`), Oprs EMS, formerly ShiftOps (`shiftops.html`, `shiftops/js/*.js`). Data is Supabase with RLS. GitHub Pages deploys `main`.

## New features go through the feature team

For any new feature or rule change, use the agents in `.claude/agents/` in this order:

1. `yatra-planner` reads the code and schema and returns a plan, with open questions for Sanny.
2. `yatra-builder` builds it on a `claude/<feature>` branch.
3. `yatra-ui-manager` owns the look and feel: fits the design system, clear states and wording, accessibility, phone layout, the glass theme, and the transitions. It can run alongside the builder when the plan separates the work.
4. `yatra-tester` checks every rule in the plan against the real files, with all network calls stubbed.
5. `yatra-reviewer` reviews the diff fresh, without the builder's notes.
6. `yatra-security` (cybersecurity analyst) checks access, RLS, injection and data exposure. It runs alongside the tester and reviewer, and is required for anything that touches data, logins, roles, uploads, emails or relays.
7. `yatra-dispatcher` writes what Sanny tells the staff: who to tell, a paste-ready announcement, how-to steps and likely questions.

Fix what the tester, reviewer and security analyst find, then open a PR with `gh api repos/oscarstaff/Oscar/pulls` (GraphQL is blocked). Small fixes and one-line changes can skip the team.

## Always
- Never commit to `main`. Never run SQL on the live project without Sanny's go-ahead.
- Bump `nex.html?v=N` in `index.html` for any Yatra change; bump the script's `?v=` in `shiftops.html` for an Oprs EMS change.
- `node scripts/check.mjs` must pass before a PR.
