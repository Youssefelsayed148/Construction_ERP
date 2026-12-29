# 2026-10-28 - Session G continuation COMPLETE (push pending owner credentials)

All G-scope items closed. G1.2 finished: 0075 (procurement, cherry-picked) + 0076-0083 (commercial/finance,
QA/HSE, doc control, handover/maintenance, HR, schedule/work, inventory/materials, workflow-engine/misc/infra)
= 70 tables with NOT VALID status CHECK constraints; vocabularies derived from every writer via a 4-agent
sweep with file:line citations; 3 unvalidated PUT status schemas tightened (payroll, assets, maintenance) so
the API cannot violate the CHECKs; `backend/scripts/validate-status-constraints.sql` + docs/MIGRATIONS.md
note added. G1.3-G1.6 integrated from `wip/g1-3-to-6-notifications-boq-audit-rfi` (SMTP adapter, BOQ error
display, npm audit fixes, doccontrol Deprecation/Sunset headers with a hand-merged POST_LAUNCH_BACKLOG row).
G2 completed: 7 screens cherry-picked from `wip/g2-screens-7-of-8`, then the workflow-template editor (new
`/api/workflow-templates` router + 8th AdminWorkspace screen) and the G2.9 connectivity script were built;
first script run found and fixed a real gap (admin.fields.end_date missing in both locales). End-of-session
gates each run once: lint-guards ok (after converting 4 raw-error catches the cherry-picks reintroduced),
i18n:check ok, i18n:parity ok (37 namespaces / 3157 keys), i18n:inventory --check ok, connectivity ALL
PASSED (20 screens). Live PG verification was done on an in-memory PostgreSQL 18.6 (PGlite) instance because
the sandbox has no local Postgres/docker: 145 migrations applied, idempotent re-run 0 applied, all 70
VALIDATE lines green. BLOCKED: final `git push` (no GitHub credentials in sandbox) - 24 local commits, HEAD
f5d8d38, await `git push origin closeout/batch-a-to-6`. Full detail: STATE.md and docs/CLOSEOUT_LOG.md.

# 2026-10-28 - Session T COMPLETE: launch readiness verdict

`docs/LAUNCH_READINESS.md` (new) and `docs/GO_NOGO.md` (evidence columns updated with this session's real
command output) are the closing deliverables. Verdict: **NO-GO**, unchanged. 0 confirmed Blockers, ~20
Majors still open (owner/human decisions or screens/migrations an agent session can pick up next - full
list and an ordered 10-step remaining path to launch, each step labelled agent/owner/operator/UAT, are in
`docs/LAUNCH_READINESS.md`), 11 Minors in `docs/POST_LAUNCH_BACKLOG.md` not blocking. See `STATE.md`'s
"T-SESSION COMPLETE SUMMARY" for the full batch list and what changed vs. what's left.

# 2026-10-28 - Session T, Batch T1 (single full verification run)

Full PG suite and backend mock suite each run exactly once; both found a handful of pre-existing stale
test expectations (never a product defect - each traced to code that has always behaved the documented
way) plus one test-infrastructure artifact (shared rate-limit bucket across the full PG run, not fixed,
recorded as understood). All 5 test-code fixes applied are under 40 lines, test-only, and reconfirmed green
by rerunning each file alone. `lint:guards`, frontend suites, all three i18n gates, and the frontend
production build all passed clean on the first run. Full detail: `docs/CLOSEOUT_LOG.md`'s 2026-10-28
"Batch T1" entry. Next: the launch-readiness verdict and final report.

# 2026-10-28 - Session T, Batch T2/T3/T5

New real-PG tests authored and run together once: `golden-journey.pg.test.js` (contract through warranty,
the RFQ/award step `golden-chain.pg.test.js` skips, plus everything past procurement - site progress,
client valuation/retention, invoice issue/receipt, variation, handover/warranty) and
`t3-role-coverage.pg.test.js` (47 tests: generated sidebar-vs-API sweep for all 33 canonical roles,
list-endpoint project-scope checks, external-portal id-guessing). Combined result: 48 passed, 1 skipped
(warranty-claim sub-step, no proven contract, documented), 0 failed. `docs/UAT_EXECUTION_KIT.md` (new, T5)
extends `docs/UAT_PILOT.md` to the full lifecycle across all roles and portals. Full detail and the four
bugs found/fixed while authoring the journey test are in `docs/CLOSEOUT_LOG.md`'s and `STATE.md`'s
2026-10-28 entries. Next: the single T1 verification run, then the launch-readiness verdict.

# 2026-10-28 - Session T, Batch T0/T0.6/T4

Whole-system reconciliation (T0) and screen/API/DB/role coverage audit (T0.6, required) complete:
`docs/CLOSEOUT_RECONCILIATION.md` (new) is the full phase-by-phase evidence table, re-derived from code
rather than copied from prior docs. `docs/ERP_CLOSEOUT_PLAN.md` and `docs/CLOSEOUT_GAPS.md` corrected in
place for items found DONE but still marked open or stale; `docs/POST_LAUNCH_BACKLOG.md` (new) holds every
Minor finding. Pilot-environment readiness (T4) run against a throwaway PostgreSQL 16 database: migration
idempotency, reconciliation (`reconcile-database.js`), data-cleaning report, and a full backup/restore
rehearsal all passed; `smoke:staging` NOT RUN (needs a Docker Compose pilot stack not provisioned here).
Full command output and the complete finding list are in `docs/CLOSEOUT_LOG.md`'s and `STATE.md`'s
2026-10-28 entries. No product code changed this batch. Next: T2 golden journey test, T3 role/permission
tests, T5 UAT kit, then the single T1 verification run.

# 2026-10-19 - Screen 5 project calendars section

- Placement: ProjectDetail.js project setup area (above Phases). New component `frontend/src/components/project/ProjectCalendars.js` mounted with locale/t props; ProjectWizard.js rejected (creation-time only) and Schedule.js rejected (different `calendars` entity at `/api/schedule/calendars`).
- Backend contract confirmed against existing code and the existing dedicated PG suite `project-setup-5-2.pg.test.js`; no backend change, no new PG test.
- Frontend evidence: focused suite 9/9 PASS; regression 4 suites/104 tests PASS; `i18n:check` ok; `i18n:parity` ok 36 namespaces / 2898 en keys; `CI=true npm run build` compiled successfully, exit 0. Write actions gated behind the `projects` edit/create policy grant; loading/empty/error/EN-AR/RTL-safe states.
- Deactivate deviation: no is_active column; screen uses inline-confirmed DELETE protected by `calendar_default_required`.
- Backend PG rerun NOT executed this session: Docker engine unavailable (`docker info` -> "protocol not available"). No pass claimed.

# 2026-10-18 - RUN D2+E demo verification

- Start at `39162efc` on `closeout/batch-a-to-6`; target only `erp-demo-20261017` / `construction_erp_demo`. Product source unchanged; no push or pilot/clone contact.
- Frontend build with process-only same-origin API base compiled successfully; built and served bundle both contain 0 `localhost:5000` references. Prior login failure diagnosed as CRA loading `frontend/.env.local`'s localhost API base and CSP blocking it; the env file was not edited. One-account login diagnostic passed.
- `node e2e/c2-demo-ui-crawl.js`: exit 0; 76/76 EN/AR logins, 1,792 pages / 59 unique routes, 0 React crashes, 0 HTTP 500, 987 HTTP 403, 0 request failures, 0 locale mismatches, 0 blocked writes/external requests.
- Read-only classification: AR 90,000 EGP missing `client_invoice` posting for paid INV-0005 is HIGH product defect; current invoice transition path should post it. AP difference is seed-order artifact: 43,000 AP invoice has no allocation, its payment is unallocated, and separate PO-00001 GRN accruals net 67,500 after returns; no same-PO duplicate accrual. No corrections.
- E PTP PASS on accounting/quantity reconciliation (PO-00011, two 5-unit deliveries, GRN-00003/00004, invoice/payment 1,000 EGP, allocation 1,000; payable GL delta 0 and AP open 0). RFQ deviation flow PASS: basis `comparison` rejected HTTP 400; justified `best_value` awarded with maker/checker HTTP 200; zero GL/AP movement.
- Approval limits partially fail: 1.1M action queues to finance_manager then approver refuses 403 against 1M limit; 50K action also queues, contrary to expected no-queue. A 500K action queued and was approved by a separate finance manager (200; execution 200). No `purchasing_mgr` limit row. MEDIUM broken-flow defect; no limit change or override.
- Project isolation PASS: scoped E2E project manager Project B GET 200 / Project A GET 403; `/api/team` and `/api/organizations/team` each returned 11 own-project rows, 0 company-wide, 0 foreign. Owner regression returned 71 total, 38 company-wide, 22 foreign on both routes. Test account disabled after checks.
- Not completed: above-limit approval by mapped finance_manager is blocked by its configured 1M ceiling; under-limit no-queue expectation fails. Other closeout gates not run. Detailed current evidence is in STATE.md and local ignored `.scratch-company-demo/c2-ui-crawl.json`.

# 2026-10-18 - RUN 1b-3 final Gate C whole-seed rerun and state census

- After e, the five modules were rerun in order; all commands exited 0 and reported `created=0`: `seed:company-demo:masters` 2.390 s, `seed:company-demo:procurement` 1.528 s, `seed:company-demo:finance` 1.238 s, `seed:company-demo:hr` 1.292 s, `seed:company-demo:site-qhse` 1.594 s. Total 8.042 s.
- Read-only `node .scratch-company-demo/final-states.js` exit0/0.543 s: requested states present=5/9 (overdue invoice, partially paid invoice, open NCR, started variation workflow, RFQ award pending); missing=4 (owner_ceo PR, low stock, Project B retention, return linked to rejected delivery). Gate C remains FAIL/incomplete; no unexplained module failure.
- C-INVENTORY-001 MEDIUM logged: warehouse stock API movement insert sets `reorder_level=0`; no API setter found; demo dashboard alerts consequently has no low-stock row. No SQL used for stock. Project B contracts=0 and retention totals held/released/balance=0; no retention records seeded. C-PROC-001/002 remain.
- Gate D/E not run. No product changes or push.

# 2026-10-18 - RUN 1b-3 Gate C site/QHSE module checkpoint

- Focused command `npm.cmd --prefix backend test -- --runInBand --runTestsByPath src/scripts/__tests__/company-demo-site.test.js`: import red `MODULE_NOT_FOUND` before helper implementation; green PASS 1 suite/1 test/0 skipped, 0.372 s, exit0. No assertion-level behavior red claimed.
- Site command first run exit0/~1.96 s printed created13; API census established 15 initial profile/project-settings/business rows (3 settings were grouped into one counter bucket). A JSONB key-order compare caused an intermediate rerun to rewrite 3 settings; canonical comparison corrected it. Variation workflow follow-up exit0/~2.61 s created1 active workflow; full module rerun exit0/~1.66 s created0. Census `node .scratch-company-demo/site-counts.js` exit0/0.616 s.
- Counts: company profile1, project settings3, site reports3, inspections3, open NCR1, incident1, permit1, RFI1, variation1; VAR-0001 has workflow_instance_id, while row status remains change_event and active step has no public read route found. Numbers NCR-2026-0001, HW-2026-0001, RFI-1-001, VAR-0001. Other required states low stock, Project B retention pending, direct return from rejected DLV-00003 and PR owner_ceo remain absent/unverified. No product changes.

# 2026-10-18 - RUN 1b-3 Gate C HR module checkpoint

- Focused command `npm.cmd --prefix backend test -- --runInBand --runTestsByPath src/scripts/__tests__/company-demo-hr.test.js`: initial red exit1 was `MODULE_NOT_FOUND` because helper did not yet exist; green PASS 1 suite/1 test/0 skipped, 0.367 s, exit0. No assertion-level behavior red claimed.
- `npm.cmd --prefix backend run seed:company-demo:hr`: first run exit0/~2.05 s/created60 (employees25, attendance25, leave4, leave approvals2, inductions3, payroll period1); full rerun exit0/~1.42 s/created0. Read-only `node .scratch-company-demo/hr-counts.js` exit0/0.504 s verified employees25, attendance25, approved leaves2, pending leaves2, inductions3, payroll lines25.
- Payroll period DEMO-PAYROLL-2026-02, February 2026, 25 employees. Employee codes DEMO-EMP-001..025. Attendance date 2026-02-16. Employee creation used workflow_owner; leave requests used hr_manager with workflow_owner approval; payroll creation used finance_manager. No raw SQL/product changes. Site/QHSE, final full rerun, remaining interesting states and D/E pending.

# 2026-10-18 - RUN 1b-3 Gate C finance module checkpoint

- Focused command `npm.cmd --prefix backend test -- --runInBand --runTestsByPath src/scripts/__tests__/company-demo-finance.test.js`: first red exit1 because `company-demo-finance.js` was not yet present (`MODULE_NOT_FOUND`); after implementation PASS 1 suite/1 test/0 skipped, 0.363 s, exit0. The red was import-level, not assertion-level; no behavior-red claim.
- `npm.cmd --prefix backend run seed:company-demo:finance`: first execution exit0/~1.70 s/created9 (client invoices4, AR receipts2, supplier invoices1, supplier approval1, AP supplier payment1); complete second execution exit0/~1.39 s/created0. Read-only `node .scratch-company-demo/finance-counts.js` exit0/0.530 s: client invoices4, AR receipts2, AP payments1, supplier invoices1.
- Real finance records: client invoices INV-0001 paid, INV-0002 partially_paid (50,000/200,000 EGP), INV-0003 unpaid/sent, INV-0004 overdue; supplier invoice DEMO-AP-001 approved; receipts DEMO-AR-RCPT-PAID-001 and DEMO-AR-RCPT-PARTIAL-001 are direction=ar; DEMO-AP-PAY-001 is a separate direction=ap supplier payment. Maker/checker accounts are distinct. No raw SQL and no product-code change.
- Finance module proceeded with no unexplained failure. HR and site/QHSE, full all-module rerun, and remaining interesting states are pending; Gate D/E not run.

# 2026-10-18 - RUN 1b-3 Gate C procurement module checkpoint

- Procurement focused test red was a diagnosed missing-module import before implementation; green `npm.cmd --prefix backend test -- --runInBand --runTestsByPath src/scripts/__tests__/company-demo-procurement.test.js` -> PASS, 1 suite/1 test/0 skipped, 0.270 s, exit0. No assertion-level pre-fix red is claimed. Real module rerun returned `created=0`.
- Seed command `npm.cmd --prefix backend run seed:company-demo:procurement` first complete receipts execution -> exit0/~2.22 s/created8; return follow-up -> exit0/~1.58 s/created1; complete rerun -> exit0/~1.53 s/created0. Read-only count command `node .scratch-company-demo/procurement-counts.js` -> exit0/0.454 s. Counts: PR12, RFQ4, quotes3 on RFQ-00001, PO10, delivery3, MIR3, GRN2, supplier return1. Numbers: PR-00001..12, RFQ-00001..04, PO-00001..10, DLV-00001..03, MIR-00001..03, GRN-00001..02, SRN-00001.
- Verified states: RFQ-00001 is draft/award pending with three quotes; PO-00001 has two accepted partial receipts DLV-00001/00002; DLV-00003 on PO-00002 is rejected. SRN-00001 is linked to accepted GRN-00001, not rejected DLV-00003. PR-00001 remains draft. Read-only active template evidence shows purchase_requisition has no owner_ceo step. Defects C-PROC-001 and C-PROC-002 are MEDIUM and recorded in STATE: absent CEO approval step, and no supplier-return path for a fully rejected MIR without GRN. No product change.
- Documented maker/checker role corrections and corrected response mappings in STATE. User requested “READY FOR PROCURE-TO-PAY UI TESTING”; note recorded with exact document numbers and explicit unavailable paths. Continue module c; the whole-seed rerun and all nine states remain pending.

# 2026-10-18 - RUN 1b-3 Gate C masters module checkpoint

- Start verified at `4a297ce` on `closeout/batch-a-to-6`; exact demo API was healthy. Owner decisions recorded in STATE: two guarded warehouse inserts only; use the existing 12 cost codes; create employees through workflow_owner; C-MASTER-001/002 MEDIUM. No product-code changes.
- Masters focused command `npm.cmd --prefix backend test -- --runInBand --runTestsByPath src/scripts/__tests__/company-demo-masters.test.js`: PASS, 1 suite/2 tests/0 skipped, 0.413 s, exit 0. Earlier import failure was diagnosed as the new helper not yet existing; red assertion runs exposed a fake SQL parameter-index error in the test recorder (corrected). This does not count as a functional red reproduction; real full-module rerun is the idempotency evidence.
- `npm.cmd --prefix backend run seed:company-demo:masters`: exit 0, ~2.58 s. Full second module rerun: exit 0, ~2.38 s, `created=0`. API count command `node .scratch-company-demo/master-total-counts.js`: exit 0, 0.516 s. Totals: clients3/projects3/phases12/milestones9/team assignments26/cost codes12/BOQ sections3/BOQ items15/suppliers6/subcontractors2/materials30 (25 demo plus 5 pre-existing)/warehouses2/locations9. Project progress readback A55%, B90%, C5%. Warehouse raw SQL limited to the two approved rows; all other records via authenticated APIs.
- Several diagnosed one-line seed corrections preceded completion (supplier roster key, location role grant, supplier enum, catalog-read role). Exact failed commands/statuses are recorded in STATE. No unexplained module failure occurred. Procurement, finance, HR, site/QHSE, whole-seed rerun, document-number table, nine-state verification, Gate D and Gate E remain NOT RUN.

# 2026-10-17 - RUN 1b-3 Gate C blocked at masters preflight

- Harness checkpoint `aaf1df9`: import target resolved to existing helper; the earlier MODULE_NOT_FOUND was because it was run before helper creation. Red reproduced with one diagnosed `TypeError` in the test recorder; both POST-count assertions now use `(call) => (call[2] || {}).method === 'POST'`. Focused red: 1 suite, 1 passed / 1 failed, 0.29 s, exit 1. Focused green: 1 suite, 2/2 passed, 0 skipped, 0.375 s, exit 0.
- Read-only proper-role probe command `node .scratch-company-demo/master-counts.js`: exit 0, approximately 0.9 s. `GET /api/clients`, `/api/projects`, `/api/suppliers`, `/api/subcontractors`, `/api/items`, `/api/warehouses`, `/api/costing/codes` all returned 200; counts respectively 0, 0, 0, 0, 5, 0, 12. Counts are current API rows, not created rows. No API writes were made.
- Static route inspection confirms the mounted warehouse API has no create route: `/api/warehouses` exposes GET collection/detail and POST movement/transfer/reservation operations only; v1 aliases the same route set. Project provisioning also contains no warehouse creation. The two required warehouses cannot be created through the permitted services/API. Direct SQL is disallowed for creation, and product changes are disallowed, so masters cannot satisfy its required entities.
- C-MASTER-001 remains MEDIUM (broken flow/capability): no authorized warehouse-creation endpoint/service. Gate C is BLOCKED before module execution; masters module created 0 records and its module-specific idempotency test was not written/run. Procurement, finance, HR, site/QHSE, second full run, document-number list, and nine-state check are NOT RUN. Gate D and E are NOT RUN. No business rows were changed.
- Next action: resume masters only after a supported warehouse create API/service path is made available or scope changes to authorize its implementation. Continue with masters idempotency tests/count/commit before procurement.
# 2026-10-17 - RUN 1b-3 Gate C helper checkpoint and masters API blocker

- Diagnosed import resolution: from `backend/src/scripts/__tests__`, `../company-demo-business` resolves to the existing `backend/src/scripts/company-demo-business.js`; the earlier MODULE_NOT_FOUND occurred because that helper had not yet been created, not because the require path was wrong. PowerShell `Test-Path` confirmed the resolved file exists.
- Failing-first reproduction after import diagnosis: `npm.cmd --prefix backend test -- --runInBand --runTestsByPath src/scripts/__tests__/company-demo-business.test.js` -> 1 failed suite, 1 passed / 1 failed tests, 0.29 s, exit 1. Exact red cause was the test's `options.method` dereference on a GET call (`TypeError`, no code). Fixed both POST counters to `(call) => (call[2] || {}).method === 'POST'`.
- Green focused command -> 1 suite, 2 passed / 2 tests, 0 skipped, 0.375 s, exit 0. It covers exact-target rejection before an API call and mock-API stable-key idempotency (first run creates 2; second creates 0). This is helper-only evidence, not proof of a real business module or live dataset rerun.
- Masters capability preflight: route source inventory shows `/api/warehouses` has GET collection/detail and POST movements/transfers/reservations, but no POST warehouse creation. The v1 router aliases the same routes and has no create alias. `projectProvisioning.js` contains no warehouse creation. Creating warehouses would therefore require a raw SQL write or a product/API change; both are outside this request's allowed seed actions. No POST probe or database write was made.
- Gate C STOP/FAIL before the masters module. Masters: created by this run=0; live starting counts were not queried; module tests not written/run. Procurement, finance, HR, site/QHSE, second full seed, document-number table, and all nine-state checks: NOT RUN. D/E: NOT RUN. No demo business records were written.
- Defect logged: C-MASTER-001, MEDIUM — no authenticated warehouse-creation service/API is available to seed the required two warehouses through the permitted path. No product code change. Next action: provide an authorized supported warehouse-creation API/service path or authorize product endpoint work, then resume masters before other modules.
# 2026-10-17 - RUN 1b-3 STOP at Gate C safety tests

- Gate B remains PASS and its docs checkpoint is committed as `a9b39bc`. Gate C FAIL/STOP at the focused seed-helper test step; D and E are NOT RUN.
- Failing-first attempt 1: `npm.cmd --prefix backend test -- --runInBand --runTestsByPath src/scripts/__tests__/company-demo-business.test.js` exited 1 before tests ran (1 failed suite, 0 tests). The test imports the not-yet-created helper; this was not valid assertion-level red evidence. Redacted error: module not found (`MODULE_NOT_FOUND`; no application/API call).
- Attempt 2, after adding the helper: same command exited 1; 1 suite, 1 passed / 1 failed. The target guard passed. The idempotency test recorder threw `TypeError` because it dereferenced missing options on a GET call (no error code). Stop after two failed attempts at this step; no third test run, helper correction, or business-seed attempt.
- No business data writes, reset, or other mutations occurred. Target health remains read-only evidence from Gate B. New local files `backend/src/scripts/company-demo-business.js` and `backend/src/scripts/__tests__/company-demo-business.test.js` are incomplete and uncommitted; preserve them for continuation. Scratch digest helper remains under `.scratch-company-demo/` and uncommitted.
- Next action in a new continuation: inspect and correct the test recorder with safe GET handling, rerun only this focused test, then continue C implementation only after both guard and stable-key idempotency assertions pass. Do not start D/E before C passes.
# 2026-10-17 - RUN 1b-3 Gate B account idempotency checkpoint

- Start: `f3e92a9a0144852caa5425d969cce77ec0de6f1c`, branch `closeout/batch-a-to-6`; working tree was clean. Only target: `erp-demo-20261017` / `construction_erp_demo`.
- Focused command `npm.cmd --prefix backend test -- --runInBand --runTestsByPath src/scripts/__tests__/company-demo-safety.test.js`: PASS, 1 suite / 34 tests, 0 skipped, 0.564 s, exit 0.
- Read-only `GET http://127.0.0.1:8092/api/health`: HTTP 200, database healthy. `docker compose ... ps --format json` could not inspect service state because Docker Desktop denied its engine pipe (exit 1); no retry or Docker mutation followed.
- Scratch-only digest helper queried the 38 `demo-*@demo.example.com` users ordered by id and SHA-256 hashed ordered `(id,password,token_version)` tuples. Before seed: accounts=38, digest=`73ff43c906bdcea9b2219daa158df48c23caed6a66a3e481c383c247078e06bc`. Seed command `npm.cmd --prefix backend run seed:company-demo` ran twice; each exit 0, about 7.4 s, accounts=38, created=0, logins=38. Post-run digest after each: same 38 and same digest. Hashes, token versions, credentials and environment values were not printed. The current roster's total is 38, including its bootstrap `workflow_owner` entry.
- Owner-run failing-first evidence supplied with this request: at `e1a6adb`, 1 failed / 33 passed and only the email-validation test failed; at `f3e92a9`, 34 / 34 passed. Current 34-test focused suite also passed. No baseline replay was needed or performed in this run.
- Gate B: PASS for the defined 38-account roster, two idempotent reruns and current safety suite. Gate C, D and E: NOT RUN. No company business records were seeded. Docker inspection denial was bypassed with a successful read-only health check; it did not block Gate B.
- No source/test edits, reset, raw SQL writes, pilot/clone access, external sends, product fixes, or review-report staging. `.scratch-company-demo/account-digest.js` is local scratch only.
# 2026-10-17 - Demo continuation stopped during regression-evidence setup

- Pre-commit hygiene command output: git diff --cached --check exit 0; exactly 9 scoped staged files; git ls-files --eol reports i/lf and w/lf for all 9. Credentials, scratch directories and excluded review reports are absent from the index. This is file hygiene only, not a business verification gate.

- Resumed from e1a6adb on closeout/batch-a-to-6. Preserved the three inherited working-tree changes: the email-validator test, demo.example.com initializer/reset correction, and Compose bootstrap email correction. The saved .demo/stage-1.json initially reported 38 accounts, 37 created and 38 logins; its execution was from the previous continuation and is not a newly executed reset in this session.
- Current focused command: npm.cmd --prefix backend test -- --runInBand --runTestsByPath src/scripts/__tests__/company-demo-safety.test.js -> PASS 1 suite, 34 tests, 0 skipped, 3.697s, exit 0. This includes the email-contract regression and unchanged target/reset guards. The inherited fix was already present before this session; fresh failing-first evidence has NOT been established.
- Docker 28.3.2 inspection found all three demo runtime services stopped (Exited 255). Guarded node backend/src/scripts/seed-company-demo.js --up -> exit 0. Final inspected demo db/backend healthy, frontend Up, migrate Exited 0. Both required ports remain outside current netsh exclusions. Only erp-demo-20261017 was started; no rebuild, pull, reset, seed of business data, pilot or clone operation.
- Current account command: node backend/src/scripts/seed-company-demo.js --accounts -> exit 0; stage=1, accounts=38, created=0, logins=38, canonical=33, compatibilityAndSafety=5, externalSends=0, rawSqlWrites=0. This proves 38 real logins and a duplicate-free account rerun. Existing-account branch performs no password update; password hashes/token versions were NOT independently compared. The existing result file was refreshed by this run.
- STOP: two failed attempts to reconstruct baseline regression evidence. Attempt 1: inline node -e command was mangled by Windows argument quoting; SyntaxError: Unexpected token ':' (exit 1), before baseline execution. Before attempt 2 the command text was inspected and moved to a JavaScript file. Attempt 2: node .scratch-company-demo/resume-accounts.js --baseline -> Account verification failed; raw details withheld (exit 1). The helper catches failures from native Git invocation/module evaluation; exact second cause is UNPROVEN because its handler suppressed details. Neither is an expected-red regression result. No third baseline attempt or subsequent seed/sweep/flow operation.
- Next authorized continuation: inspect the helper/source without running it; replace the blanket diagnostic with a safe error name/code, and obtain baseline source with native PowerShell git show rather than a Node child process. Reproduce the regression against e1a6adb, then run the current focused tests. Compare pre/post user IDs, password hashes and token versions in memory around another guarded account rerun, emitting booleans only. Complete and checkpoint this evidence before the API/service-only company seed, dataset idempotency, all-role API and EN/AR UI sweeps, invariants and scripted flows.
- Gates: B current login/count/rerun checks pass, but full evidence remains PARTIAL; C/D/E NOT RUN. No company business records were created in this session. See docs/DEMO_VERIFICATION_REPORT_2026-10-17.md. Batch 5A remains functionally complete, gates deferred; full fresh-DB PG acceptance, Docker test stage, disposable golden and five-run v1-contract/token-typing acceptance remain OPEN. No UAT/finance/production sign-off.
- No push, PR, deployment, external message, paid service, legacy role switch, auth-validator weakening, secret output or unscoped database write. Ignored credentials and scratch evidence remain uncommitted. Scratch helpers are retained locally only. Existing historical checkpoint text below is superseded by this entry for the demo status.


# 2026-10-17 - Phase B stage 1 STOP; Gate B failed; C not started

Local stop/scaffold checkpoint5d8b52c;14files LF,post-commit whitespace exit0,tracked tree clean. Remote remains5912917. STATE updated after checkpoint; no third account attempt/no implementation change afterSTOP.
5A policy5912917 pushed after exact GitHub-destination approval; 5A remains functionally complete, gates deferred, production NO-GO. New demo scaffold uses guarded UI8092/PG55442/construction_erp_demo, local images/current built UI, internal-only backend/db and credential-free nginx ingress. No full suite, Docker test stage or broad verification rerun. New safety tests:1 suite/33 tests PASS/0 skipped (0.327s); guarded reset was not executed.

Two account-step failures require STOP:1)ECONNREFUSED from host mappings on internal-only network, diagnosed mappings`:0`, fixed/tested via ingress; post-fix demo DB read users1 and HTTPhealth200;2)bootstrap loginHTTP400. Local Joi.email proves `.invalid` is rejected, reserved`demo.example.com` accepted. No third login or seed attempt; no SQL bypass or auth-validation change. D-001 MEDIUM demo configuration blocker. API account creation0; actual users1/38, projects/clients/suppliers/procurement/finance/employees0;130 migrations;251 public-table counts exported. All9 interesting states missing; Gate B failed, C0 chains/0 isolation routes/0of38 accounts/0of2 languages, severities unmeasured.

Docker before/after25->29 containers,595->597 volumes,8->10 networks; baseline removals0 each, additions only4 demo services/2 named volumes/2 networks. Demo retained, db/backend healthy, frontend running, migrate exit0; pilotHTTP200, protected stacks untouched. Reports and proposed exact resume in STATE.md and DEMO_ENVIRONMENT_VERIFICATION_2026-10-17.md. Preserve generated ignored credentials/evidence. No automatic retry; no additional push while Gate B failed.

# Prior checkpoint

# 2026-10-17 - Owner replacement Gate A met; 5A functionally complete, gates deferred

Whole-diff audit now done with native Git/grep-equivalent only: 897e823..a0dbca7, 58 files / +3652 -92 (backend/frontend48 / +1655 -69); whitespace exit0; no unresolved HIGH finding, no removed assertions or changed skip/only/timeout calls matched. Disclosed9 conditional TEST_PG suites and17 historical allowlist additions. `lint:guards` -> ok/exit0; permitted single CI root build -> Compiled successfully/exit0 within about two minutes (initial sandbox spawn EPERM, execution outside sandbox passed). Documentation-only continuation; focused changed-code tests not applicable. Full gates not run.

STATE.md DEFERRED_GATES names every skipped acceptance gate: must pass before any UAT sign-off, finance sign-off or production move; production remains NO-GO. v1-contract/token-typing remain unexplained:1 clean full run/50 clean loop runs, cause unproven. S-00638(a)/43(b),23v1 header fixes,15 internal register/capped-total LOW candidates remain documented; S-001 discrepancy undetermined. Authorized branch push next, then Phase B per supplied demo requirements, seven staged checkpoints; C requires Gate B. B/C new safety and focused changed-file tests only; never weaken/skip guards or run full suites. scratch_pdf.txt untouched/needs decision.

# Historical checkpoint

# 2026-10-17 - STOP after two audit-helper failures; full PG1 passed

GateA NOT MET /5A incomplete. Audit attempt1 inline PowerShell ParserError (avoidable deviation from script-file instruction), attempt2 replacement file Node spawnSync git EPERM inside sandbox. No third audit attempt; operational STOP, not a PG failure. In-flight PG1 finished on feb2e49:130 migrations,93/93 suites/1,986/1,986 tests passed,209.927s,exit0; v1 PASS10/token PASS13, new diagnostics0. Controller prevented PG2, then two exact owned controller PIDs stopped after cleanup; no PG2 log. A4 streak1/5; PG2-5 and every later Docker/golden/mocks/frontend/i18n/guards/lint/build gate NOT RUN. Final A5 whole-diff scan incomplete; do not infer it passed from earlier scan.

A1 logs verified4 suites/68 tests; A2 all50 fresh idle/load runs/590 tests passed without reproducing failures (causes UNPROVEN); S003 warning4109a01 unit9/PG32 green; headerfeb2e49 unit63/PG35 green. Fresh GET448/254 arrays/58 absent headers, down23; original81 classified38(a)/43(b),15 internal missing-header/capped-service totals remain LOW candidates. S001 discrepancy undetermined/non-blocking. Current file:line table/limits and exact errors in report.

Final exact names25 containers/595 volumes/8 networks match baseline, differences0 each;54 owned PG/anonymous volumes removed, no prune/protected mutation. Pilot healthy/HTTP200; finalRAM2,233MiB/CPU9%, loads/controllers stopped. B/C not started: demo counts/states unmeasured;5B tested0 chains,0 isolation routes,0of38 accounts and0of2 languages; no severity totals. No push/PR/deploy. STATE exact resume: repair audit in file/native Git under new continuation, remove STOP only intentionally; resume PG2 only with identical feb2e49 source, otherwise restart0. scratch_pdf.txt untouched CRLF; excluded reports ignored/unstaged. Six-doc stop checkpoint only.

# Prior implementation checkpoint

# 2026-10-17 - A3/A3b focused green; A4 full gates next

A3 warning4109a01 verified. A3b header parity:3 new tests red first, one-line fix; unit2 suites/63 tests and PG3 suites/35 tests passed,130 migrations,exit0. Full GET inventory448/zero5xx, directory exact totals preserved. Original81 missing arrays classified38(a)/43(b);23v1 shapes share header fix,15 internal registers plus capped-service true totals remain named LOW candidates. S-001 discrepancy undetermined. All broad gates unrun on final source; next A4 FULL PG1 of5 consecutive fresh DBs, no heavy parallel work, stop first failure. A2 50/590 does not count for A4. STATE exact resume; B/C not started/no push; source/env/deps safety preserved.

# Prior A3 checkpoint

# 2026-10-17 - A3 stale-receipt warning verified; A3b next

S-003 required warning now implemented: configurable RECONCILIATION_STALE_RECEIPT_HOURS default72; INFO below/at threshold, WARNING above with MIR/PO/age; posted GRN resolves; no age-only integrity violations, quantities unchanged. New operator doc. Test-first unit red9 failures incl3 header cases; PG red5 failed/5 passed (missing notices). Warning green unit1 suite/9 tests and PG warning/reconciliation/golden3 suites/32 tests,130 migrations,exit0. Timings/raw logs in report. Next implement already-red v1 header parity, checkpoint, then A4 counter0/5/broad gates. A2 50/590 passed, original causes unproven. B/C not started/no push; STATE updated; header test draft unstaged.

# Prior A2 completion checkpoint

# 2026-10-17 - A2 all50 reproductions passed; A3 red tests next

A2 complete: token idle15/load15 and v1 idle10/load10,50 fresh DBs/50 suites/590 tests passed, zero failures/new unavailability diagnostics,130 migrations per DB. Neither historical timeout/503 reproduced in any mode; causes unproven, no speculative fix. V1 load valid sample CPU93%/RAM1,350MiB; post-group CPU5%/RAM2,013MiB. Exact post-A2 inventory25/595/8 containers/volumes/networks, zero name differences from baseline; pilot healthy/HTTP200; all owned PG/anonymous volumes removed, no protected mutation. Next run drafted A3/A3b tests RED, then implement/verify focused GREEN; A4 counter0/5 and broad gates unrun on final source. B/C not started/no push. Full table/timings/evidence in current report; STATE resume updated.

# Prior v1-idle checkpoint

# 2026-10-17 - A2 v1 idle10 passed; final loaded mode next

V1 idle10/10 suites,100/100 tests passed on10 fresh DBs/130 migrations each; A2 aggregate40 suites/490 tests with token modes, zero failures/unavailability diagnostics. Root causes still unproven. Installed pg-pool:224 proves queued acquisition can time out at configured5000ms, not that it did. Single no-PG timing sample: bcrypt pair107/141ms idle/load, scrypt pair141/243ms;12-worker workload terminated. Next v1 LOAD1..10. A4 count0/5; three A3/header test drafts unrun, app remains ed94887. B/C not started/no push. STATE exact resume; timings/logs in current report.

# Prior token-mode checkpoint

# 2026-10-17 - A2 token idle/load 30/30 passed; v1 next

Token modes: idle15/15 plus CPU-load15/15, total30 suites /390 tests passed, zero failures;130 migrations per fresh disposable DB. Underlying503 diagnostic paths emitted0 times. Historical OAuth failure not reproduced; no cause or source fix proven.12-worker workload per loaded run; valid sample CPU82%/freeRAM1,803MiB; CPU stderr logs empty. Invalid sandbox WMI sample excluded. Exact next resume v1 IDLE1 (up to10), then v1 LOAD (up to10). A4 counter0/5; A3/header test drafts unrun/uncommitted. No B/C/push. Timings and evidence paths in current report; STATE updated.

# Prior A2 idle checkpoint

# 2026-10-17 - A2 token idle 15/15 passed; loaded mode next

A1 ed94887 checkpoint committed after a diagnosed CRLF cached-check failure was corrected to LF; required trailers present. A2 idle token loop: 15 separate disposable DBs, 130 migrations each, 15/15 suites and 195/195 tests passed, all exits 0; raw unfiltered logs and sampled locks retained under .scratch-5a-resume/token-idle-{1..15}*.log. 503 not reproduced idle; cause unproven. Compare-and-swap protects legacy hash replacement; scrypt occurs before transaction; pool max20/default connect bound5000ms. File:line evidence and actual timings in 5A report.

Next: A2 token load (12 workers, up to15), then v1 idle/load up to10 each. No unrelated heavy parallel work. A4 counter0/5; A3 drafted tests unrun/uncommitted. Static S-006 classification: 38 LOW register/pagination candidates, 43 intended lookups/aggregates; full81-route document added, no fixes claimed. S-001 discrepancy undetermined. B/C not started/no push. STATE records exact resume point and draft test preservation.

# A1 checkpoint history

# 2026-10-17 - A1 diagnostics complete; controlled A2 reproduction next

Resume d7c7664, initially no working-tree changes. A1 production change 22 additions / 8 removals (30 lines): sanitized error-code/name/message-class logging for internal auth, shared/v1 limiters and idempotency; responses unchanged. Intended red 6 failures after one diagnosed zero-test fixture setup error; focused green 4 suites / 68 tests, 8.034 s, exit 0 (logs .scratch-5a-resume/a1-{red,green}.log). No assertions, timeouts, deps or env files changed.

Docker 28.3.2 within 0.723 s; names baseline 25 containers / 595 volumes / 8 networks. Six protected pilot/sweep containers running (names only). Host free RAM 1,354/16,005 MiB, logical CPUs 16, CPU load 18%. Permitted pilot ps healthy, HTTP 8090=200, no start or other protected mutation. Exact next checkpoint/resume point in STATE: A2 token-typing idle iteration 1, then bounded idle/load token/v1 reproduction. A4 counters 0/5 after source changes; all broad gates and S-003/S-006 classification pending. B/C not started; no push/PR/deploy; scratch_pdf.txt untouched CRLF.

# Historical checkpoint at d7c7664

# 2026-10-17 - Controlled A/B/C run: Gate A FAILED, STOP

Started at 2264ab1 on closeout/batch-a-to-6. A2 full PG run 1 applied 130 migrations, then FAILED: 91 passed / 2 failed suites, 1,980 passed / 2 failed tests, 287.199 s, exit 1. v1-contract timed out at 30,000 ms (9/10 tests passed, suite 57.198 s); token-typing concurrent grants expected [200,200], received [200,503]. No afterAll timeout in this run. Consecutive complete passes = 0; runs 2-5 NOT RUN. All remaining A2 gates NOT RUN after the first failure. Batch 5A remains incomplete; Gate A failed; demo Phase B and testing Phase C not started; no push/PR/deploy.

Harness safety prerequisite now uses Docker-assigned loopback ports, validates exclusions/protected ports, captures activity/locks before teardown and removes only the owned container with its anonymous volume. Failing-first source-contract test: 2 failed -> 2 passed (an earlier path-setup error executed zero tests). No application, assertion, timeout, migration, dependency or env-file changes. Failure snapshot after Jest exit: one observer session / two granted locks / no other sessions; cannot establish the live timeout cause. Root causes remain unproven; no claim of a timeout fix.

Docker 28.3.2 available within 30 s; no restart. Exact-name inventories before/after: containers 25/25, volumes 595/595, networks 8/8, differences 0 each. Pilot permitted ps: db/backend/frontend healthy, migrate Exited (0); HTTP 8090 = 200 twice. Only erp-r02-gate-20261017161730 on mapped port 61067 was created/removed. No pilot/sweep mutation. Full evidence and A3 file:line table are in the current 5A report; raw log SHA256 00EB92E288C2FE9469F99912B09269E66293C98C10325D13C801FC0C07A1F3D4.

A3 limits: S-003 lacks the required age-threshold stale-receipt warning (MEDIUM); historical diff adds 17 aggregate allowlist entries and nine TEST_PG suite conditionals; no removed assertions/raised timeouts found. Existing list table: 448 GET rows, 254 array responses, 81 missing count headers; not a claim of 81 defects. S-001 screenshot unit discrepancy unproven. Next resume: the two failed tests and missing S-003 warning, then all five fresh full suites and remaining gates; STATE.md records the exact point. scratch_pdf.txt untouched, tracked CRLF, needs user decision.

# Historical checkpoint at 2264ab1 (superseded above)

# 2026-10-17 - Batch 5A diagnosis STOP; no completion or push

Started clean at 7d15806; implementation/tests unchanged from cc1a3ea. Docker info -> 28.3.2 (0.275 s); permitted pilot status healthy, Up 15 -> 18 minutes, HTTP 8090 -> 200 twice. Leader lock is nonblocking pg_try_advisory_lock(hashtext('conerp-sweep:replenishment')); a separate per-material/project transaction advisory lock can block. Inspected connection cleanup uses finally. Gate explicitly --runInBand; shared-state leakage and exact historic timeout cause remain unproven.

Fresh standalone actual output: 130 migrations; PASS v1-contract.pg.test.js (14.85 s); Test Suites: 1 passed, 1 total; Tests: 10 passed, 10 total; Time: 15.456 s; route loop 3914 ms; erp-r02-gate-20261017150911 removed; exit=0. 19 activity/lock samples; zero blocked sessions/ungranted locks. The temporary observer then failed on its mount-format quoting. After correcting that helper, attempt 2 failed before migration/Jest on port 55930; netsh exclusion 55916-56015 proves this setup conflict. Two operational failures -> STOP, no third attempt; one successful suite is not ten successful iterations. Full failure text and exact evidence appear in the current defect report and ignored .batch5a-closeout-errors.log.

All FIVE complete PG runs, Docker test stage, golden, mocks, frontend CI, i18n check/parity, guards, API lint and build NOT RUN in this session (0 suites/tests/checks). No source/test fix; no timeout/assertion relaxation. Batch 5A INCOMPLETE; no push/PR/deploy. Exact-name final inventory equals baseline: 25 containers / 595 volumes / 8 networks, zero name differences; only two owned anonymous volumes removed. No protected environment mutation. scratch_pdf.txt untouched, tracked CRLF, needs user decision. Next authorized resume: reliable observer/available ports, finish sampled reproduction, then narrow proven fix if needed and every requested gate. Four documentation files only; excluded reports ignored/unstaged.

Documentation checks: git diff --check and git diff --cached --check -> exit 0; exactly four scoped documents staged; excluded-review staged name list empty; all four i/lf w/lf and CR_bytes=0. These checks do not substitute for the unrun product gates.

# Historical checkpoint at 7d15806 (superseded above)

# 2026-10-17 - Batch 5A verification resumed; STOP on full-PG run 3

Docker healthy after user recovery (28.3.2); no agent restart this resume. Pilot db/backend/frontend healthy, Up 50 seconds initially / Up 15 minutes at final check; HTTP 8090 returned 200; migrate remained Exited (0). No pilot start or other mutation. Inventory 25 containers / 595 volumes / 8 networks; all pre-existing resources retained. Three newly created PG containers removed by runners; their three anonymous volumes survived and were subsequently verified unattached, matched by exact creation timestamps and removed by exact name. Volume count returned to 595; no network removed or protected-stack operation.

Verification of unchanged cc1a3ea source: full PG run 1 PASS 93 suites / 1,982 tests, 225.674 s; run 2 PASS 93 / 1,982, 201.179 s; run 3 FAIL 92 passed / 1 failed suites and 1,981 passed / 1 failed tests, 297.801 s. Each applied 130 migrations. v1 full-suite results: PASS (30.371 s), PASS (28.959 s), FAIL (60.718 s), NOT RUN, NOT RUN. Latest scope/pagination refinements passed all three times. Failure is the 30-second route-contract test timeout at :71 plus 30-second afterAll timeout at :58; last route-loop request is POST /api/v1/materials/replenishment/sweep. Source/schema trace identifies the synchronous database-wide sweep and uncancelled request; exact query/lock cause not captured, no SQL schema error observed. Complete failure text and limits are in the defect-fix report; raw outputs are in ignored .batch5a-verify-pg-run-{1,2,3}.log.

Stopped on first failed run without retry or code changes. Runs 4-5, Docker test stage, golden and all requested host gates NOT RUN in this resume. Batch 5A remains incomplete. Next: separately authorized disposable diagnosis/fix, then all five full suites and remaining gates. STATE.md and CLOSEOUT_LOG.md updated; excluded reports untouched/unstaged; documentation-only checkpoint.

# Historical recovery stop at 8dac539

# 2026-10-17 - Batch 5A verification stopped at Docker recovery

Verification-only resume at cc1a3ea on closeout/batch-a-to-6. Initial working tree clean. Docker info outside the sandbox did not answer within 30 seconds. Per the explicit recovery authorization, stopped Docker Desktop and com.docker.backend processes and launched the default Desktop executable. Recovery polling produced no successful docker info result within three minutes: poll 1 had no usable exit status, polls 2-11 timed out; final recovery exit 1, manual Docker Desktop/WSL restart required. No second restart or WSL command executed.

STOP before steps 0c/0d and all verification gates. Pilot before/after status and uptime unavailable; no compose command or pilot HTTP check. No container, volume or network removed; all resources left in place, prior disposable cleanup still unconfirmed. No direct pilot/sweep/demo operation; availability after the authorized daemon restart is unverified. Full PG executed 0 suites/tests; v1 full-suite runs 1-5 all NOT RUN (0/5); Docker/golden/backend/frontend/i18n/guards/API lint/build all NOT RUN in this attempt. No historic pass is carried forward. Next action: user restarts Docker Desktop manually, or wsl --shutdown then reopens Desktop; resume the bounded health check and remaining requested steps. Documentation-only checkpoint; Batch 5A remains incomplete. See STATE.md and the defect-fix report for command evidence.

# Historical checkpoint at cc1a3ea

# 2026-10-17 - Batch 5A last scope fix; final verification blocked

HIGH team listing defect reproduced (18 passed / 4 failed), reported, and fixed in SQL before counting/pagination on both team routes. Distinct supplier/client fixtures remove equality ambiguity without changing the aggregate assertion or allowlist. Focused real PG: 3 suites / 28 tests passed, 130 migrations; aggregate unexplained=0 and server failures=0. Application source unchanged since that pass; later test-only pagination refinements remain pending PG verification.

S-002 before/after snapshots give identical exact results for all 20 route/role observations; team leak predates S-002, which does not widen these five routes. Post-final-edit host gates pass: backend 67/1110, frontend 42/341, i18n 36 namespaces/2871 keys, API lint 1/1, guards, CI build. Full-PG migration connection terminated, then Docker engine /_ping timed out twice. Docker test stage and golden stalled and were interrupted; no pass claims. v1 full-suite runs: first never reached Jest, remaining four not run (0/5 complete). No protected environment touched or restarted. Stop recorded in STATE.md; engine recovery, disposable cleanup and all final gates/five full-PG runs remain required. See docs/BATCH_5A_DEFECT_FIX_REPORT_2026-10-17.md for exact IDs, evidence and limits.

# 2026-10-15 — R3.2 aggregate ageing

AR/AP ageing now aggregates allocations and buckets in SQL; the focused old-vs-new reference plus existing finance-flow PG tests pass 2/2 suites / 10/10 tests. Existing finance mock suite passes 14/14. Fresh golden reconcile passes 16/16 at 127 migrations. On the expanded 150k invoice + 150k payment + 150k allocation workload, AR ageing is 300.63 ms and the four-query cash-flow data path is 309.87 ms. Container `erp-r3-perf-20261015051206` removed. See `docs/R3_EVIDENCE.md`.

Next R3.3: make commitments GET paths read-only; move commitment updates into purchase-order/subcontract source transactions and outbox/event handling. R3.4–R3.6 remain open; R4 not started.
# 2026-10-15 — R3.1 journal validation

Migration 0065 now indexes `journal_entry_lines.journal_entry_id` and replaces the deferred row trigger with statement-level ID collection plus one deferred check per affected entry and transaction. The focused tracked PG suite passes 6/6, including multi-statement balance, unbalanced insert/delete rollback, update across parents, bulk insert, and simulated 0064 upgrade. The same 300k-line benchmark committed balanced entries in 3,116.99 ms with validation enabled. Lookup uses the new index (14.594 ms; 717 buffers vs 13.933 ms and 1,911 before; elapsed similar with fewer unrelated pages read). Fresh performance run applied 127 migrations and removed `erp-r3-perf-20261015050435`.

Next R3.2: aggregate AR/AP ageing SQL and old-vs-new equivalence tests using seeded data. R3.3–R3.6 remain open; R4 not started.
# 2026-10-15 — R3.0 baseline captured

R3.0 baseline PASS before implementation changes: 126 migrations; 150,000 invoices, 100,000 purchase orders, 75,000 commitments, and 300,000 balanced journal lines. `EXPLAIN (ANALYZE, BUFFERS)` reproduced sequential scans on journal-entry lookup, invoice list and aggregate, project PO filtering, and commitment COUNT numbering. Disposable container `erp-r3-perf-20261015045726` removed, exit 0. Full plans and times are in `docs/R3_EVIDENCE.md`; repeatable runner and seed are `backend/scripts/r3-performance-gate.ps1` and `backend/src/scripts/r3-performance-baseline.js`.

Next R3.1: inspect migration conventions, then implement migration 0065 with the journal-entry-line index plus statement-level balance validation; prove balanced posts, unbalanced rejection and rollback, and fresh-schema plus 0064-upgrade application. R3.2–R3.6 remain open. R4 not started.
# 2026-10-15 — R2 final close and R3 gate

R2 is closed. The mutation registry reports 592 fixtures, 9 documented exemptions, and 0 pending/unregistered/stale/redundant routes. Of the fixtures, 590 passed audit-and-rollback checks and two existing replenishment sweeps passed their documented audit-only check.

Final gate evidence: backend mock PASS 60 suites / 1,059 tests; tracked PostgreSQL gate PASS 76/76 suites and 1,871/1,871 tests, 126 migrations, disposable container `erp-r02-gate-20261015044641` removed, exit 0; frontend PASS 32/32 suites and 131/131 tests; i18n check PASS and parity PASS 35 namespaces / 1,288 English keys; lint guards PASS; root build compiled successfully, exit 0; fresh seeded golden reconciliation PASS 16/16 with zero violations and disposable container `erp-r02-gate-20261015045022` removed. Full command evidence is recorded in `docs/CLOSEOUT_LOG.md` and `docs/R2_SCORECARD.md`.

R3 begins after the R2 close commit. R3.0 must capture only REV-004, REV-005, and REV-016 from the review report, realistic seeded row counts, and baseline query plans before any fix. R3.0–R3.6 remain unverified. R4 has not started.
# Closeout progress (append-only)

## 2026-10-15 — R2b.2 task B checkpoint

OAuth required attributed audit, transaction-bound last_used_at; MCP proposal and tool/activity audit transaction; agent rejection logs in claim transaction and approval completion logs in completion transaction. Preview already audit-gated; covered without runtime change. Draft-only owner fallback fixes NOT NULL failure. Final original-service regression: 10 failed / 2 passed; fixed focused 3 suites / 31 tests PASS. Registry 4 additional endpoints / 9 tests PASS; pending 323 -> 319. Accumulated 276 / 601 includes 2 documented audit-only exceptions; 6 exempt. Mapped-handler transaction boundary documented/tested in STATE.md; do not claim complete global atomicity.

Checkpoint: mock 60/1,056; guards; frontend 32/131; i18n 35/1,287; build; golden 16/16 all PASS. First full PG 1 failed / 1,222 passed tests (payroll DELETE audit fixture); focused payroll + cost-posting 2/23 PASS; full diagnostic rerun pending. Stop at requested context checkpoint after commit/state update; next C finance-ledger + aliases, then inventory, project-setup, organizations, rest; accepted HR deletion/QHSE duplicate fixes still pending. No R3.

Diagnostic full PG reproduced record_in_use on payroll DELETE. Fixed only that happy-path fixture to insert an empty draft period, independent of other suites' active employees; migration 0010 intentionally protects payroll_details references. Final full PG PASS 74 suites / 1,223 tests (+1/+22 vs requested baseline); exact container removed. All checkpoint gates now green. Stop at requested context checkpoint after B, R2 not complete; 319 fixtures remain.

## 2026-10-15 — R2b.1 database-date regression

Migration initialization clarified by owner (existing migrations on throwaway DBs only). Task A failing-first PG: 1 failed / 31 passed, failing pre-due +25h. Fix uses CURRENT_DATE returned with invoice insertion as explicit sweep `now`; rerun 1 suite / 32 tests PASS. Fake clock offsets +0/+23/+25h verified; socket timers real. Registry remains 272 verified / 323 pending / 6 exempt; next B. No R3.

## 2026-10-15 — R2b pre-flight checkpoint

Pre-flight branch/HEAD matched `closeout/batch-a-to-6` / `db86f49`; two excluded untracked reports preserved. R2b stopped before PG reproduction because "no migrations" conflicts with the mandated tracked runner's fresh-database migration initialization. Clarification recorded in STATE.md. No runtime changes, containers, migrations, new fixture verification or exit gates. Prior-session coverage remains 272 verified / 323 pending / 6 exempt of 601; not rerun. Four resume owner decisions accepted; implementations pending. Resume task A after clarification; no R3.

Checkpoint staging/commit failed: `.git/index.lock`: Permission denied. Changed approach to unstaged docs, without retry, as requested. `git diff --check` passed; no commit created.

Resume point for a new session. Authority: docs/ERP_CLOSEOUT_PLAN.md and docs/system_language_fix.md (corrections section). Parts: A = close Phase 3, B = Phase 4, C = Phase 5, D = Phase 6. Checkpoints CP1..CP8 stop and wait for "go".

Stack so far: #1-#35 (Phases 0-3 and earlier slices, see docs/CLOSEOUT_LOG.md). Baseline confirmed 2026-10-04: mock 970, real-PG 261 (31 suites), 85 migrations fresh and repeatable, lint:guards empty baseline, frontend i18n:check + 72 unit tests + build green.

## Current autonomous closeout (2026-10-13)

- Branch: `closeout/batch-a-to-6` (created; no closeout slice committed yet).
- Preserved the pre-existing untracked `docs/CODEX_AUDIT_REPORT.md`.
- A1 is in progress: expired matching active delegation rows are deactivated during renewal; PG regression assertions cover expired renewal and live-overlap refusal.
- A2 is in progress: webhook URL validation, DNS pinning, non-public address rejection, redirect refusal, and response cap are implemented with mocked regressions; A2 is not yet committed.
- A3 is in progress: webhook secrets are encrypted at rest using an HKDF-derived AES-256-GCM key; read helpers omit them, create and rotate return secrets once, and legacy plaintext rows are encrypted on first delivery. Rotation is audited in its transaction.
- A4 is in progress: `logActivity` now propagates write errors and supports transaction-bound queries; activity readers propagate DB errors. Procurement and finance-ledger writes moved inside their transaction, and a rollback-path injection test plus a route guard were added. The other route families have not yet been converted.
- Current local output: mock backend 42/42 suites and 928/928 tests; lint guards `ok`.
- Focused webhook output: 1 suite / 41 tests passed. This is mocked coverage only.
- Updated focused webhook output after A3: 1 suite / 42 tests passed. This is mocked coverage only.
- Focused A4 output: 4 suites / 57 tests passed; `npm run lint:guards` reports `lint-guards: ok`.
- After A5/A6 changes, the full backend mock gate passed at 45/45 suites and 944/944 tests; guards passed. A first run exposed a missing transaction mock in the agent approval parity fixture; that fixture now provides a transaction-bound mock and the rerun passed.
- Real-PG verification is blocked pending Docker Desktop availability. `docker info` reports the Docker Desktop Linux engine pipe is missing. Do not point tests at any other database.
- See root `STATE.md` for the exact resume command and outstanding gates.

## PRs in this run (stacked on #35)

- (A1) docs/PHASE3_GAP_AUDIT.md: audit table for plan 3.1-3.5, mapped to the plan numbering (no code).
- (A2.1) supplier-return reversal of the GRN cost (decision 2), GRN/invoice accrual pairing (decisions 5, 6), cancel-approval restriction (decision 4). Migration 0023. PR #36, CI green.
- (A2.2) replenishment raises a PR through the PR workflow with project scoping, budget check, location/cost code/work package. Migration 0024. PR #37, CI green.
- (A2.3) cost posting from material issue, expenses, payroll allocation; labour/equipment double count fixed; delivery receipts valued at the PO rate. Migration 0025. PR #38 (GitHub Actions did not start: see below).
- (A2.4) 30 catch-to-zero guards removed, one shared cost view, lint rules. Migration 0026. PR #39.
- (A2.5) event name fixes, routes for the eleven unrouted families, events in the change's transaction, no swallowed enqueue, lint rule. No migration. Also fixes the subcontractor certificate update that never worked. PR #40.
- (A2.6) daily-report measurements, one measurement-change hook (work-completion verify was missing it), weighted dashboard progress. No migration. PR #41.
- (A2.7) golden-chain test (two variants) reconciled at every step; found and fixed: PO status column too short (no PO could be issued on PostgreSQL), three-way match flagging partial invoices. Migration 0027. PR #42.

## Current checkpoint

CP3 reached (Part B complete, 2026-10-04): mock 921/42 (npm test), real-PG 502/50 (TEST_PG=1 npm run test:pg), frontend unit 91/15 + build + i18n:check + Playwright (32 passed / 46 skipped = gated suites), lint:guards green, 92 migrations fresh and repeatable. PRs #44-#54 are stacked on #43 and wait for "go" to start Part C (Phase 5). The remote CI gate still needs the GitHub Actions billing fix noted below; every PR carries its local verification numbers.

## Part B PRs (stacked on #43)

- (B1) harness precheck (fail fast / refuse prod-named DB) + docs/TESTING.md run recipes. PR #44.
- (B3) concurrency suite: 8 races on real PG; proof of failure shown by locally reverting the advisory lock (stock issue race) and the FOR UPDATE claim (double approval). PR #45.
- (B4) constraint tests; migration 0029 refuses a negative-quantity row in positive-only movement types (preflight shown live: stopped with counts, changed nothing, on a dirty DB). PR #46.
- (B2) five critical suites ported to real PG (36 tests); 45 superseded mock tests deleted, fixture chains healed. PR #47.
- (B5) /api/v1 contract tests; app fix - v1 catch-all answers the JSON 404 envelope instead of Express HTML. PR #48.
- (B6) full seeded permission-matrix sweep (deny-by-default grid, external isolation, v1 module/action derivation parity). PR #49.
- (B7) navigation visibility: API-403 half per role on real routes; rendering half activates in Part D (6.4); blanket-role fixture pinned for the 5.1 switch. PR #50.
- (B8) four Phase-11 reconciliation checks appended to reconcile-database (read-only, restored-copy only). PR #51.
- (B12) portal acceptance: forbidden financial fields absent from every portal payload, portal caging, assignment-expiry scoping. PR #52.
- (B9) 19 frontend component tests across Clients/Suppliers/Expenses/Payroll/MyActions; frontend unit 91/15. PR #53.
- (B10/B11/B13) gated real-backend Playwright journeys (6 green, desktop+mobile); load-profiling script + docs/LOAD_BASELINES.md; dashboard non-integer-id 500 to 400 (pinned by dashboard-id.pg); spec-26 exit-gate table filled honestly. PR #54.

CLOSEOUT CI NOTE (2026-10-04): GitHub Actions jobs for PR #38 and later did not start ("recent account payments have failed or your spending limit needs to be increased"). #36 and #37 were green. Everything verified locally with the same commands; the remote gate needs the billing fix and a re-run. CP1 was skipped because every audited gap is inside the A2 list.

## Prior checkpoint (CP2, Part A, superseded by CP3)

CP2 was reached after A2.1-A2.7 (#36-#42) and the decisions PR #43: PO modes raise PRs (gate stays removed); owner/admin over-budget override with reason (migration 0028, audited); daily-report quantities pending and shown separately on the PM dashboard; payroll allocation by attendance with an hours split and an explicit unallocated bucket; input VAT to 1400 for stocked-only and mixed invoices unless vat_recoverable (0028). Per-slice detail in docs/CLOSEOUT_LOG.md.

## Part C (Phase 5) - resumed 2026-10-05

- (5.1) organizations + RBAC. PR #55 (migrations 0031, 0032). Its branch also carried a broken half-written 5.2 migration; reverted there (commit 988165e, no history rewrite).
- (5.1b) legacy role switch DRY RUN only (read-only report, docs/LEGACY_ROLE_SWITCH.md). PR #57. NOT done by rule: no user moved, no wildcard removed; waits for your review of the report.
- (5.2) project setup: settings, calendars, WBS/work packages, register FKs, wizard fixes. Migration 0033. PR #56.
- (5.3) materials and inventory: lots/batch/expiry (FEFO), unit-conversion table, issue/return/adjustment documents, expiry alert, replenishment endpoints, one open-requirement formula. Migration 0034.
- (5.4) procurement: award recommendation entity + approval, RFQ list/get, PR/PO update and cancel, vendor performance and spend queries; fixes the requester-step bug (only owner/admin/system could submit a requisition). Migration 0035.
- (5.5) commercial and finance: parties/guarantees/insurances/rates, payment applications and certificate workflow, versioned budgets/forecasts (maker/checker), commitment adjust, variation fields, credit notes, payment batches, supplier invoice workflow. Migration 0036. CHECKPOINT CP5 reached; waits for "go" and for the owner's confirmation of the retention/advance/deduction accounts.

## 2026-10-13: A7 configurable agent approval limits (implementation in progress)

Added versioned migration `0037_role_action_approval_limits.sql` with provisional EGP defaults for money-moving tools and finance approver roles. The admin API is mounted at `/api/approval-limits` (owner/admin only), writes are transactional with activity audit, and the MCP decision path resolves ID-only action amounts from stored ERP records before checking the approver's role/action limit. Missing, disabled, unresolved, over-limit, or currency-mismatched limits fail closed. The role check uses the approver's actual role, so project delegation does not increase a monetary cap. Defaults remain provisional and require finance/owner review.

Focused output:

```text
backend> npm test -- --runInBand src/scripts/__tests__/approval-limits.test.js
Test Suites: 1 passed, 1 total
Tests:       4 passed, 4 total
```

The first full run exposed two stale expectations after the policy/API additions (owner-only approval and an exact route-file count); both were updated. Rerun output:

```text
backend> npm test -- --runInBand
Test Suites: 46 passed, 46 total
Tests:       949 passed, 949 total
Snapshots:   0 total
Time:        4.673 s
Ran all test suites.

backend> npm run lint:guards
lint-guards: ok
```

Migration application and PG approval/delegation integration remain unverified because Docker Desktop is unavailable. A7 is committed as `0514025`.

## 2026-10-13: A8 Playwright runner and frontend gates

Fixed package resolution from `frontend/`, added a wrapper that uses the frontend-local Playwright CLI and a project-local ignored browser cache, and documented Windows PowerShell commands. Installed 1346 locked packages in frontend/ and Chromium 153 into `frontend/.playwright-browsers`.

Verified: Playwright discovered 78 tests in 7 files; suite result was 32 passed / 46 skipped in 1.4m (real-backend seeds and screenshot baselines were not run). Frontend CI unit gate: 17 suites / 97 tests passed. `npm run i18n:check` printed `i18n:check ok`. `npm run build` printed `Compiled successfully.`

## 2026-10-13: A9 Phase 1.5/1.6 security scan (committed as 67ba313)

Completed a code-level scan against each checklist item in `docs/ERP_CLOSEOUT_PLAN.md` 1.5/1.6. Existing last-owner protection, event outbox, retry/dead-letter tables, wildcard matcher, and upload size cap were confirmed. Added webhook project scopes and connected wildcard matching to every durable outbox event (0039); closed report column/filter/export and project-scope gaps; applied role/project checks to media and removed external access to unapproved photos; added upload content validation and removed archive/legacy spreadsheet types; introduced persistent login lockout and cost-12 password upgrades (0038); validated CORS and TRUST_PROXY; disabled x-powered-by; added generic 500 redaction; and added persistent per-authenticated-subject v1 rate limits after token auth (0040). The MFA/provider and AV scanning boundaries are documented in DECISIONS.md.

Focused tests: 6 suites / 76 tests pass. Full backend mock: 48 suites / 968 tests pass. `npm run lint:guards` prints `lint-guards: ok`. Real-PG and external security review are unverified. A4 remains partial, so Batch A exit is not green.

## 2026-10-13: A4 transactional audit continuation (local, not committed)

Converted equipment create/update/delete, assignment and usage-log creation; client CRUD; item create/update/soft-delete/restore; legal-document CRUD; and supplier CRUD/restore/material-link changes to write their activity row on the same transaction client as the business mutation. Generated codes and duplicate checks for new clients, suppliers and items now run inside the transaction. Equipment usage creation now also records an audit row.

Verification: `node --check` passed for all five changed route files; `git diff --check` passed; full backend mock suite passed (48 suites / 968 tests). A route-tree search then found 129 direct activity-audit call references (down from 168 at the initial A4 inventory); A4 remains incomplete and real PostgreSQL rollback behavior remains unverified because Docker Desktop is unavailable. This master-data slice is committed as `160e1a3`.

## 2026-10-13: A4 QHSE transactional audit continuation (local, not committed)

Moved all existing QHSE `logActivity` call sites into `auditedTransaction`, including quality tests, NCR creation and status/verification, safety inspections and incidents, multi-row ITP creation, WIR engine transitions, checklist templates, CAPA creation, mock-ups, calibration records, and punch-item engine transitions. ITP numbering and point inserts now share the transaction; WIR/punch workflow and outbox mutations use the transaction query passed through the domain engine.

Verification: `node --check` and `git diff --check` passed; full backend mock suite passed (48 suites / 968 tests); `npm run lint:guards` printed `lint-guards: ok`. A route-tree search then found 112 direct activity-audit call references. A4 remains incomplete; PostgreSQL rollback verification remains unavailable because Docker Desktop is unavailable. The QHSE slice is committed as `5a635b4`.

## 2026-10-13: A4 HSE transactional audit continuation (local, not committed)

Moved all existing HSE `logActivity` call sites into `auditedTransaction`: incident and inspection creation, permit create/submit/decision, JSA and risk-assessment creation/status, toolbox-talk creation, and near-miss creation. The permit status engine transition also now runs inside a transaction. Number allocation for near misses now runs on the transaction query. Toolbox-talk PDF rendering remains after the database commit.

Verification: `node --check` and `git diff --check` passed; full backend mock suite passed (48 suites / 968 tests); `npm run lint:guards` printed `lint-guards: ok`. A route-tree search then found 102 direct activity-audit call references. A4 remains incomplete; PostgreSQL rollback verification remains unavailable because Docker Desktop is unavailable. The HSE slice is committed as `4ff6d36`.

## 2026-10-13: A4 document-control transactional audit continuation (local, not committed)

Moved all document-control activity audit writes into the same transaction as document creation/versioning, submit/approve/reject/delete, RFI and submittal creation, document register/supersede, transmittal creation/transitions, and correspondence creation/status/amendment. Initial document version rows and transmittal item rows now share their parent transaction. RFI and submittal durable outbox events are inserted through the same transaction query.

Verification: `node --check` and `git diff --check` passed; full backend mock suite passed (48 suites / 968 tests); `npm run lint:guards` printed `lint-guards: ok`. A route-tree search then found 89 direct activity-audit call references. A4 remains incomplete; PostgreSQL rollback verification remains unavailable because Docker Desktop is unavailable. The document-control slice is committed as `401b17a`.

## 2026-10-13: A4 site transactional audit continuation (local, not committed)

Moved site-report, engineer-instruction, site-visit, assembled-report, photo, sticky-note, and sticky-note-to-action activity writes into their business transactions. The report transaction now includes its audit alongside measurements and the durable report event; instruction number allocation and insertion share a transaction. Site engine operations receive the transaction query for multi-row changes.

Verification: `node --check` and `git diff --check` passed; full backend mock suite passed (48 suites / 968 tests); `npm run lint:guards` printed `lint-guards: ok`. A route-tree search then found 84 direct activity-audit call references. A4 remains incomplete; PostgreSQL rollback verification remains unavailable because Docker Desktop is unavailable. The site slice is committed as `7c8dfc5`.

## 2026-10-13: A4 warehouse transactional audit continuation (local, not committed)

Moved stock movement creation/reversal, MIR quarantine release/reject, transfer creation/completion, and reservation creation/release activity writes into the business transactions. Stock balances and paired transfer movements are calculated on the same transaction client as the audit row.

Verification: `node --check` and `git diff --check` passed; full backend mock suite passed (48 suites / 968 tests); `npm run lint:guards` printed `lint-guards: ok`. A route-tree search then found 81 direct activity-audit call references. A4 remains incomplete; PostgreSQL rollback verification remains unavailable because Docker Desktop is unavailable. The warehouse slice is committed as `16705ca`.

## 2026-10-13: A4 HR transactional audit continuation (local, not committed)

Moved employee and daily laborer creation/update, leave approval/rejection, and labor-payment activity writes into the same transaction as the change. Employee/laborer number generation now runs on the transaction query. Labor-payment audit joins its existing event-outbox transaction.

Verification: `node --check` and `git diff --check` passed; full backend mock suite passed (48 suites / 968 tests). A route-tree search then found 76 direct activity-audit call references. A4 remains incomplete; PostgreSQL rollback verification remains unavailable because Docker Desktop is unavailable. The HR slice is committed as `0d9854b`.

## 2026-10-13: A4 materials transactional audit continuation (local, not committed)

Moved recipe and recipe-line create/update writes, replenishment-policy upsert/removal, activity rows, and recipe-change outbox events into shared transactions. Recipe headers, factor lines, audit rows, and durable recipe events now commit or roll back together. The manual replenishment sweep retains its post-run audit entry because the sweep is an independently leader-locked operation rather than one database mutation.

Verification: `node --check` and `git diff --check` passed; full backend mock suite passed (48 suites / 968 tests). A route-tree search then found 71 direct activity-audit call references. A4 remains incomplete; PostgreSQL rollback verification remains unavailable because Docker Desktop is unavailable. The materials slice is committed as `3231bb5`.

## 2026-10-13: A4 handover transactional audit continuation (local, not committed)

Moved handover process start/transition and warranty-claim create/transition audit writes into their engine transactions. Starting handover now creates default package items in the same transaction as the process and audit. Asset-register creation also commits with its audit.

Verification: `node --check` and `git diff --check` passed; full backend mock suite passed (48 suites / 968 tests); `npm run lint:guards` printed `lint-guards: ok`. The raw route-tree grep then found 66 audit call expressions, including transactional calls; this is not a count of outstanding unconverted sites. A4 remains incomplete; PostgreSQL rollback verification remains unavailable because Docker Desktop is unavailable. The handover slice is committed as `6f63618`.

## 2026-10-13: A4 finance transactional audit continuation (local, not committed)

Moved expense, invoice, and payment activity writes into their database transactions. Expense creation includes ledger posting, project-cost accrual, and activity in one transaction; invoice create/update/void audit joins the ledger transaction; payment create/void audit joins postings, allocation updates, status recalculation, audit events, and outbox events.

Verification: `node --check` and `git diff --check` passed for all three routes; full backend mock suite passed (48 suites / 968 tests); `npm run lint:guards` printed `lint-guards: ok`. The raw route-tree grep reports 66 audit call expressions, including transactional ones. A4 remains incomplete; PostgreSQL rollback verification remains unavailable because Docker Desktop is unavailable. The finance slice is committed as `45cb4e1`.

## 2026-10-13: A4 consultant and work-order transactional audit continuation (local, not committed)

Moved consultant observation, RFI-response, and submittal-response activity rows into their locked engine transactions. Work-order creation/cancellation and completion verification now write activity on the same client as the corresponding mutation, progress recomputation, and verification event.

Verification: `node --check` and `git diff --check` passed for both routes; full backend mock suite passed (48 suites / 968 tests); `npm run lint:guards` printed `lint-guards: ok`. A4 remains incomplete; PostgreSQL rollback verification remains unavailable because Docker Desktop is unavailable. This consultant/work-order slice is not committed yet.

## 2026-10-13: A4 maintenance and payroll transactional audit continuation (local, pending commit)

Maintenance reminder create/update activity rows now share the corresponding SQL transaction. Payroll creation includes details and activity in one transaction; finance posting activity joins the existing transaction with status, journal, and cost allocation. Backend verification: `node --check` for both routes and `git diff --check` exit 0; `npm test -- --runInBand` passed 48 suites / 968 tests; `npm run lint:guards` printed `lint-guards: ok`. PostgreSQL rollback verification remains unverified because Docker Desktop is unavailable. Current expected commit: per-slice commit to follow.

## 2026-10-13: A4 team assignment transactional audit continuation (local, pending commit)

Both `/api/team` and `/api/organizations/team` create/revoke paths now include the team-service mutation, policy audit event, and activity row in one transaction. `node --check` for both routers and `git diff --check` exit 0; `npm test -- --runInBand` passed 48 suites / 968 tests; `npm run lint:guards` printed `lint-guards: ok`. PostgreSQL rollback verification remains unverified because Docker Desktop is unavailable. Current expected commit: per-slice commit to follow.

## 2026-10-13: A4 portal transactional audit continuation (local, pending commit)

Subcontractor instruction acknowledgements and payment application submissions now include their activity rows in the same transaction as the portal-engine mutation. `node --check` and `git diff --check` exit 0; `npm test -- --runInBand` passed 48 suites / 968 tests; `npm run lint:guards` printed `lint-guards: ok`. PostgreSQL rollback verification remains unverified because Docker Desktop is unavailable. Current expected commit: per-slice commit to follow.

## 2026-10-13: A4 reports and client preview transactional audit continuation (local, pending commit)

Saved-view and scheduled-report creation now include activity rows in the same transactions as their inserts. Client portal preview policy/activity audit rows now share a transaction. Syntax checks and `git diff --check` exit 0; backend mock suite passes 48 suites / 968 tests; `npm run lint:guards` prints `lint-guards: ok`. PostgreSQL rollback verification remains unverified because Docker Desktop is unavailable. Current expected commit: per-slice commit to follow.

## 2026-10-13: A4 authentication transactional audit continuation (local, pending commit)

User creation, password change, and logout-all now write activity rows inside the transactions that create the user or update credentials/session version. Syntax and whitespace checks exit 0; backend mock suite passes 48 suites / 968 tests; guards pass (`lint-guards: ok`). PostgreSQL rollback verification remains unverified because Docker Desktop is unavailable. Current expected commit: per-slice commit to follow.

## 2026-10-13: A4 commercial and finance audit transaction continuation (local, pending commit)

Added `atomicAudited` and moved audit rows into mutation transactions for commercial contracts/variations/parties/guarantees/insurance/rates, payment applications/certificates, budget and forecast versions, and commitment adjustments. `node --check` and `git diff --check` exit 0; backend mock suite passes 48 suites / 968 tests; `npm run lint:guards` prints `lint-guards: ok`. PostgreSQL rollback verification remains unverified because Docker Desktop is unavailable. Current expected commit: per-slice commit to follow.

## 2026-10-13: A4 unit sales audit continuation (local, pending commit)

Unit-sale invoice activity now shares the invoice creation/posting transaction. Bulk unit creation activity now shares the generated-unit insert transaction. Syntax/whitespace checks exit 0; backend mock suite passes 48 suites / 968 tests; guards print `lint-guards: ok`. PostgreSQL rollback verification remains unverified because Docker Desktop is unavailable. Current expected commit: per-slice commit to follow.

## 2026-10-13: A4 sales and schedule transactional audit continuation (local, pending commit)

Building create/link/floor inserts, unit status changes, schedule activity create/progress, and baseline replacement now include their audit row in the corresponding transaction. Schedule progress sync errors now propagate and roll back. Syntax/whitespace checks exit 0; backend mock suite passes 48 suites / 968 tests; lint guards pass. PostgreSQL rollback remains unverified because Docker Desktop is unavailable. Current expected commit: per-slice commit to follow.

## 2026-10-13: A4 quantity measurement audit continuation (local, pending commit)

Quantity measurement creation now inserts its activity audit row in the same transaction as the measurement and derived progress updates. Syntax/whitespace checks exit 0; backend mock suite passes 48 suites / 968 tests; guards pass. PostgreSQL rollback remains unverified because Docker Desktop is unavailable. Current expected commit: per-slice commit to follow.

## 2026-10-13: A4 organization audit transaction continuation (local, pending commit)

Organization/company/departments/job-position/qualification/bank-account/performance-score mutations now insert policy audit within their write transaction; organization creation also writes activity in that transaction. Backend mock gate: 48 suites / 968 tests; `lint:guards: ok`. Frontend gates: 17 suites / 97 tests, `i18n:check ok`, production build compiled. Playwright: 32 passed / 46 skipped. Docker info returns pipe access denied; real PostgreSQL remains unverified. Current expected commit: per-slice commit to follow.

## 2026-10-13: A4 schedule CSV import transaction continuation (local, pending commit)

Schedule CSV replacement/import now processes schedule activities, relationships, and its activity audit row through one transaction query. Syntax/whitespace checks exit 0; full backend mock suite passes 48 suites / 968 tests; lint guards print `lint-guards: ok`. Real PostgreSQL rollback remains unverified because Docker Desktop is inaccessible. Current expected commit: per-slice commit to follow.

## 2026-10-13: A4 agent approval transactional audit continuation (local, pending commit)

Agent approval decisions now insert activity audit in the same transaction as the decision claim. Syntax/whitespace checks exit 0; full backend mock suite passes 48 suites / 968 tests; guards print `lint-guards: ok`. Real PostgreSQL rollback remains unverified because Docker Desktop is inaccessible. Current expected commit: per-slice commit to follow.

## 2026-10-13: A4 authentication login audit continuation (local, pending commit)

Successful login now clears the lockout counter, upgrades a legacy password hash if needed, and writes login activity inside one transaction. Backend mock suite passes 48 suites / 969 tests; `lint-guards: ok`. Real PostgreSQL rollback remains unverified because Docker Desktop is inaccessible. Current expected commit: per-slice commit to follow.

## 2026-10-13: A4 route-wide transactional audit guard (local, pending commit)

`lint:guards` now scans route `logActivity` calls for transaction query binding, with a narrow exception for the leader-locked replenishment completion audit. Added unit assertions and a clean route-wide scan. Backend suite passes 48 suites / 969 tests; `lint-guards: ok`; syntax and whitespace checks exit 0. Real PostgreSQL rollback remains unverified because Docker Desktop is inaccessible. Current expected commit: per-slice commit to follow.

## 2026-10-13: Batch A security gate closed; Batch B next

Batch A completed its full local gate. The real-PG run against a named disposable local Docker Postgres 16 database passed 56 suites / 566 tests. Backend mock passed 48/48 suites / 969/969 tests; lint guards passed; frontend passed 17/17 suites / 97/97 tests, i18n check, production build, and Playwright (32 passed / 46 skipped). The final PG-discovered fixes were committed separately: `dd268d4` (A1 date normalization), `2d757b7` (A5 typed finance errors), and `80c9005` (A7 actor FK restrictions). See `docs/CLOSEOUT_LOG.md` for exact command summaries and the skipped Playwright coverage. Next: Batch B fresh local Docker compose/staging work; no staging smoke or backup/restore has run yet.
## 2026-10-13: Batch B1 Compose foundation

Built and started an isolated local Compose pilot on `127.0.0.1:8090` using project `erp-closeout-pilot-20261013`. Database, API, and frontend all became healthy; API reports database healthy, runs as `node`, and DB/uploads are separate named volumes. The migration service completed on the empty volume. Root `.env.docker` was generated by the new script and is git-ignored. Next: B2 staging role/user seed with database/app-environment guards, then B3 demo data, B4 end-to-end smoke, B5 backup/restore, B6 instructions.
## 2026-10-13: Batch B2 staging seed

The guarded staging seed passed against the local pilot. It created 35 users across 33 canonical roles, a project, requester/checker identities, unassigned and expired-assignment cases, and supplier/client organization seats. A second run bumped the procurement officer token version from 0 to 1, retained 34 project assignments, one expired assignment, zero assignment rows for the unassigned user, and two organization seats. Production-mode refusal was verified. Generated credentials remain in git-ignored `.staging-users.json`. Next: B3 procurement demo data, then B4 flow smoke.
## 2026-10-13: Batch B3 demo procure-to-pay data

The idempotent demo-data seed passed twice. Verified 3 materials, cost codes, supplier rates, 1 warehouse, 3 stock rows, and 3 BOQ lines (total EGP 1,376,500). Backend mock passed 49 suites / 972 tests; lint guards passed. Next: implement and run B4Ã¢â‚¬â„¢s local API smoke across requester/checker, PRÃ¢â€ â€™RFQÃ¢â€ â€™quotesÃ¢â€ â€™awardÃ¢â€ â€™approvalÃ¢â€ â€™POÃ¢â€ â€™partial receiptÃ¢â€ â€™MIR/GRNÃ¢â€ â€™supplier invoice/payment, file access checks, locale headers, journal balance, and reconcile checks.
B3 follow-up: added a second fictional supplier and alternative prices; verified two pilot suppliers and six supplier/material rates. This enables the B4 bid comparison path. The earlier single-supplier B3 log is historical; current seed state has two suppliers/six rates.
## 2026-10-13: Batch B4 local procure-to-pay smoke

The local-only staging smoke passed at `http://127.0.0.1:8090`. It logged into the 33 canonical roles plus staging edge/workflow accounts; checked unassigned, expired-assignment, and cross-project denial; checked EN/AR headers; ran PR Ã¢â€ â€™ RFQ Ã¢â€ â€™ two quotations Ã¢â€ â€™ comparison Ã¢â€ â€™ award recommendation Ã¢â€ â€™ checker/authority approval Ã¢â€ â€™ PO Ã¢â€ â€™ partial delivery Ã¢â€ â€™ MIR/GRN Ã¢â€ â€™ matched supplier invoice Ã¢â€ â€™ allocated payment; uploaded and scoped a PDF; checked balanced journals, project cost, unchanged out-of-scope data, reconciliation, and logout revocation. No credentials or tokens were printed.

The journey found and fixed two defects: MIR creation now carries the PO project ID so scoped inventory approval resolves correctly, and logout-all uses an authenticated self-session guard because it only changes `req.user.id` and is not a business permission.

```text
npm --prefix backend run smoke:staging
[PASS] health: API ready and database healthy
[PASS] login: 33 canonical roles and 5 staging edge/workflow accounts
[PASS] RBAC: no-assignment and expired-seat users receive 403; cross-project actor is scoped to its own project
[PASS] EN/AR: Accept-Language en/ar requests both include bilingual project names
[PASS] P2P: PR Ã¢â€ â€™ RFQ Ã¢â€ â€™ 2 quotations Ã¢â€ â€™ comparison Ã¢â€ â€™ award recommendation Ã¢â€ â€™ separate checker/authority approval
[PASS] P2P: approved PO Ã¢â€ â€™ partial delivery Ã¢â€ â€™ MIR/GRN Ã¢â€ â€™ matched supplier invoice Ã¢â€ â€™ payment allocation
[PASS] media: uploaded PDF is readable by its uploader and denied outside project scope
[PASS] reconcile: 0 unbalanced chain entries; out-of-scope project unchanged; project cost view updated
[PASS] npm run reconcile
[PASS] logout: checker token revoked and rejected
STAGING_SMOKE_OK base=http://127.0.0.1:8090 project=PILOT-PTP-001 pr=13 rfq=13 po=12 grn=4 invoice=4 payment=4
```

The backend image build completed its mock gate (49 suites / 958 tests; 56 PG suites skipped in the image build). Focused route/isolation tests passed 2 suites / 424 tests. A local `pg_dump` restore was verified with 305 tables in an isolated temporary DB, then the temporary DB and dump were removed. B5's repeatable script, migrate dry-run, data-cleaning report, and before/after counts remain in progress.

B4 final verification: the backend mock gate passed 49 suites / 958 tests (56 PostgreSQL suites skipped), `npm run lint:guards` printed `lint-guards: ok`, and the fresh isolated Postgres 16 test database passed `npm run test:pg` with 56 suites / 566 tests. It was built by applying all 103 migrations to an empty container and was removed after testing. The MIR project-scope assertion passed in the golden-chain PG suite.

## 2026-10-13: Batch B5 backup/restore rehearsal

The guarded rehearsal backed up the local staging database and uploads, restored the DB into a differently named temporary database, compared all table counts and 226 sequence maxima, ran 103-entry migration dry-run, reconciliation, and the data-cleaning report, then removed the temporary restore database and in-container dump. Database row counts matched exactly (3,323 across 237 tables); all reconciliation counts were zero; data-cleaning report was empty. The retained local backup bundle and full JSON count/sequence snapshot are in the printed OS temp directory. Focused tests: 1 suite / 2 tests passed; syntax check and backend guards passed. B6 Windows PowerShell instructions and the full end-of-B gate remain.

B6 documents the verified local workflow in `docs/STAGING.md`, including localhost endpoints, staging seed behavior, smoke/rehearsal commands, health checks, generated credential locations, and safe stop/restart. `git diff --check` passed. Next: full end-of-Batch-B gates across backend, real PostgreSQL, frontend CI/i18n/build, Docker health, and Playwright.

## Batch B exit (2026-10-13)

B1Ã¢â‚¬â€œB6 are committed and all required Batch B gates passed. Backend mock: 50 suites / 960 tests; real PG: 56 suites / 566 tests on an empty, freshly migrated disposable PostgreSQL 16 container; frontend: 17 suites / 97 tests; i18n and production build passed; Playwright: 32 passed / 46 skipped; local Compose health is ready/healthy. Full B4 smoke and B5 backup/restore outputs are recorded above. Next: Batch C UI kit and procure-to-pay screens.

## 2026-10-13: Batch C1 shared form and UX kit

Added reusable form validation and server field-error mapping, accessible validated fields, a toast provider/hook, a permission-aware action wrapper, and localized upload controls with configurable per-file size and file-count limits. Existing reason/confirm dialogs and loading/empty/error states remain part of the kit. Added English and Arabic common labels and RTL-safe toast styling. Client upload limits improve feedback; backend validation remains authoritative.

```text
npm run test:ci
Test Suites: 20 passed, 20 total
Tests:       103 passed, 103 total

npm run i18n:check
i18n:check ok
```

## 2026-10-13: Batch C2 procurement workspace (implementation in progress)

Added a project procurement workspace covering requisitions, RFQs and quotations, bid comparison and award, purchase orders, deliveries/MIR/GRN, supplier invoices, AP payments, project spend, and vendor performance. Added a project-scoped supplier invoice register endpoint; the query is constrained by the selected PO project and the caller's assigned project scope. RFQ bid comparison now uses the effective policy action for supplier-value access. English and Arabic labels/errors and responsive styles are included.

Focused verification:

```text
frontend: npm test -- --watchAll=false --runInBand src/components/project/ProcurementWorkspace.test.js
1 suite passed; 1 test passed

frontend: npm run i18n:check
i18n:check ok

frontend: npm run build
Compiled successfully.

backend: node --check src/routes/procurement.js
backend: node --check src/services/policy.js
backend: node --check src/scripts/smoke-staging.js
all syntax checks exited 0

backend: npm test -- --runInBand src/scripts/__tests__/module-override-coverage.test.js
1 suite passed; 4 tests passed (includes the comparison supplier-value policy action)

git diff --check
clean
```

An earlier local staging API journey passed the PR-to-payment path and project invoice register checks, then stopped at the existing reconcile child-process launch (`spawnSync node.exe EPERM`). It does not count as a clean full smoke result. This phase also exposed that the backend Docker runtime image build automatically runs its full mock suite: 50 suites / 960 tests passed, 56 PostgreSQL suites skipped. That suite run was incidental to the image build; future phase work will use ticket-focused checks and reserve broad gates for batch exits, following the user's requested cadence.

Batch C2 commit: `3893bc6` (`Batch C2: add project procurement workspace`).

## 2026-10-13: Batch C3 effective-permission navigation (implementation in progress)

Login now returns the user's effective `(module, action)` grants along with its existing module list. The sidebar uses those grants to hide inaccessible destinations, requires `see_supplier_value` for the RFQ comparison link, and treats an explicit empty grant set as no module access. Legacy module-only sessions can still show ordinary view destinations, while action-specific destinations fail closed. The inventory, agent activity, and external portal links now use their policy module keys.

Focused verification:

```text
frontend: npm test -- --watchAll=false --runInBand src/components/layout/Shell.i18n.test.js
1 suite passed; 16 tests passed

backend: node --check src/routes/auth.js
exit 0

git diff --check
clean
```

Batch C3 commit: `df7047c` (`Batch C3: filter navigation by policy grants`).

## 2026-10-13: Batch C4 procurement browser journey (implementation in progress)

Added a focused Playwright journey that opens project operations, creates a project-scoped purchase request with a line, submits it, and verifies its submitted status and that the draft submit action disappears. The API is mocked in this browser test; backend scoping is covered by the C2 local API assertions.

```text
npm run test:e2e -- --project=desktop-chromium e2e/procurement-workspace.spec.js
1 passed (4.2s)
```

The first invocation was blocked before test startup by `spawn EPERM`; the local process-permission retry ran only this one test and passed. Initial locator assertions were tightened based on the rendered table/action state.

### C3 follow-up: project tabs and project seats

Removed `projectNav`'s hard-coded role map and FULL fallback. The login grant projection now retains each grant's `project_id`; project group/sub-tab visibility and financial figures use those effective grants. Focused checks passed: project nav/shell/sidebar, 3 suites / 26 tests; `project-page.spec.js`, 6/6 across desktop and mobile (English owner, scoped site engineer, Arabic RTL).

## 2026-10-13: Batch C4 live procure-to-pay journeys

The real local API and disposable pilot database now pass the complete browser journey with a requester and separate workflow actors: purchase request and approvals, RFQ with two quotations, award recommendation/approval, PO workflow, delivery, MIR checker acceptance, GRN, supplier invoice approval, and payment allocation. The workspace now offers material selection for PR/RFQ lines, joins delivery/GRN read models through project purchase orders, and starts PO approval through the existing workflow route with an audited state change. A real unassigned pilot session receives HTTP 403 from the project procurement endpoint.

Focused verification:

```text
Playwright real backend: EN desktop 1/1, EN mobile 1/1, AR desktop 1/1, AR mobile 1/1
Playwright denied access: 1/1 (unassigned account, procurement project endpoint returns 403)
frontend ProcurementWorkspace.test.js: 1 suite / 1 test
npm run i18n:check: passed
npm run build: compiled successfully
node --check backend/src/routes/procurement.js: passed
Read-only database reconciliation: 11 checks, 0 violations
git diff --check: passed
```

The first live-browser attempts exposed local API CORS setup, form buttons without explicit submit types, and workflow actors that needed to match each configured resolver. Those issues were corrected before the four final runs. The journey uses separate accountant, purchasing manager, finance manager, inventory checker, and requester/owner roles as the workflow requires. No full suite was run for this slice, following the user's test cadence.

Batch C is complete. Next: D UAT pilot instructions, E provisional finance mapping/UI/docs with finance owner confirmation still pending, then the Phase 5.6Ã¢â‚¬â€œ6 plan and implementation.

## 2026-10-13: Batch D UAT preparation

Added `docs/UAT_PILOT.md` with the pilot scope and finance-posting exclusion, seeded account keys (no passwords), role scripts and expected results, access/localization/negative-access checklist, known deferred work, defect template, and signoff table. The pilot project and startup/smoke instructions link to `docs/STAGING.md`. The receiving script names `workflow_owner` because the seeded `storekeeper` lacks procurement-workspace view access. Human UAT has not been run; the checklist is ready for the business testers. `git diff --check` passed. No automated tests were needed for this documentation-only slice.

## 2026-10-13: Batch E1 provisional GL mapping foundation

Migration `0042_provisional_gl_account_mappings.sql` adds confirmation metadata to existing `gl_account_map` rows, adds provisional account keys for retention/advance/deductions/subcontractor cost, and adds a one-certificate-to-one-client-invoice link. It does not rewrite journal history or backfill postings. The owner/admin Settings page can inspect and edit mapped active accounts; owner confirmation is a separate owner-only audited operation, and every edit resets the row to provisional. EN/AR labels are present. Existing chart codes supply initial local mappings, all expressly unconfirmed in code, the UI, and `docs/DECISIONS.md`.

Focused evidence: migration runner applied exactly one migration and skipped 103 already-applied migrations on the loopback staging DB; backend mapping service tests passed 1 suite / 4 tests; Settings/shell i18n tests passed 1 suite / 17 tests; `npm run i18n:check` passed. No full suite was run. Remaining work at that point was certificate posting and invoice lines.

## 2026-10-13: Batch E1/E2 certificate postings and invoice lines

Client certificates now create a linked draft invoice after final workflow approval. The invoice stores bilingual, typed certificate lines and exposes them in its detail response. Posting on invoice issue separates receivable, revenue, output tax, retention, advance recovery, and deductions; a void reverses the entry and ledger memo movements. Certified subcontractor certificates post balanced cost, input tax, payable, retention, advance recovery, and deduction lines. Certificate void requires a reason, blocks paid certificates, reverses subcontractor postings, and requires a linked client invoice to be voided first. Posting paths are idempotent.

Focused verification: migration runner applied `0043_subcontractor_certificate_postings.sql` (1 applied, 104 already applied) on the loopback staging DB; `certificate-gl-posting.test.js` passed 1 suite / 5 tests, covering client/subcontractor entries, invalid balance rejection, bilingual invoice line persistence, and invoice-line total validation; `node --check` passed for the changed backend services/routes. No broader suite or full live certificate workflow was run. Account purposes remain provisional until finance-owner confirmation.

## 2026-10-13: Batch E3/E4 lot returns and forecast approval

Supplier-return lines now retain their source GRN line and stock lot. A lot-tracked return must name the source GRN line; the outbound movement uses that exact lot and retains the existing GRN cost reversal posting. Return-limit and missing-lot errors use typed codes, and creating a return now writes activity audit inside the transaction. Migration `0044_lot_specific_supplier_returns.sql` adds nullable source-line/lot references so existing rows are preserved.

Forecast approval now enforces the existing finance maker/checker rule. When a project has an approved forecast, its approved line total supplies the forecast target for ETC; EAC remains actual plus accrued plus ETC and cannot fall below current cost to date. The prior budget/commitment ETC formula remains active when no forecast is approved.

Focused real-Postgres evidence on the disposable `construction_erp_closeout_test_20261013` database: supplier-return tests passed 3/3 (accepted-quantity bounds, concurrency, and the exact source-lot return); commercial/finance tests selected for forecast, credit-note regression, role matrix, and certificate tie-out passed 4/4; the earlier procurement-locking test file passed after the typed-error correction. Migration runner applied 0044 (1 applied, 105 already applied). No full test suites were run.

## 2026-10-13: Batch E5 finance workbench and retention release

Added a project Finance workbench for applications/certificates, budget and forecast versions, client and supplier credit notes, payment batches, and retention releases. Retention releases are project-scoped, idempotent, capped by journal-backed retention holds, posted to the ledger, and voidable with a reason and reversing journal entry. The legacy retention endpoint no longer accepts direct releases.

Migration `0045_retention_release_postings.sql` applied to the local staging and disposable test databases. Focused real-Postgres tests passed 2/2 for certificate/ledger tie-out and client/subcontractor release posting, balance caps, idempotency and void reversal. The Finance workbench test passed 1/1; `i18n:check`, production build, backend syntax checks and `git diff --check` passed. No full suite was run, following the user's test cadence. Finance account mappings remain provisional pending owner confirmation, and human UAT remains outstanding.

## 2026-10-13: Phase 5.6Ã¢â‚¬â€œ6 code audit and execution plan

Audited `docs/ERP_CLOSEOUT_PLAN.md` lines 275Ã¢â‚¬â€œ343 against current routes, migrations, services, frontend routes and screens. The detailed status and ticket acceptance criteria are in `docs/PLAN_5_6_TO_6.md`. The audit corrected stale items: incident-table migration/compatibility view, schedule entities, handover records, project setup APIs, project navigation, procurement and finance workspaces already exist. Remaining work is scoped to missing workflow behavior, formal portal registers/forms, record links/register gaps, remaining prompt flows, and provider/token/session decisions. The dedicated plan is committed before Phase 5.6 implementation begins. Per the user's cadence, each ticket will use focused checks; broader verification is reserved for phase integration gates.

## 2026-10-13: Phase 5.6.1 observation record completeness

Added migration `0046_observation_record_completeness.sql` for observation due dates and drawing links. Observation creation now verifies drawing type/project/consultant visibility, validates same-project locations and actor-owned uploaded evidence, and records before/after photos in the shared photo model. Consultant media reads require the matching assigned organization and project. The portal's raise-observation prompt is now a bilingual scoped form with due date, drawing selection/reference, severity and separate before/after uploads. Date-only fields are normalized to prevent timezone shifts in JSON.

Focused verification: isolated PostgreSQL migration applied; real-Postgres observation test passed 1/1; consultant and media-access tests passed 2 suites / 18 tests; portal observation-form test passed 1/1; i18n check and production build passed; backend syntax checks and `git diff --check` passed. No full suite was run.

## 2026-10-13: Phase 5.6.2 formal WIR inbox and SLA read

The consultant inbox and dashboard now take WIR reviews from the formal `wirs` register at `consultant_review`, replacing the legacy `sub_work_verifications` dashboard read. Inbox results include the drawing reference and inspection date. A due timestamp is based on the configured active consultant workflow step (`opened_at + sla_hours`); without both values it stays null.

The consultant portal also now supports `POST /api/consultant/wirs/:id/result`. It checks the formal WIR's project assignment while holding the row lock, calls the QA/QC engine, and writes both the activity audit and workflow action history in the same transaction. The consultant portal gets a typed not-found response for WIRs outside its project assignment.

The consultant inbox now includes variations at their formal consultant recommendation step and certificates at the consultant review step, and the portal exposes localized approve/reject actions. Consultant writes recheck project assignment and link to formal workflow action history. A certificate remains in finance review after the consultant recommendation; finance approval alone finalizes certification and downstream posting. Migration 0047 backfills the consultant review permissions that were already declared in the role policy for fresh installs.

Focused checks: `consultant-observation.pg.test.js` passed 6/6, including real scoped WIR and engineer-instruction recommendation routes; the named finance certificate lifecycle test passed 1/1 and kept consultant recommendation separate from finance finalization. Consultant/QHSE/scope mock tests passed 35/35; policy module/action/scope tests passed 9/9; portal UI passed 2/2; `i18n:check` passed. Migration runner applied 0048 (1 applied, 109 already applied). An initial migration-era role grant mismatch and fixture issues were corrected before the passing runs. A forced Jest shutdown showed a Windows libuv assertion after PASS, so the route test was rerun without force and exited 0. No full suite was run. SLA administration remains open in 5.6.2.

## 2026-10-13: Phase 5.6.2 engineer-instruction recommendations

Added migration `0048_engineer_instruction_recommendations.sql` with a single linked recommendation record per instruction. Consultants see unreviewed issued/acknowledged instructions in My Reviews and can submit an approve/reject recommendation with a comment. The endpoint checks the consultant role and assigned project under a row lock, refuses a second recommendation or instructions outside the eligible lifecycle states, and records activity audit in the same transaction. The instruction's issued/acknowledged/implemented/closed lifecycle remains owned by the site instruction register. Policy maps the endpoint action and resolves its target instruction project. The portal exposes localized labels already used by its recommendation controls.

Focused verification on the disposable local PostgreSQL database: migration 0048 applied (1 applied, 109 already applied); `consultant-observation.pg.test.js` passed 1 suite / 6 tests; module override and record-scope tests passed 2 suites / 9 tests; `PortalDashboard.test.js` passed 1 suite / 2 tests; `npm run i18n:check` returned `i18n:check ok`; changed backend JavaScript passed `node --check`; `git diff --check` passed. The first HTTP fixture returned 403 because it omitted the consultant's project permission row; the fixture was corrected and all 6 PG tests then passed. No full suite was run.

## 2026-10-13: Phase 5.6.3 RFI/submittal response compatibility

Migration 0049 backfills existing legacy RFI and submittal answers into the revision tables without changing source fields. The internal legacy write routes and their v1 paths return typed HTTP 410 responses with replacement routes. Consultant history reads return the register record, latest history entry, and ordered history; API v1 now maps these reads and the staged RFI writer. The staged endpoint accepts acknowledgement as supported by the underlying service.

Focused checks: `consultant-observation.pg.test.js` passed 7/7 (including a repeated backfill, staged acknowledgement, history order, v1 parity, cross-project denial and legacy write refusals); v1 router remount check passed 1/1; policy module/action and record-scope tests passed 9/9. Migration 0049 applied to the disposable PostgreSQL database (1 applied, 110 already applied). No full suite was run.

### 5.6.4 Client project actions and assignment expiry

Client variation approve/reject actions now use the formal variation workflow, and client-visible project documents can be acknowledged through a new audit register. Actions recheck the actor's active client organization assignment while holding the target record lock. The acknowledgement records actor, organization, comment, and time, updates document status, and refuses repeats; workflow responses append workflow action history. API activity audit is part of the same transaction. Role permission backfill, record-scope rules, v1 mappings, and the bilingual client action center are in place. Read-only client preview does not expose action buttons.

Focused checks: `client-actions.pg.test.js` passed 4/4, covering active multi-project assignments, expiry and other-organization denial, variation workflow actor/history, document acknowledgement and duplicate refusal, and the HTTP audit. Client portal and policy module/action/scope tests passed 19/19; `PortalDashboard.test.js` passed 3/3; v1 router remount check passed 1/1; `i18n:check` and changed-file syntax/diff checks passed. Migrations 0050 and 0051 plus the policy grant update applied to the disposable PostgreSQL database. No full suite was run.

### 5.6.5.a Subcontractor submission intake and history

Added strict intake validation for WIR/MIR requests, manpower/equipment reports, NCR/observation responses, and variation quotes. Every submission must name the actor's awarded package; any related NCR, observation, or variation must belong to that same project and package. The portal stores intake only, leaving formal register state to internal review. The new history endpoint scopes results to the assigned organization/project pairs and allowlists response fields, including legacy payload redaction. The form provides EN/AR labels, package and related-record selectors, validation, submit/error states, and a history/status register. Migration 0052 creates and backfills external portal action grants. The supplier compliance panel now distinguishes expired, within-30-day, and within-90-day documents in EN/AR.

Focused results: `subcontractor-submissions.pg.test.js` passed 2/2; `portal.test.js` and `policy-migration.test.js` passed 35/35; `PortalDashboard.test.js` passed 5/5; the v1 router remount check passed 1/1; `i18n:check` passed. Migration runner applied 0052; after restoring the unchanged policy migration helper checksum it reported 1 applied, 113 already applied. No whole suite was run.

### 5.6.5.b Formal subcontractor WIR and supplier MIR registers

The subcontractor dashboard now returns formal WIR number, status, result, and inspection date scoped to active package projects and the assigned subcontractor organizations. The supplier dashboard exposes MIR number, status, project, and decision date only through that supplier's delivered purchase orders. Both registers render in the portal with EN/AR labels and localized lifecycle states. No migration was needed.

Focused results: `portal.test.js` passed 15/15; `subcontractor-submissions.pg.test.js` passed 3/3, including the real-PostgreSQL WIR scope check; `PortalDashboard.test.js` passed 5/5; and `i18n:check` passed. No full suite was run.

### 5.6.5.c Subcontractor RFI and submittal forms

Replaced the RFI and submittal creation prompts with EN/AR forms. Each form selects an awarded package from the caller's dashboard and derives its project ID from that package; RFI fields include question, priority and optional response date, while submittal fields include type and recipient. Errors render in the form and duplicate record IDs are not entered by hand.

Focused results: `PortalDashboard.test.js` passed 7/7, including scoped RFI payload and submittal type/recipient coverage; `i18n:check` passed. No backend or whole-suite tests were needed for this frontend-only change.

### 5.6.5.d Scoped RFI acknowledgement and submittal resubmission

The subcontractor portal now selects RFIs from its package-scoped dashboard records for acknowledgement, and returned submittals from a separately scoped list for resubmission. The dashboard only offers resubmittal records with `resubmit_required` status that belong to one of the caller's packages. Both actions use bilingual forms and visible error handling.

Focused results: `portal.test.js` passed 16/16, including a cross-package resubmittal-list isolation case; `PortalDashboard.test.js` passed 8/8, including both action payloads; `i18n:check` passed. No full suite was run.

### 5.6.5.e Package acknowledgements, quantity claims and payment forms

Replaced the remaining subcontractor package/instruction acknowledgement, quantity claim and payment application prompts. Package and instruction actions use active assigned records from the dashboard; quantity claims derive the BOQ item from the selected awarded package, and payment applications derive both project and package IDs from that same assigned package. Date, quantity and monetary fields have client validation, and failures are shown in EN/AR.

Focused results: `portal.test.js` passed 17/17, including issued instruction scope; `PortalDashboard.test.js` passed 9/9, covering the four form payloads; `i18n:check` and `git diff --check` passed. No full suite was run.

### 5.7.1 Canonical incident readers and legacy conversion evidence

QHSE incident GET/POST/PUT and site daily-report aggregation now use `incidents`. The `safety_incidents` compatibility view remains owned by the HSE migration for legacy consumers. The migration regression now verifies exact imported row IDs and values, parity through the view, idempotent rerun, and sequence continuation past migrated IDs.

Focused results: the targeted `migration-runner.pg.test.js` case passed 1/1; the targeted site daily-report census case passed 1/1; the scan for internal `safety_incidents` SQL in routes/services returned no matches. No full suite was run at this ticket boundary.

### 5.7.2.a RFI project context and impact fields

Added nullable location, work-package, cost-impact and schedule-impact fields with versioned migration 0053. RFI create validates optional location/package IDs belong to the selected project in the audited transaction; the document register read includes reference names and impact values. The RFI form selects project-owned locations/work packages and captures both impacts in EN/AR. Consultant inbox rows display the added context. The subcontractor portal continues returning only its allowlisted RFI fields, with a test that excludes cost/schedule impacts. Existing finance workbench, observation register and document transmittal/register implementations were retained instead of introducing duplicates.

Focused results: `rfi-impacts.pg.test.js` passed 2/2; backend `consultant.test.js` + `portal.test.js` passed 30/30; frontend `ProjectDocuments.test.js` + `PortalDashboard.test.js` passed 10/10; `WorkPackageSelect.test.js` passed 4/4; `i18n:check` passed. Migration 0053 applied to the disposable PostgreSQL database (1 applied, 114 already applied). No full suite was run.

### 5.7.2.b QA/QC certificate register

The finance workbench's payment certificates are separate from the certificate register required by QA/QC spec 15. Added migration 0054 and a project-scoped QA/QC certificate register with generated numbers, type, issuer, issue/expiry dates, active/superseded/revoked state, and optional same-project controlled-document and MIR links. Added the EN/AR QHSE register tab. Reads and writes enforce project assignment; writes are audited transactionally.

Focused results: migration output was `[migrate] 0054_qaqc_certificate_register.sql ...` and `[migrate] all migrations completed (1 applied, 115 already applied)` on the disposable PostgreSQL database. `qaqc-certificates.pg.test.js` passed 3/3 (register/list/update, cross-project links, project scope); `QHSECertificatesTab.test.js` passed 2/2; `i18n:check ok`; `node --check src/routes/qhse.js` exited 0. No full suite was run.

### 5.7.2.c Controlled-document register fields and confidentiality

Migration 0055 adds controlled-document `issue_date` and a `confidentiality` classification alongside the existing `portal_visibility` audience field. Existing external visibility grants are backfilled as public. New/updated document metadata rejects non-public documents with external audiences; portal dashboards, consultant drawing links, search, acknowledgements and protected media apply the public classification check. The document upload form captures the controlled register type, discipline, issue/review dates, classification, audience, location/package and organization references. External portal search/media tests cover confidential denial. Date-only request values are validated without timezone coercion and normalized on API responses.

Focused results: migration output was `[migrate] 0055_document_register_confidentiality.sql ...` and `[migrate] all migrations completed (1 applied, 116 already applied)` on the disposable PostgreSQL database. `document-register-fields.pg.test.js` + `qaqc-certificates.pg.test.js` + `client-actions.pg.test.js` + `consultant-observation.pg.test.js` passed 4 suites / 16 tests; `media-access.test.js` + `client-portal.test.js` + `consultant.test.js` + `portal.test.js` + `doccontrol.test.js` passed 5 suites / 60 tests; `ProjectDocuments.test.js` passed 2/2; `i18n:check ok`; `node --check` passed for the changed backend routes/services/utils. No full suite was run.

### 5.7.2.d Transmittal form and project scope

The project transmittal form now loads active project participant organizations and controlled documents, captures a recipient, purpose, attention, response date and selected document items, and shows recipient and item count in the list. The API validates recipient and document project ownership, scopes recipient/list/detail/status/PDF/item access, and audits item additions transactionally. No schema migration was needed.

Focused results: frontend `TransmittalsTab.test.js` passed 1/1; backend `doccontrol.test.js` passed 13/13; real-PostgreSQL `transmittals-project-scope.pg.test.js` passed 3/3 for same-project create/read, cross-project recipient/document rejection and caller project scope; `i18n:check ok`; backend route and PG test syntax checks plus `git diff --check` passed. No full suite was run.

### 5.7.3 Schedule progress history and resource assignments

Migration 0056 adds an attributed progress-update history and dated schedule assignment records for project employees and registered project assets. Progress writes now preserve before/after percentages, source, data date, note and actor in the same transaction as the activity update. Assignment APIs validate full-period project membership/asset ownership, prevent concurrent overlapping assignments for the same employee or asset, and enforce planned Ã¢â€ â€™ active Ã¢â€ â€™ completed/cancelled lifecycle transitions. The schedule screen exposes progress history and bilingual resource assignment controls. Date-only API values round-trip without timezone shifts.

Focused results: migration runner applied 0056 (1 applied, 117 already applied) to the disposable PostgreSQL DB; the idempotent rerun reported 0 applied, 118 already applied. `schedule-progress-assignments.pg.test.js` passed 3/3 for progress attribution/history, employee and asset assignments, overlap/lifecycle handling and project-scope denial. Existing `planning.test.js` passed 12/12; `Schedule.test.js` passed 2/2; `i18n:check ok`; changed backend JavaScript and PG test passed `node --check`; `git diff --check` passed. `i18n:parity` reports seven existing missing `common.suppliers` keys in `ProcurementWorkspace.js` and no schedule key errors. No full suite was run.

### 5.7.4 Handover evidence and warranty register

Migration 0057 adds a controlled-document link to handover package items, an asset-document register, and a standalone warranty coverage register. Existing complete asset warranty date pairs are backfilled idempotently; legacy issuer/document gaps are recorded in notes. The package, asset, and warranty forms upload through the existing endpoint, create internal controlled project documents, and store project-document links. The warranty register supports project/asset/package association, issuer, coverage, date validation, generated numbers, expiry display, and audited void/reactivate actions. Reads and writes enforce project scope and reject cross-project links; the handover page now shows loading, error/retry, and empty states.

Focused results: migration 0057 applied to `construction_erp_closeout_test_20261013` (1 applied, 118 already applied); idempotent rerun reported 0 applied, 119 already applied. `handover-documents-warranties.pg.test.js` passed 1 suite / 3 tests covering controlled-document links, active/expired/void warranty state, missing evidence, cross-project rejection, and project-scope denial. `Handover.test.js` passed 1 suite / 1 test for evidence upload/document registration and warranty creation. `i18n:check ok`; backend route/PG test `node --check` passed; `git diff --check` passed. `i18n:parity` reports the same seven existing missing `common.suppliers` keys in ProcurementWorkspace and no handover-key issues. No full suite was run.

### 5.8.1 API tokens, agent sessions, and action comments

Migration 0058 adds user-bound opaque API tokens, durable MCP sessions and action-item comments. Personal API tokens are owner/admin-issued only for the actor, use the `construction-erp:api-v1` audience and explicit non-wildcard v1 family scopes, return the secret only once, and store a SHA-256 hash. Default expiry is 30 days (maximum 90); user token-version changes, expiry and revocation fail closed. MCP now creates UUID sessions server-side, binds them to the bearer identity, audits creation/resume/expiry, and rejects malformed, foreign, expired or closed sessions. Owner/admin session oversight can move active records to completed/revoked. Action comment reads and appends are audited; access inherits the action's project policy and external portal roles are denied. The v1 comments endpoints enforce `actions:read` or `actions:write`.

Focused results: migration 0058 applied on `construction_erp_closeout_test_20261013` (1 applied, 119 already applied); rerun reported 0 applied, 120 already applied. `agent-platform-records.pg.test.js` passed 1 suite / 3 tests for one-time/hash/scope/expiry/revocation, v1 scope enforcement, session ownership/expiry, and project-scoped comment read/write. The named session case in `mcp-safety.pg.test.js` passed 1/1. `lint:guards` reported `ok`; changed backend route/service/test syntax and `git diff --check` passed. No full suite was run.

### 5.8.2 Notification delivery status and retry Ã¢â‚¬â€ verified locally

Added migration 0059 for durable delivery attempts and linked inbox rows; implemented stable event/user/channel idempotency, preference suppression, bounded retry state, safe email console/unconfigured placeholders, and caller-owned delivery status/retry endpoints. Manual retry is audited transactionally. No provider performs an external send. Fixed the partial unique-index conflict target discovered by the focused PostgreSQL test. Added migration 0060 so hard deletion cannot detach controlled-document evidence from a handover package item.

Verification: fresh Postgres 16 database `erp_closeout_pg_final_20261013202700` on port 55471 applied all 122 migrations through 0060. The focused delivery PG test passed 3/3. Backend mock passed 53/53 suites and 999/999 tests; full PG passed 67/67 suites and 605/605 tests; `lint-guards: ok`; frontend CI passed 28/28 suites and 107/107 tests; `i18n:check ok`; production build passed; Playwright passed 34 and skipped 50 configured backend-seeded/screenshot tests. The local pilot smoke was blocked by automatic review because the requested script reads the explicitly prohibited `.env.docker` and `.staging-users.json` files. Verification used runtime-generated credentials; no credential values were written to tracked files or printed.

### Phase 6.2 Ã¢â‚¬â€ typed-name delete confirmation slice

Replaced the exact-name deletion prompts on Assets, Clients, Expenses, and Legal with the shared accessible ConfirmDialog. The confirmation input focuses when opened, the destructive action remains disabled until the exact record name is entered, and the prompt copy is in the paired EN/AR common catalog. Current prompt inventory changed from 48 calls across 16 page files to 40 calls across 12 page files; Phase 6 remains open.

Verification: `Shell.i18n.test.js` passed 18/18; `i18n:check ok`; frontend production build compiled successfully; `git diff --check` passed. No full frontend suite or browser journey was run for this slice.

### Phase 6.2 Ã¢â‚¬â€ HR deletion confirmations

Converted employee and daily-laborer deletion prompts to the shared typed-confirmation dialog. Current scan: 36 calls across 11 page files (from 40 across 12 after the previous slice).

Verification: `Shell.i18n.test.js` passed 18/18; `i18n:check ok`; frontend production build compiled successfully without ESLint warnings; `git diff --check` passed. No HR-specific page test exists in the current frontend test inventory.

### Current-source audit reconciliation

Revalidated D1-D15 leads against current code after the 5.8.2 changes. Several old findings are fixed or superseded (webhook SSRF/secret handling, approval limits, procurement/finance UI callers, invoice lines, forecast controls, supplier-return lot links, project permission navigation, test-user seeder). Remaining confirmed leads and evidence are listed in `docs/CARRYOVER.md`; the original user audit report is left untouched.

### Phase 6.2 Ã¢â‚¬â€ shared single-field text entry

Added a reusable accessible text-entry dialog with required-field validation, submit/error state, focus behavior, and EN/AR catalog labels. Replaced prompts for new handover claim titles, saved report-view names, and site-photo captions. The live prompt scan now finds 33 calls across 8 files.

Verification: `Shell.i18n.test.js` and `Handover.test.js` passed 2 suites / 20 tests; `i18n:check ok`; frontend production build compiled successfully; `git diff --check` passed. The Handover test now uses a stable translation mock to avoid a test-only effect loop.

### Phase 6.2 Ã¢â‚¬â€ approval and NCR notes

Converted inline approval decision notes and NCR resolution notes to `TextEntryDialog`, retaining optional approval notes and required resolution notes. Current scan: 31 prompt calls across 6 files.

Verification: `Shell.i18n.test.js` passed 19/19; `i18n:check ok`; frontend production build compiled successfully; `git diff --check` passed. No Approvals or QHSE page-specific test exists in the current frontend test inventory.

### Phase 6.2 Ã¢â‚¬â€ submittal response reasons

Converted rejected/revised submittal reason entry to `TextEntryDialog`; response remains optional as before. Current prompt scan: 30 calls across 5 files.

Verification: `ProjectDocuments.test.js` + `Shell.i18n.test.js` passed 2 suites / 21 tests; `i18n:check ok`; frontend production build compiled successfully; `git diff --check` passed.

### Phase 6.2 Ã¢â‚¬â€ engineer-instruction closeout response

Replaced the optional closeout-response prompt with a bilingual text-entry dialog while preserving the existing close action and response payload. Current prompt scan: 29 calls across 4 files.

Verification: `i18n:check ok`; frontend production build compiled successfully; `git diff --check` passed. No SiteManagement page-specific test exists in the current frontend test inventory.

### Phase 6.2 Ã¢â‚¬â€ correspondence amendments

Replaced the amended-body prompt with a multiline text-entry dialog prefilled from the selected correspondence record. Current prompt scan: 28 calls across 3 files.

Verification: `i18n:check ok`; frontend production build compiled successfully; `git diff --check` passed. No DocControlExtended page-specific test exists in the current frontend test inventory.

### Phase 6.2 Ã¢â‚¬â€ ITP point form and unit contract amount

Replaced the three sequential inspection-point prompts with one bilingual form that validates the required title and offers the hold/witness/review enum plus acceptance criteria. Replaced unit sold amount entry with the shared numeric dialog and a non-negative finite-number validator. Current scan: 24 calls, all in `PortalDashboard.js`.

Verification: `Shell.i18n.test.js` passed 1 suite / 20 tests; `i18n:check ok`; frontend production build compiled successfully; `git diff --check` passed. No QHSEExtended or UnitsSales page-specific test exists in the current frontend test inventory.

### Phase 6.2 Ã¯Â¿Â½ consultant and supplier portal forms

Replaced the remaining portal prompts with record selectors and localized forms. RFQ/PO details load from portal endpoints; quotation and invoice line values are validated; client preview selects from the loaded portfolio. Current `frontend/src` prompt scan returns no matches.

Verification: `PortalDashboard.test.js` passed 1 suite / 10 tests; `i18n:check ok`; frontend production build compiled successfully; `git diff --check` passed. Phase 6 route-to-screen and permission journey checks remain open.

### Phase 6.2 Ã¯Â¿Â½ Arabic catalog encoding correction

Corrected the Arabic quick-action and client-preview catalog entries to valid UTF-8 Arabic. Rechecked JSON parsing and recursive EN/AR catalog parity.

Verification: `npm run i18n:check` reported `i18n:check ok`; `git diff --check` passed.

### Phase 6 Ã¯Â¿Â½ settings navigation reachability

Added a permission-filtered Settings navigation entry for owner/admin roles; the existing `/settings` route and server-side account-mapping authorization remain the enforcement points.

Verification: `Layout.test.js` passed 1 suite / 2 tests, including owner Settings-link visibility; `i18n:check ok`; `git diff --check` passed. Full App route-to-screen and role-matrix inventory remains open.

### Phase 7.1 Ã¯Â¿Â½ versioned app shell and safe updates

Added a web manifest, SVG app icon, production service worker, versioned app-shell/static asset cache, offline navigation fallback, and an update banner that activates a waiting worker only after user action. API and uploaded-file paths are excluded from the cache. Removed the Google Fonts runtime import and narrowed nginx CSP to same-origin styles and fonts. The master plan's app-shell checkbox is complete.

Verification: production build compiled; `node --check public/service-worker.js` exited 0; `i18n:check ok`; `git diff --check` passed. Not verified: installability/Lighthouse score or offline browser journey. The repo has no local IBM Plex font assets; bundling those fonts remains open. Offline write queue, idempotent server handling for site-report POSTs, conflict UI, responsive/table/touch work remain open.

### Stop condition Ã¯Â¿Â½ Docker engine unavailable (2026-10-13)

Docker Desktop pipe access was denied by the required `docker info` check. The current idempotency implementation/test changes are held uncommitted pending real-Postgres verification. Backend mock test output: `external-api.test.js` PASS, 1 suite / 46 tests. Focused PG test and database migration/application were not run. Resume after engine access is restored.

### Phase 7.2 Ã¢â‚¬â€ idempotent daily-report writes (2026-10-14)

Daily-report creation now requires `Idempotency-Key` through the internal API, `/api/v1`, and MCP. The backend records claims, replays completed responses, rejects in-flight duplicates, and fails closed when required idempotency storage is unavailable. The site report form reuses one key for retries while the form remains open. MCP's `update_daily_report_draft` accepts `idempotency_key`; the v1 middleware avoids double-claiming remounted requests. The global API error handler preserves valid typed statuses and codes so middleware errors return 400/409 rather than 500.

Verification used fresh disposable PostgreSQL 16 container `erp-closeout-pg16-20261014`, loopback port 55441, database `construction_erp_test`, with no mounted volume; `npm run migrate` applied 122 migrations. Backend mock `npm test -- --runInBand`: 53 suites / 1,001 tests passed. Real PG `npm run test:pg -- --silent`: 67 suites / 607 tests passed. Frontend `npm run test:ci -- --runInBand`: 28 suites / 111 tests passed. `npm run i18n:check`: `i18n:check ok`; `npm run build`: compiled successfully; `npm run lint:guards`: `lint-guards: ok`; focused `node --check` and `git diff --check` passed.

The frontend gate exposed a missing portal translation used by the localized quick action; paired English/Arabic entries were added and the full suite passed. Lighthouse/offline browser journey remains open. IndexedDB queue, conflict/sync UI, font packaging, and responsive requirements remain open. This implementation slice is pending its explicit-path commit.

Phase 7.2 was committed as `2f31c01` (`Phase 7.2: require idempotent daily reports`) on `closeout/batch-a-to-6`. The next implementation slice is the IndexedDB offline site-report queue.

### Phase 7.2 Ã¢â‚¬â€ offline daily-report queue (2026-10-14)

Added an IndexedDB store for site-report drafts, photos as local `File` blobs, and project-scoped BOQ/location quantity measurements. Records are filtered by authenticated owner and project. Reconnect sync uploads photos, submits the report with the persisted idempotency key, and removes it only after success. Network failures use capped exponential backoff; stale `syncing` records recover after two minutes; 409 conflicts and permanent failures remain visible with manual retry/removal actions. The offline banner now describes queued daily reports and online-only changes. Report form grids use responsive CSS classes and form controls enforce 14px text; queue actions meet 44px touch size.

Verification: backend mock `npm test -- --runInBand`: 53 suites / 1,002 tests; real PostgreSQL `npm run test:pg -- --silent`: 67 suites / 608 tests; frontend `npm run test:ci`: 29 suites / 117 tests; `npm run i18n:check`: `i18n:check ok`; `npm run build`: `Compiled successfully`; backend `npm run lint:guards`: `lint-guards: ok`. Full Playwright: 34 passed / 50 skipped; the existing 50 pilot/backend/screenshot cases remain gated. New airplane-mode journey: 1/1 desktop and 1/1 mobile passed, verifying one upload and one report POST after reconnect. The focused real-PG daily-report suite passed 12/12. Used disposable loopback Postgres 16 DB `construction_erp_test` on `erp-closeout-pg16-20261014`; no pilot DB or credential files were used.

Not complete: Lighthouse/PWA score, local IBM Plex Arabic assets, replacement of all 110 inline `gridTemplateColumns` occurrences and wrapping all 64 tables in `.table-container`, and mobile journeys for every major screen/portal. Phase 7 remains open. Slice awaits explicit-path commit.

Phase 7.2 offline queue commit: `7487787` (`Phase 7.2: queue site reports offline`) on `closeout/batch-a-to-6`. The user's audit report artifact remains unstaged.

### Phase 7.2 Ã¢â‚¬â€ app-wide responsive grids and tables (2026-10-14)

Converted 110 inline `gridTemplateColumns` declarations in frontend page files to named responsive classes; source scan now returns zero. Added responsive breakpoints for two-to-five-column layouts, asymmetric form/sidebar/schedule layouts, and existing auto-fit grids. Wrapped all 72 JSX tables across `frontend/src` in `.table-container`; AST scan reports zero unwrapped, including HSE, QHSE, and document control. Site ManagementÃ¢â‚¬â„¢s button and icon targets have a 44px minimum, and its form controls have 14px text.

Verification after the layout conversion: frontend CI 29 suites / 117 tests; `i18n:check ok`; production build compiled; backend `lint-guards: ok`; `git diff --check` exited 0; full Playwright 36 passed / 50 skipped. Desktop and mobile offline daily-report journeys each passed 1/1 after the final Site Management sizing change. Real PG/backend gates remain valid from the immediately preceding Phase 7 queue slice because this slice changes only frontend layout and docs; they passed 67 suites / 608 tests and 53 suites / 1,002 tests respectively.

Remaining Phase 7 items: locally bundle licensed IBM Plex Arabic fonts; run Lighthouse and record an actual PWA score; extend mobile viewport coverage to every major screen and portal. Do not mark Phase 7 complete until those items and its exit gate are satisfied.

Responsive layout/table commit: `7fd068a` (`Phase 7.2: make page grids responsive`) on `closeout/batch-a-to-6`.

### Phase 8 Ã¢â‚¬â€ project cash contribution (2026-10-14)

The commercial engine now returns `cash_in`, `cash_out`, and `cash_contribution` for live project payments (`AR - AP`, excluding voided rows and restricted by `project_id`). The aggregation/subtraction is performed in SQL over DECIMAL. The Project Operations commercial cards now use paired `commercial.fields.*` English/Arabic keys for all displayed commercial figures, including cash contribution.

Verification output: backend mock `npm test -- --runInBand --silent` PASS 53 suites / 1,003 tests; real PG `TEST_PG=1 npm run test:pg -- --silent` PASS 67 suites / 609 tests; focused `commercial-5-5.pg.test.js` PASS 17/17; frontend `npm run test:ci -- --silent` PASS 29 suites / 117 tests; `i18n:check ok`; `i18n parity ok: 35 namespaces, 1085 English keys`; frontend production build `Compiled successfully`; backend `lint-guards: ok`; locale JSON parse and `git diff --check` passed. The DB was the disposable PostgreSQL 16 container `erp-closeout-pg16-20261014`, loopback port 55441, database `construction_erp_test`. Docker Desktop reported server version 28.3.2 through the authorized CLI path.

Phase 8 is still open: per-cost-code ForecastVersion EAC logic, recovery caps, certified-quantity valuation, baseline-driven SPI/CPI, resource loading, legacy approval retirement, and duplicate surfaces remain. This metric is a cash-basis operational indicator and excludes voided or unrecorded cash activity; it is not accrual profit or a reconciled cash flow statement.

### Phase 8 Ã¢â‚¬â€ baseline-driven SPI (2026-10-14)

A valid current baseline now enables SPI automatically. The KPI route uses baseline planned dates and quantities with current activity progress; the API marks `spi_source`. Without a current baseline the prior project opt-in and live-schedule calculation remain. This closes the baseline default for SPI only; CPI remains open because project costs are not associated with activities, and resource loading is not implemented.

Verification: planning mock 12/12; schedule real-PG route suite 4/4 on disposable Postgres 16. The regression asserts baseline SPI=1 while the changed live schedule would yield 0.5. The first focused attempt exposed a test-only fixture regression and incorrect mounted URL; corrected fixture/path, then passed. Phase 8 earned-value task remains unchecked until CPI and resource-loading requirements are covered.

### Phase 8 Ã¢â‚¬â€ capped retention and advance recovery (2026-10-14)

Added client and subcontract advance amounts, derived from contract value and advance percent where omitted. Explicit retention values override the active retention business rule; absent/invalid values use the 10% fallback. Certificate retention now respects the project retention cap and prior certified retention. Automatic advance recovery uses the project recovery setting (fallback 0%) and cannot exceed remaining contract advance; explicit overrides are balance-capped and audited in the same transaction. Subcontract creation validates project scope and inserts its audit row transactionally. Migration 0061 adds subcontract advance fields; existing rows default to zero and are fail-closed until finance configures their outstanding advances.

Verification on disposable Docker Desktop PostgreSQL 16 (`construction_erp_test`, loopback 127.0.0.1:55441): full PG 67 suites / 611 tests; focused commercial PG 18/18; backend mocks 53/1,003; frontend CI 29/117; production build compiled; i18n check passed; i18n parity 35 namespaces / 1,086 English keys; backend lint guards passed; syntax, locale JSON, and whitespace checks passed. The normal Docker pipe was denied; elevated local Docker CLI reported server 28.3.2. No pilot/production DB or credential files were accessed.

This slice does not close Phase 8. Cost-code EAC, certified-quantity valuation, CPI/resource loading, legacy approvals, and duplicate payment surfaces remain open. Phase 7 and Phases 9Ã¢â‚¬â€œ11 remain open.

### Phase 7 Ã¢â‚¬â€ mobile route sweep (2026-10-14)

Added a narrow viewport smoke sweep for 17 major internal/portal routes. API calls are stubbed with empty deterministic responses; each route is checked for body visibility and page-level horizontal overflow. Playwright `npx playwright test e2e/mobile-route-sweep.spec.js --project=mobile-chromium --reporter=line`: PASS, 17/17. Sandbox launch initially returned `spawn EPERM`; elevated local Playwright execution passed. Phase 7 remains open for route-specific mobile workflows, offline fonts and Lighthouse evidence.

### Phase 8 Ã¢â‚¬â€ forecast ETC/EAC basis (2026-10-14)

New forecast versions treat line `forecast_amount` as per-cost-code ETC; commercial EAC is actual plus ETC. ETC defaults to remaining net commitments plus budget not yet committed. Migration 0062 preserves pre-existing ForecastVersions on the legacy EAC basis and API-created versions explicitly use ETC. The workbench now accepts multiple cost-code inputs in one forecast. The older Phase 13 formula note has been updated to explain this transition.

Verification: migration 0062 applied to disposable Docker Desktop PostgreSQL 16 (`construction_erp_test`); backend mocks 53/1,003; commercial real-PG 18/18 including ETC-basis and legacy EAC-basis regressions; frontend CI 29/118; Project Finance Workbench focused test 2/2; production build compiled; locale checks/parity 35 namespaces / 1,089 English keys; syntax/guard checks passed. Finance owner signoff remains required for the changed forecast basis. Phase 8 remains open for certified quantity valuation, CPI/resource loading and other listed items.

Commit references for the verified 2026-10-14 slices: `c8cc6fe` (Phase 8 capped retention/advance recovery), `96c344e` (Phase 7 mobile route sweep), and `0a2ee09` (Phase 8 ETC/EAC basis). The earlier follow-on ordering note is superseded by the current continuation state in `STATE.md`.

## 2026-10-14 continuation Ã¢â‚¬â€ Phase 8 certified-quantity valuation

Implemented quantity-backed valuation for both client and subcontractor payment applications. Each application line links to a certified `quantity_measurements` row and snapshots its unique matching contract-line rate. Row locks and active-application reservations prevent duplicate claims; certification records the accepted quantity and computes `gross_current_work` from the line snapshots. Partially certified remainder can be claimed later. Rejected and withdrawn applications release their reservations by lifecycle status. Manual legacy applications remain supported. Migration `0063_payment_application_quantity_valuation.sql` adds the valuation basis and line table; no legacy amounts were rewritten.

Verification on disposable Docker Desktop PostgreSQL 16 (`construction_erp_test`, loopback `127.0.0.1:55441`): `npm run migrate` applied migration 0063 (1 applied, 124 already applied); focused commercial PG suite passed 19/19; full real-PG suite passed 67 suites / 612 tests; backend mocks passed 53 suites / 1,003 tests; backend lint guards passed; i18n check passed and parity reports 35 namespaces / 1,098 English keys; JS syntax, EN/AR JSON parsing, and `git diff --check` passed. First PG run caught certificate totals using the request's supplied money amount rather than the derived quantity amount; corrected and reran focused and full PG suites successfully.

Phase 8 valuation checkbox is closed. Phase 8 remains open for reminder tiers, CPI/resource loading, legacy approval retirement, and duplicate transition/payment-certificate surfaces. Phases 7 and 9Ã¢â‚¬â€œ11 remain open.

Final follow-up after exposing quantity lines on application detail and rejecting manual work overrides for quantity-based certification: `TEST_PG=1 npm run test:pg -- --silent src/scripts/__tests__/commercial-5-5.pg.test.js` Ã¢â‚¬â€ PASS, 19/19; `npm run i18n:check` Ã¢â‚¬â€ PASS; `npm run i18n:parity` Ã¢â‚¬â€ PASS, 35 namespaces / 1,099 English keys; `node --check` on the commercial route/service/test and `git diff --check` Ã¢â‚¬â€ PASS. The full PG run (67 suites / 612 tests) preceded these final additive validation/read changes; the focused commercial PG suite was rerun after them.

Valuation implementation commit: `c2a68a5` (`Phase 8: derive valuation from certified quantities`). The pre-commit full PostgreSQL run passed 67 suites / 612 tests; the final focused commercial rerun after the last validation/read changes passed 19/19.

## 2026-10-14 continuation Ã¢â‚¬â€ Phase 8 receivable reminder tiers

Receivable reminders now apply active client-specific rules before project and company defaults, resolving configuration per invoice instead of once per sweep. An explicit disabled client rule suppresses reminders. The pre-due `due_soon` tier now fires once whenever an outstanding invoice is 1Ã¢â‚¬â€œ7 days from its due date, so a missed scheduler day does not lose the seven-day reminder. The event payload includes `days_until_due`; existing due-today and overdue 7/14/30 tiers remain.

Verification: real PostgreSQL `event-integrity.pg.test.js` passed 30/30, including the six-day pre-due case, client-over-project role priority, once-only idempotency, and client disable. Backend mock suite passed 53 suites / 1,003 tests; `npm run lint:guards` passed; changed-file `node --check` and `git diff --check` passed. The first run found only a test invoice number exceeding the schema's 20-character limit; the fixture was shortened and the suite reran green. No migration was needed.

Phase 8 reminder tier task is closed. Remaining Phase 8 work: CPI/resource-loaded planning, legacy approval retirement, and duplicate transition/payment-certificate surfaces. Phase 7 and Phases 9Ã¢â‚¬â€œ11 remain open.

Reminder-tier implementation commit: `3ae651e` (`Phase 8: honor client receivable reminder rules`). Focused PostgreSQL verification passed 30/30 after correction of the overlong test fixture.

### Phase 8 - baseline BAC, financial SPI/CPI, and daily resource load (2026-10-14)

Schedule activities now accept a non-negative `budgeted_cost` (BAC). Capturing a baseline snapshots BAC and milestone status so later edits do not rewrite baseline values. Financial PV/EV/SPI use those immutable snapshot budgets; CPI uses actual cost from the shared `costView.projectTotal` source. Existing baselines with no complete BAC keep quantity-based SPI and expose CPI as unavailable with an explicit reason. Added the scoped daily planned/active employee and asset resource-load API and analytics table, plus an RBAC-visible activity budget editor. Mutations are audited in their transaction.

Verification on disposable Docker Desktop PostgreSQL 16 (`erp-closeout-pg16-20261014`, database `construction_erp_test`, loopback port 55441): Docker Engine 28.3.2; migration 0064 applied (1 applied, 125 already applied); focused schedule PG suite 6/6; full PG suite 67 suites / 616 tests; backend mocks 53 suites / 1,003 tests; backend lint guards passed; frontend CI 29 suites / 120 tests; Schedule component test 4/4; i18n check passed, parity 35 namespaces / 1,123 English keys; production build compiled; changed JS syntax, EN/AR locale JSON parsing, and `git diff --check` passed. The focused PG suite was rerun after the full suite and again passed 6/6 with the final baseline-capture and audit assertions.

The Phase 8 earned-value/resource-load checkbox is closed. Phase 8 remains open for legacy approval retirement and duplicate transition/payment-certificate surfaces. Phase 7 and Phases 9-11 remain open. Lighthouse/PWA, Playwright for this schedule slice, golden-project parity, Arabic PDF inspection, rollout rehearsal, and human reviews were not run by this slice.

### Phase 8 - approval retirement preparation (2026-10-14)

Decision status and stage now project from the linked workflow throughout approval list/detail/audit/check reads, dashboard counts, stale reporting, and the stale-cancel script. `APPROVALS_LEGACY_DUAL_WRITE=false` provides a reversible workflow-authoritative test/deployment mode; the default remains enabled. The off-mode test covers decisions without updating the legacy row and the expected re-submission conflict. The API returns typed 409 `approval_resubmission_requires_legacy_mirror` where the old partial unique index reserves a stale pending row. No history is rewritten and no index is dropped.

Verification on loopback-only Docker Desktop PostgreSQL 16 database `construction_erp_test` (`127.0.0.1:55441`): approval PG 9/9; full PG 67 suites / 618 tests; backend mocks 53 suites / 1,004 tests; `npm run lint:guards` passed; changed JS `node --check` and `git diff --check` passed. `verifyApprovalParity` found two orphaned test rows; the repository's idempotent `migrateLegacyApprovals` helper created their workflow twins, then parity passed for all 55 approval rows. No migration was added. An initial test-run attempt used an invalid default role; the retry explicitly targeted the disposable DB and passed. No production data was accessed.

The legacy approval plan item remains open. The real-data two-week parity hold has not started. The old migration-0013 pending index blocks same-record re-submission when dual writes are disabled, and replacing it requires a migration decision because repository instructions require additive-only migrations. Do not switch the mirror off for routine use until this is resolved and the real-data hold/signoff is complete. See `docs/APPROVALS_RETIREMENT.md`. Implementation commit: db10c5e.

### Phase 11 - reconciliation coverage expansion (2026-10-14)

Expanded the read-only reconciler to check advance recovery/void-restoration direction totals, project-cost source-document presence, client credit amounts in invoice allocation limits, balanced journal lines/header totals, PO delivered and accepted quantities against delivery/posted-GRN lines, and owned integer sequences against maximum ids. Existing checks cover stock projection, project-cost journal linkage, allocation limits, retention, project scope, and approval twins. Removed automatic dotenv loading from the verifier so direct invocation does not read the backend `.env` file.

Verification: reconciliation unit tests 3/3; backend mocks 53 suites / 1,005 tests; lint guards passed; changed JS syntax and `git diff --check` passed. Read-only SQL executed successfully on Docker Desktop PostgreSQL 16 disposable `construction_erp_test` (`127.0.0.1:55441`). That database contains retained test fixtures and returned nonzero findings: active workflow/pending-step 16, stock projection 64, cost/journal link 59, cost source document 16, AP/AR live-document linkage 84, and PO delivery/GRN quantities 174. Allocation caps, retention/advance balances, project scope, journal balance, approvals, and sequence checks returned zero. These are explicitly not treated as acceptance failures or a restored-real-data result.

Coverage expansion is complete. Phase 11's restored-real-data dry run, discrepancy remediation, and retained report remain open; the backup-confirmed CLI was not run. No migrations or data repairs were made. Implementation commit: 75b6f36.

### Phase 10 L6 - shared locale formatting and name helpers (2026-10-14)

Added locale-aware shared currency, number, date, date-time, and percent formatters plus `localizedName`. Helpers use explicit locales when provided; otherwise they follow the document `lang`, with Arabic using `ar-EG`, Arabic EGP rendered as `Ã˜Â¬.Ã™â€¦.`, and configurable number digits through `numberingSystem`. Existing API/database machine values remain unchanged; enum translation helpers remain the rendering mechanism. This slice implements the helper foundation only; caller migration and system-wide Arabic review remain open.

Verification: formatter suite 5/5; frontend CI 29 suites / 123 tests; `i18n:check` and `i18n:parity` passed (35 namespaces / 1,123 English keys); production build compiled successfully. No backend or migration changes. Implementation commit: 0b59ba5. Implementation commit: 0dda70b. Implementation commit: 0f19c8a.

L6 shared formatter/name-helper items are closed. API-value rendering audit, broader page call-site migration, dynamic status coverage, PDFs, RTL review, and Phase 10 exit remain open. Implementation commit: 39e0b6e.


## 2026-10-14 - Phase 10 L6 portal dashboard labels

Portal dashboard widget and field labels now resolve through the bilingual portals.dashboard.* catalog instead of replacing underscores and title-casing arbitrary API values. Record status and priority use the shared enum translators, with the stored machine value preserved as fallback for unknown enums. Added EN/AR labels for common portal metrics and the empty state. This is a bounded caller migration; the system-wide API-value and dynamic-content audit remains open.

Verification: frontend PortalDashboard suite PASS (11/11); npm run i18n:check PASS; npm run i18n:parity PASS (35 namespaces, 1,146 English keys). No backend changes or migrations. Implementation commit: 1740ed7.


## 2026-10-14 - Phase 7 responsive route sweep expansion

Expanded the mobile Playwright sweep from 17 representative routes to all 36 application routes, covering each major internal page, every project subroute, and all four external portals. Each route starts with isolated local test auth, mocked API responses, and checks that the page renders without document-level horizontal overflow at the configured Pixel 7 viewport.

Verification: `npx playwright test e2e/mobile-route-sweep.spec.js --project=mobile-chromium --reporter=line` PASS, 36/36. A first overlapping test invocation caused dev-server connection refusals after 19 cases; the clean single invocation completed all 36 successfully. This is route/overflow smoke coverage only; it does not assert screen-specific business workflows. Implementation commit: 1b0e672.


## 2026-10-14 - Phase 10 portal value localization follow-up

Portal dashboard boolean values now use common.yes/common.no and numeric values use the shared locale-aware formatNumber helper. The empty value remains a typographic dash. This closes only boolean and metric-number rendering for this caller; Phase 10 L4C remains open for titles, controls, remaining dynamic fields, empty states, and broader translation audit.

Verification: frontend PortalDashboard and formatter suites PASS (2 suites / 16 tests); git diff --check passed. No catalog, backend, or migration changes. Implementation commit: b93dc27.


## 2026-10-14 - Phase 8 certificate surface retirement audit

Read-only code and disposable database inspection confirmed two live certificate surfaces. The legacy subcontractor table still backs its route list/write actions, project-scope resolution, and subcontractor payment cost listener. The shared table has different financial columns. The existing v_sub_payment_certificates view projects the shared subcontractor rows; it neither replaces nor mirrors the legacy table. On the retained disposable PG16 database, counts were 62 shared rows, 28 legacy rows, and 17 rows in the transition view; no certificate-number collisions were found. These fixtures are not a real-data parity result.

No table or financial history was modified. Column aliases such as materials_deducted/advance_recovery and penalties/other_deductions cannot be assumed to have equivalent accounting meaning. Removal would violate additive-only migrations and could sever legacy source identifiers. Added docs/CERTIFICATE_SURFACE_RETIREMENT.md with a safe additive mapping plan; Phase 8 remains open pending real-data mapping and parity.

Implementation commit: documentation only; no schema migration or application behavior changed.


## Continuation frontend gates (2026-10-14)

After the Phase 7 route and Phase 10 portal slices: `npm run test:ci -- --silent` PASS (29 suites / 124 tests); `npm run build` PASS (Compiled successfully); `npm run i18n:check` PASS; `npm run i18n:parity` PASS (35 namespaces / 1,146 English keys).


## 2026-10-14 - Phase 10 portal dashboard empty-state contract

Subcontractor, supplier, and consultant dashboard services now add a namespaced empty_key beside the existing English empty_label. The PortalDashboard resolves that key through EN/AR catalogs and uses the legacy text only as fallback, so older API clients remain compatible. Added catalog labels for all current backend widget names and empty states, with service and frontend regression coverage. This is partial Phase 10 L4C/L7 progress; other English setup notes, values, and controls remain open.

Verification: backend mocks PASS (53 suites / 1,005 tests); portal/consultant service tests PASS (30/30); lint guards passed; changed JS syntax and git diff --check passed. Frontend CI PASS (29 suites / 124 tests); PortalDashboard focused suite PASS (11/11); production build compiled; i18n check passed; parity passed (35 namespaces / 1,203 English keys). No migration or database change. Implementation commit: 0b7f57a.


## 2026-10-14 - Phase 10 portal shell labels

Localized the four portal titles and the dashboard scope description, project selector, preview exit, refresh/loading copy, portfolio heading, and secondary section headings. Existing routes and API calls are unchanged. This is an additional PortalDashboard caller migration; L4C remains open for remaining dynamic fields, user-facing server errors, and full Arabic review.

Verification: PortalDashboard suite PASS (11/11); i18n check passed; parity passed (35 namespaces / 1,216 English keys); git diff --check passed. No backend or migration changes.


## 2026-10-14 - Phase 10 portal setup messages

Client, subcontractor, and supplier dashboard setup notes now include stable note_key/setup_action_keys for translation. Existing English note/setup_actions fields remain in the API as a compatibility fallback. PortalDashboard uses catalog entries when keys are present. This covers the zero-assignment setup states only; user-facing API errors and broader server content remain open.

Verification: backend client/consultant/portal suites PASS (3 suites / 40 tests); frontend PortalDashboard suite PASS (11/11); i18n check passed; parity passed (35 namespaces / 1,223 English keys). No migrations or data changes. Implementation commit: d0df760.


## 2026-10-14 - Phase 10 portal record identifiers

Portal record cards now display domain-specific document numbers exposed by APIs (RFI, submittal, WIR, MIR, certificate, observation, and NCR) before using a localized generic record-number fallback. Added EN/AR labels for dashboard summary fields surfaced by consultant progress widgets.

Verification: PortalDashboard suite PASS (11/11); i18n check passed; parity passed (35 namespaces / 1,231 English keys); git diff --check passed. No backend or migration changes. Implementation commit: 0dda70b.


## 2026-10-14 - Phase 10 L4B procurement comparison localization

Localized the ProcurementReview title and description, RFQ input label, loading/compare actions, every comparison column, boolean values, document buttons, recommendation, and empty state. Load and download failures now show localized generic messages rather than raw server/network text. The sidebar entry already uses the translated navigation key.

Verification: ProcurementReview component tests PASS (2/2), covering translated comparison data and generic load/download errors; i18n check passed; parity passed (35 namespaces / 1,241 English keys); git diff --check passed. The full production build passed in the frontend batch gate before this page-only change; rerun it before batch close. Implementation commit: 1d14afb.


## 2026-10-14 - Phase 10 L4A Project Operations localization

Localized Project Operations headings, tabs, controls, table fields, empty/loading/error states, retention and finance metrics. Statuses use the shared enum translator; quantities use the locale-aware number formatter; material, warehouse, and project names use Arabic-first field fallback. The embedded ProcurementWorkspace already uses the procurement catalog. Load errors display a generic translated message instead of raw server/database text.

Verification: ProjectOperations component suite PASS (2/2), including Arabic-first warehouse/project names and generic load error; i18n check passed; parity passed (35 namespaces / 1,283 English keys); git diff --check passed. Full frontend build and suite rerun at batch close. Implementation commit: dd01f60.


## 2026-10-14 - Phase 10 portal record locale formatting

Portal record cards now use localizedName for title/name/subject fields, format due/deadline dates with the active locale, and format certificate/payment amounts as localized EGP. Machine identifiers and user-authored text remain unchanged. This adds formatter call-site coverage; the broader L4C portal/API error audit remains open.

Verification: PortalDashboard and formatter suites PASS (2 suites / 16 tests), including Arabic-first title, localized date, and EGP currency checks; i18n check passed; parity passed (35 namespaces / 1,283 English keys); git diff --check passed. No backend or migration changes. Implementation commit: 0b59ba5.


## 2026-10-14 - Phase 7/10 continuation batch gates

After the latest portal/project-operation localization changes: backend mock suite PASS (53 suites / 1,005 tests); backend lint guards PASS; frontend CI PASS (31 suites / 128 tests); frontend production build PASS (Compiled successfully); i18n check PASS; i18n parity PASS (35 namespaces / 1,283 English keys); mobile route sweep PASS (36/36 routes at Pixel 7, mocked APIs, no document-level horizontal overflow).

This does not close the Phase 7 exit gate: no IBM Plex Arabic font file exists in the repository or installed frontend assets, and no Lighthouse package is available in the local dependencies. The nginx font policy is already same-origin. Next safe action is to obtain a properly licensed local font artifact, then rerun offline/Lighthouse evidence. Phase 8 approval retirement still requires an approved migration decision and restored-real-data parity; certificate-surface constraints are documented in docs/CERTIFICATE_SURFACE_RETIREMENT.md. Phase 9 golden demo/CI scenario and the broader Phase 10/11 review and real-data gates remain open.

## 2026-10-14 continuation Ã¢â‚¬â€ fresh Docker Desktop baseline and Phase 9 values

The local Docker Desktop server became available through elevated local access (Engine 28.3.2). On a newly created, uniquely named disposable PostgreSQL 16 container/database, the migration runner applied the complete current chain: 126 applied, 0 previously applied, migrations 0059Ã¢â‚¬â€œ0064 included. Generated DB and JWT credentials remained in the PowerShell process environment; no `.env.docker` or `.staging-users.json` was read.

Gate output: notification delivery PG 1 suite / 3 tests passed; full PG 67 suites / 618 tests passed; backend mock 53 suites / 1,005 tests passed; `npm run lint:guards` printed `lint-guards: ok`; frontend CI 31 suites / 128 tests passed; `i18n:check` passed; parity 35 namespaces / 1,283 English keys; production build compiled; Pixel 7 mobile route sweep 36/36 passed. The first focused PG invocation stopped before test execution because the isolated process lacked `JWT_SECRET`; rerun with a generated process-only JWT secret passed.

Created `docs/GOLDEN_VALUES.md` with hand calculations for the current pilot BOQ and a provisional residential commercial model, and recorded the missing-spec assumptions in `docs/DECISIONS.md`. The golden API/UI journey has not been implemented; these values remain provisional and unverified against runtime. The staging pilot smoke was not run because its existing script reads `.env.docker` and `.staging-users.json`, prohibited by the closeout request. The pre-existing untracked `docs/CODEX_AUDIT_REPORT.md` remains untouched and unstaged.

## 2026-10-14 continuation Ã¢â‚¬â€ Phase 9 residential C35 API fixture

Added a real-PG fixture case to `golden-chain.pg.test.js`. It provisions the residential tower template through `projectProvisioning`, verifies 96 unit locations, adds a project-scoped 120 mÃ‚Â³ C35 BOQ item at 4,200 EGP/mÃ‚Â³, attaches a 1.0 factor / 2% wastage recipe, allocates the BOQ to a unit, and inserts a schedule activity. `materialDemand.recomputeAllocation` returned one requirement row; the database held gross 120.0000 mÃ‚Â³ and net 122.4000 mÃ‚Â³; BOQ extension was 504,000 EGP. Added these verified fixture figures to `docs/GOLDEN_VALUES.md`.

Verification: fresh disposable Docker Desktop PostgreSQL 16, all migrations applied; focused `npm run test:pg -- --silent src/scripts/__tests__/golden-chain.pg.test.js` PASS, 1 suite / 7 tests; `node --check` PASS; `git diff --check` PASS. Implementation commit: `05986f2` (`Phase 9: add residential C35 golden fixture test`). The entire tender-to-warranty journey and browser journey remain open; Phase 9 exit is not met.

## 2026-10-14 continuation Ã¢â‚¬â€ Phase 11 operator metrics endpoint

Added owner/admin-only `GET /api/v1/ops/metrics` with aggregate outbox counts, pending retry age, failed sweep count, and notification-delivery counts. The endpoint reports `degraded` on dead events, failed sweeps, failed or undelivered notifications; it returns no event payload, provider error text, or user/project identifiers. Added `docs/MONITORING.md` with endpoint scope, local checks, initial response steps, and explicit limits (no history, paging, or external provider configured). Public readiness endpoints remain separate.

Verification: on a fresh disposable Docker Desktop PostgreSQL 16 database, `npm run test:pg -- --silent src/scripts/__tests__/v1-contract.pg.test.js` PASS, 1 suite / 8 tests, including owner access, site-engineer denial, and served route/OpenAPI coverage. Backend mocks PASS 53 suites / 1,005 tests; `npm run lint:guards` prints `lint-guards: ok`; `node --check` on route/test files and `git diff --check` passed. Implementation commit is recorded in the following documentation entry. Monitoring provider, historical retention, alert delivery, backup/restore, and production readiness remain open.

## 2026-10-14 continuation Ã¢â‚¬â€ Phase 11 go/no-go and review handoffs

Added `docs/GO_NOGO.md` with evidence and owner action for all seven criteria; the decision is NO-GO, with independent review, full golden journey, restored-copy reconciliation, runtime golden values, Arabic PDF/font review, real-environment restore/rollback rehearsal, and human UAT still open. Added `docs/SECURITY_REVIEW_PREP.md` for the independent Phase 1 reviewer and `docs/ARABIC_REVIEW_PACK.md` with the paired leaf inventory for all 35 EN/AR catalog namespaces plus screen/export review checklist. Human reviews remain pending. `npm audit` was not run because the closeout prohibits external sends and the command sends dependency metadata to a package registry.

The preceding metrics slice is committed as `2a02bb1` (`Phase 11: expose operator queue health metrics`). GO_NOGO records the exact local pilot, smoke, golden test, and restore commands; it explicitly states that pilot smoke and the full restore rehearsal were not run in this continuation. The user-provided untracked `docs/CODEX_AUDIT_REPORT.md` remains unmodified and excluded from commits.

## 2026-10-14 final continuation batch gates

Fresh Docker Desktop PostgreSQL 16 disposable database; generated database/JWT credentials stayed only in the test process. Current final outputs: migration runner PASS (full current chain); real PG PASS, 67 suites / 621 tests; backend mocks PASS, 53 suites / 1,005 tests; `npm run lint:guards` PASS (`lint-guards: ok`); frontend CI PASS, 31 suites / 128 tests; `i18n:check` PASS; parity PASS, 35 namespaces / 1,283 English keys; frontend production build PASS (`Compiled successfully`); Pixel 7 mobile route sweep PASS, 36/36. The full PG suite includes the new residential fixture and metrics authorization/contract tests. No remote CI job was run.

Pilot smoke and full backup/restore rehearsal remain unverified in this continuation because their scripts load `.env.docker` and `.staging-users.json`, which the request forbids reading. Production remains NO-GO per `docs/GO_NOGO.md`. No plan exit checkbox was closed by this gate run. `docs/GO_NOGO.md` and `docs/SECURITY_REVIEW_PREP.md` now reflect the final 621-test count.

## 2026-10-14 - Phase 9 repeatable residential golden demo fixture

Added a safe, idempotent `seed:golden-demo` CLI, reused by the real-PostgreSQL residential fixture test. The CLI requires a test/staging app environment and database name, loopback host, valid port, and process-only DB credentials. It does not load dotenv files. A fresh disposable PostgreSQL 16 run applied all 126 migrations and ran the seed twice: both runs produced 96 units, an EGP 504,000 C35 BOQ, and 122.4 m3 net recipe demand. Guard unit tests passed 8/8; focused golden-chain PostgreSQL tests passed 1 suite / 7 tests.

Closeout batch gates: PostgreSQL 67 suites / 621 tests; backend mocks 54 suites / 1,013 tests; lint guards; frontend CI 31 suites / 128 tests; i18n check; parity 35 namespaces / 1,283 English keys; production build; Pixel 7 route sweep 36/36 all passed. The unprivileged browser launch was blocked with `spawn EPERM`, then the local browser runner completed the 36-route sweep. The temporary PostgreSQL container and generated credentials were removed.

Phase exit status remains open: full tender-to-warranty journey and browser flow need missing Spec 28 and approved commercial inputs; Phase 7 font/Lighthouse, Phase 8 restored-copy parity, Phase 10 Arabic PDF/native review, and Phase 11 seeded reconciliation defect coverage, restored-copy report, independent review, rollout rollback, and UAT remain outstanding. Pilot smoke and backup/restore rehearsal remain unrun because the scripts read prohibited secret files. Production stays NO-GO.
## 2026-10-14 - Phase 11 seeded reconciliation defect cases

Added real-PG regressions for two seeded reconciliation defects: payment allocations above the payment total and client invoice allocations crossing project boundaries. Each check reported one violation, and the test rolled back its seed data. Updated `GO_NOGO.md` with the current 68-suite / 623-test PG total and this new scoped evidence. A complete per-invariant defect matrix and restored-real-data clean report remain open.

Batch gates PASS: fresh Docker PostgreSQL 16, all 126 migrations; real PG 68 suites / 623 tests; backend mocks 54 suites / 1,013 tests; lint guards; frontend 31 suites / 128 tests; i18n check; parity 35 namespaces / 1,283 keys; production build; Pixel 7 route sweep 36/36.
## 2026-10-14 - Phase 11 reconciliation seeded-defect expansion

Expanded defect coverage to six checks: payment amount, invoice balance, cross-project client allocation, retention balance, advance balance, and stock ledger/projection. Tests compare violation-count deltas against their baseline because the rest of the full PG suite leaves known unrelated reconciliation residue. Fresh disposable PostgreSQL full suite passed 68 suites / 627 tests. Other batch gates remain PASS: backend mocks 54/1,013; guards; frontend 31/128; i18n check/parity; build; and mobile route sweep 36/36. Restored real-data reconciliation is still not available.
## 2026-10-14 - clean seeded-demo reconciliation baseline

Fresh disposable Docker PostgreSQL 16: all 126 migrations applied; golden demo fixture seeded (96 units, EGP 504,000 C35 BOQ, 122.4 m3 net demand); read-only reconciliation returned 0 violations across all 16 checks; data-cleaning report returned []. The exact container and process-only generated credentials were removed. This verifies the clean demo baseline only; restored pilot/real-data reconciliation remains open and the GO criterion stays NO-GO.
## 2026-10-14 - Phase 11 reconciliation matrix test coverage

Expanded seeded-defect PG coverage to 14 test cases that exercise 15/16 reconciliation checks; owned-sequence drift remains covered by a unit test because rewinding a live DB sequence cannot be rolled back safely. Defect cases compare each check's violation delta and run in rollback-only transactions. Fresh full PG gate passed 68 suites / 635 tests after all 126 migrations. Other batch gates passed: backend 54/1,013; lint guards; frontend 31/128; i18n check/parity 35 namespaces / 1,283 keys; build; Pixel 7 route sweep 36/36. Real-data restored-copy gate remains open.
## 2026-10-14 - synthetic golden-demo restore rehearsal

Fresh disposable PostgreSQL 16: 126 migrations and the golden seed; custom-format dump restored to a second empty DB. Source/restore counts matched (96 units, 1 BOQ item, 122.4000 m3 net demand). Restored reconciliation: 16 checks, 0 violations; data-cleaning report: []. The Docker container and process-only credentials were removed. This does not replace the pilot/real-data restore and rollback rehearsal, which remains open.
## 2026-10-14 - Phase 10 font and PDF renderer spike

Bundled IBM Plex Sans and IBM Plex Sans Arabic under OFL-1.1, added an offline same-origin browser font check, and completed a six-pair EN/AR PDFKit-versus-Chromium spike for invoices, payment certificates, and a multi-page WIR register. Rasterized PDFs were visually inspected; Arabic PDFKit shaping is broken in these samples, while Chromium renders connected RTL Arabic and mixed-direction identifiers. `docs/i18n/PDF_SPIKE.md` records evidence and selects Chromium. Updated the Arabic review pack, L8 spike checkbox, and CI catalog parity gate. Phase 10 remains incomplete pending production renderer integration, export call-site migration, CSV localization, remaining L0-L11 work, and native Arabic review.

Verification: font Playwright 1/1; screenshot baseline 32/32; full Playwright 74 passed / 86 skipped; frontend CI 31 suites / 128 tests; backend mock 54 suites / 1,013 tests; fresh Docker PG16 68 suites / 635 tests after 126 migrations; i18n check and parity 35 namespaces / 1,283 keys; build compiled. Production remains NO-GO.
## 2026-10-14 - R0/R1 pre-flight stop

`git status --short`: only untracked docs/CODEX_AUDIT_REPORT.md and docs/REVIEW_REPORT_2026-10-14.md initially; both preserved and unstaged. `git branch --show-current`: closeout/batch-a-to-6. `git log -5 --oneline`: HEAD 43754e5 (preceded by 2878fe7, 9689e52, 91d5281, 1a294c3).

`docker version` exited 1: client 28.3.2, context desktop-linux; engine output:

```text
error during connect: Get "http://%2F%2F.%2Fpipe%2FdockerDesktopLinuxEngine/v1.51/version": open //./pipe/dockerDesktopLinuxEngine: Access is denied.
```

Stopped as explicitly required; no workaround, escalation, container creation, migrations, baseline gates, remediation tests, implementation or ticket commits. Restore engine access for this session and resume pre-flight. Historical gate counts are not current verification. Root STATE.md records the blocker; docs/R0_R1_SCORECARD.md records all gates NOT RUN and tickets NOT STARTED. Only stop documentation was changed; R2 remains out of scope.

## 2026-10-14 - R0/R1 resumed pre-flight stop (current)

Owner authorized elevated Docker use only for erp-r01- throwaway containers on loopback ports. Branch confirmed closeout/batch-a-to-6; HEAD 43754e5. Earlier stop edits and untracked audit/review reports preserved. Elevated docker run --pull=never with postgres:16 and 127.0.0.1:55461 succeeded. Random credentials stayed in process environment. Probe erp-r01-preflight-20261014 and both attempts at erp-r01-baseline-20261014 were removed using their exact names with docker rm --force (exit 0). No containers from this run remain.

The first baseline attempt failed on Windows NODE_OPTIONS preload path parsing. Correcting that path exposed missing backend/node_modules/dotenv (MODULE_NOT_FOUND). No migrations ran. Independent backend command npm.cmd test -- --runInBand exited 1:

```text
'jest' is not recognized as an internal or external command,
operable program or batch file.
```

Test-Path returned False for backend/node_modules/.bin/jest.cmd, backend/node_modules/dotenv/package.json, backend/node_modules/pg/package.json, and frontend/node_modules/.bin/react-scripts.cmd. This fails the required baseline (54 suites / 1,013 tests); the request requires stopping before implementation. PG, guards, frontend CI, i18n and build were not run after this stop. R0 and R1 remain NOT STARTED; no ticket commits. No dependency installation, external calls, credential-file reads or edits occurred. Review report fully read in bounded UTF-8 chunks; finish plan inspection before implementation. Temporary credential-free dotenv suppression preload removed at stop.

Next action: restore local dependencies through an owner-approved offline source, or explicitly authorize registry access, then rerun complete pre-flight against a new erp-r01- PostgreSQL 16 container. Earlier Docker-denial stop is superseded; historical gate counts are not current verification. No product decisions arose. R2 remains out of scope. See docs/R0_R1_SCORECARD.md.

## 2026-10-14 - R0.10 proxy-addr remediation (Africa/Cairo)

Targeted command in backend: npm.cmd update proxy-addr --ignore-scripts --no-audit --no-fund; exit 0, changed 1 package. Lockfile scope comparison against HEAD: PASS, only node_modules/proxy-addr changed (2.0.7 -> 2.0.8), satisfying Express ~2.0.7. Direct dependencies forwarded 0.2.0 and ipaddr.js 1.9.1 unchanged; package.json unchanged. Lock diff contains version, resolved URL, integrity and upstream funding metadata only. No audit fix or other installation command ran.

npm.cmd audit --omit=dev: exit 0, found 0 vulnerabilities (0 critical). Advisory: https://github.com/advisories/GHSA-jqcg-44mw-7w3h; patched version 2.0.8, vulnerable IPv4-mapped IPv6 trust subnet matching. Offline reproducer loaded 2.0.7 source from the existing npm cache without installing or modifying the installed package: req.ip=198.51.100.99 (spoofed), assertion expected 203.0.113.7, exit 1. Same assertion with installed 2.0.8: req.ip=203.0.113.7, PASS, exit 0.

Exposure assessment (source inspection, not deployment or incident verification): server.js sets trust proxy using parseTrustProxy(process.env.TRUST_PROXY). security.js defaults to false; only true, false and non-negative hop counts are accepted, rejecting CIDR strings. docker-compose.yml fixes TRUST_PROXY to 1 for the backend; generate-staging-env.js also generates 1. Frontend nginx appends its immediate peer to X-Forwarded-For, and Compose publishes only frontend port 8090 on loopback, with no published backend port. Thus the checked-in default/Compose configuration does NOT use the subnet configuration required by this advisory, despite carrying the affected runtime package. No credential configuration was read; actual deployed settings and historical exploitation are unverified. TRUST_PROXY=true or exposing the backend directly while trusting one hop can independently allow spoofing; those configurations were not changed in this narrowly scoped ticket.

Added three tests in backend/src/scripts/__tests__/security.test.js using real Express req.ip/req.ips getters: nearest client behind one trusted hop (spoofed earlier entry ignored), no-proxy forwarded spoof retaining the same rate-limit key and returning 429 on the second request, and the advisory subnet regression.

Verification command outputs:
- npm.cmd test -- --runInBand src/scripts/__tests__/security.test.js: PASS, 1 suite / 10 tests.
- npm.cmd test -- --runInBand: PASS, 54 suites / 1,016 tests (+3 tests from baseline 1,013).
- npm.cmd run migrate: PASS, 126 applied / 0 already applied on fresh erp_r01_r010_test.
- TEST_PG=1 npm.cmd run test:pg: PASS, 68 suites / 635 tests.
- git diff --check: PASS.

PG gate used only new volume-free erp-r01-r010-20261014, cached postgres:16 with --pull=never, loopback 127.0.0.1:55461. Random database/JWT credentials stayed in process environment; dotenv config was suppressed with a credential-free temporary preload. Exact container removed in finally; no production database, secrets files or other Docker resources accessed. Existing stopped-run documentation and untracked audit/review reports were preserved. R0.1-R0.9 and R1 remain unimplemented; this verifies R0.10 only. Commit message: R0.10: patch proxy-addr and verify trusted proxy IP handling.

## 2026-10-14 - R0.1 environment-only launcher credentials

Resolved earlier Docker/dependency stop headings are explicitly marked superseded 2026-10-14. Owner confirms npm ci completed; elevated Docker access is authorized for erp-r01- throwaway containers only. R0.1 is active/completed as recorded below; previous stop evidence remains historical.

Reference discovery: rg searched launcher names across repository files, excluding audit/review reports, node_modules and logs. No launcher consumers found; docs/legacy/README.md explicitly marks legacy smoke scripts superseded by Jest/Playwright. Preserved all five scripts and removed their DB_PASSWORD assignments, including both legacy runner overrides and start_backend.ps1's empty override; values now inherit from the calling environment. No launcher was executed.

Reproduction: npm.cmd test -- --runInBand src/scripts/__tests__/script-passwords.test.js failed 1 suite / 5 tests before edits, with Received true for password overrides in every named script; no credential values appeared in output. After fix, focused launcher/guard suites PASS, 2 suites / 13 tests. New lint guard uses git ls-files for tracked .bat/.cmd/.ps1/.sh scripts and rejects literal password assignments at a zero baseline, including with --update. Diagnostics print filenames/counts only. Fixture coverage includes shell, batch and PowerShell forms, process references, generated expressions and empty values. One initial new guard test rejected a generated expression; corrected the classification, then reran both suites green. npm.cmd run lint:guards: lint-guards: ok.

Owner must rotate the historical exposed credential wherever it was used; see the single rotation line in root STATE.md.
Scope: start_backend.bat, orchestrator.bat, launch_backend.ps1, docs/legacy/run_tests.ps1, start_backend.ps1, backend/src/scripts/lint-guards.js, new backend/src/scripts/__tests__/script-passwords.test.js, and closeout documentation. No migrations or runtime endpoint behavior changed. Full R0 exit gates remain due at batch exit. Commit message: R0.1: inherit launcher passwords and reject script literals.

## 2026-10-14 - R0.2 GET route SQL and dispatch repairs

Before: fresh throwaway PG16, 126 migrations; npm.cmd run test:pg -- src/scripts/__tests__/get-routes.pg.test.js failed all seven confirmed endpoint cases (HTTP 500). Generic enumeration initially needed support for a root-mounted nested router; corrected fixture enumeration. First broader sweep then found 448 unique GET routes / 8 server failures: reservation ambiguity, invalid fixture dates, and v1 materials recipes/requirements, invoices retention and document search shadowed by record routes. Date inputs were corrected to 2026-10-14; the real additional failures were fixed in this ticket, with no allow-list.

Fixes: warehouse detail GET registered after named collections; warehouse reservation filters qualified with sr; missing calibration assets join added; MIR supplier fields use name_en/name_ar while preserving supplier_name; quantities filters qualified with qm; expense/maintenance filters qualified; v1 family registration puts literal paths before parameter paths, preserving relative order within each specificity group.

After: same PG suite PASS, 1 suite / 8 tests; seven confirmed endpoints each HTTP 200; generic owner sweep 448 GET routes / 0 server failures, using seeded project_id, status=active and limit=5. Record paths use a deliberately absent numeric record id; external/MCP authorization responses may be 4xx, so this sweep demonstrates no server errors rather than successful domain workflows. No exceptions or allow-list. Focused existing external-api/procurement/location-quantity mocks PASS, 3 suites / 71 tests. npm.cmd run lint:guards: lint-guards: ok; git diff --check PASS. Container erp-r01-remediation-20261014 removed (exit 0); database/JWT credentials stayed in process env, dotenv suppressed. No external adapters called.

Modified: warehouses.js, qhse.js, quantities.js, expenses.js, maintenance.js, v1.js; new get-routes.pg.test.js. No migration. Full R0 batch gates remain due. Commit message: R0.2: repair GET queries and literal route dispatch.

## 2026-10-14 - R0.3 typed unknown API route responses

Reproduction: npm.cmd test -- --runInBand src/scripts/__tests__/api-not-found.test.js failed 3/3 cases: GET/POST/DELETE unknown API routes returned text/html instead of application/json. Fix: final /api fallback after registered routers returns HTTP 404, success=false, error_code=api_route_not_found, error_key=errors.apiRouteNotFound, empty error_params and request_id. Existing v1 router keeps its own contract. Added paired EN/AR catalog keys only for this new response; no deferred localization program started.

After: same test PASS 3/3; combined unknown-route/typed-route/external-api focused suites PASS, 3 suites / 53 tests. Test explicitly mocks dotenv and database. Frontend i18n:parity and i18n:check PASS. No DB migration or external calls; full batch gates remain due. Changed server.js, two errors catalogs; new api-not-found.test.js. Commit message: R0.3: return typed JSON for unknown API routes.

## 2026-10-14 - R0.4 policy-based media access

Before: corrected media-role-matrix.pg.test.js against committed pre-fix media source on fresh throwaway PG16 failed 1/1 test: 48 roles / 11 mismatches, including document_controller and site_engineer. Initial oracle classified four canonical external aliases incorrectly; corrected external classification using migration 0031's external block, then reran pre-fix evidence. After: same corrected PG matrix PASS, 48 roles / 0 mismatches; one linked draft document per role, expected internal access derived from seeded docs.view/wildcard grants. Existing media/client/consultant focused mocks PASS, 3 suites / 29 tests.

Fix: all non-external roles reach docs/site policy evaluation on the linked project; removed INTERNAL_ROLES gate. Canonical external role names from migration 0031 retain portal restrictions instead of receiving generic internal access. The legacy external assignment/approval/confidentiality behavior is preserved. Canonical external aliases without implemented portal-resolution branches continue to deny others' internal files; this ticket does not broaden their portal behavior. Uploaded-file owner fast path and preview scoping remain intact.

Changed mediaAccess.js; added media-role-matrix.pg.test.js. Fresh volume-free erp-r01-remediation-20261014 containers were removed after every before/after run; all 126 migrations applied. No secrets files/external adapters used; random credentials stayed in process env. Commit message: R0.4: authorize internal media through project policy.

## 2026-10-14 - R0.5 distinguish authentication outages

Before: npm.cmd test -- --runInBand src/scripts/__tests__/auth-infrastructure.test.js failed 3 pool outage/timeout cases (expected 503, received 401), while malformed/expired JWT 401 checks passed. Fix: JWT validation errors remain 401; failures outside JWT validation return typed authentication_unavailable 503 with Retry-After=5, empty error_params and paired errors.authenticationUnavailable key. Raw infrastructure messages are not exposed. Existing account/revocation and preview checks unchanged.

After: same suite passes all 5 cases; combined infrastructure/tokens/permission-isolation suites PASS, 3 suites / 368 tests. Frontend i18n:check PASS, parity PASS 35 namespaces / 1,285 English keys. Changed auth.js and two errors catalogs; new auth-infrastructure.test.js. Full R0 exit gates remain due. Commit message: R0.5: return retryable 503 for authentication infrastructure failures.

## 2026-10-14 - R0.6 block 6to4 SSRF and require JWT expiration

Before: tokens/external-api focused suites failed 2 regressions: resolveWebhookTarget accepted 2002:7f00:1::1; correctly signed typed session JWT without exp did not throw. Commands: npm.cmd test -- --runInBand src/scripts/__tests__/tokens.test.js src/scripts/__tests__/external-api.test.js; 2 failed / 52 passed tests.

Fix: block all 2002::/16, including public IPv4 embeddings, in the webhook address guard. Require a finite exp claim after signature verification, using JsonWebTokenError so R0.5 still maps JWT failures to 401. After: same regressions pass; tokens/external-api/auth-infrastructure suites PASS, 3 suites / 59 tests. No external DNS/HTTP performed; webhook lookup tests use stubs.

Reported unchanged risk: webhookService.js still derives its encryption master from WEBHOOK_ENCRYPTION_KEY || JWT_SECRET. If the dedicated encryption key is absent, JWT-secret rotation can orphan previously encrypted webhook secrets. No key value was read, no credentials rotated, and fallback behavior was not changed. Changed webhookService.js, tokens.js and their two existing test files. Commit message: R0.6: block 6to4 webhooks and require JWT expiration.

## 2026-10-14 - R0.7 remove unused frontend dependencies

Proof: rg -n '(axios|date-fns|recharts)' frontend/src frontend/e2e frontend/scripts --glob '*.{js,jsx,ts,tsx}' returned no matches (exit 1). Temporary R0.7 dependency declaration script failed before removal (axios still declared), then PASS after removal; backend bcrypt retained. npm.cmd uninstall axios date-fns recharts --offline --ignore-scripts --no-audit --no-fund: exit 0; manifest removes exactly those three declarations and frontend lock diff contains 347 deletions, no additions. No registry calls. npm reified optional local packages (35 added / 34 removed); initial frontend gate could not start because optional canvas lacked its native binary. Removed only the incomplete frontend/node_modules/canvas artifact after verifying the exact path remained inside this workspace, leaving its lock declaration intact; no native build or other installation was attempted.

Verification after environment correction: npm.cmd run test:ci PASS, 31 suites / 128 tests; CI=true npm.cmd run build PASS, Compiled successfully, exit 0. Changed only frontend/package.json and frontend/package-lock.json plus closeout records. Commit message: R0.7: remove unused axios date-fns and recharts dependencies.

## 2026-10-14 - R0.8 React AuthContext replaces Redux

Before: temporary Redux declaration/import regression failed (@reduxjs/toolkit remains declared). Fix: React AuthProvider/useAuth under store/ follows LocaleContext's provider pattern; exposes user, isAuthenticated, loading, error and former setUser/setLoading/setError/logout transitions. Initializes user from existing authService storage. Login keeps authService.setSession/token/user keys and navigation; Sidebar logout clears the existing session/preview through authService and resets context. Role, project scope and permission payload remain unchanged.

Scope: index.js, Login.js, Sidebar.js, store/ (new AuthContext.js, replacement index, deleted authSlice), Layout.test.js, Shell.i18n.test.js, new Sidebar.test.js, frontend dependency manifest/lock only. Removed @reduxjs/toolkit and react-redux via npm.cmd uninstall --package-lock-only --offline --ignore-scripts --no-audit --no-fund; no registry calls. Source search for react-redux/@reduxjs/toolkit/authSlice returned no matches; same temporary removal check PASS.

After: frontend test:ci PASS, 32 suites / 131 tests (+3 focused persisted-user/grants/logout/state checks). CI=true production build PASS, Compiled successfully, exit 0. Playwright e2e/shell.spec.js + e2e/locale.spec.js: 16 passed / 8 skipped, desktop/mobile; includes login, locale switches, refresh, logout/login persistence. The eight skips are existing duplicated viewport cases; no new skips. No deferred localization/accessibility work started. Commit message: R0.8: replace Redux auth slice with React context.

## 2026-10-14 - R0.9 docs truth and R0 exit gate

Reproduction: temporary R0.9 doc/pointer/decision check failed because docs/STATE.md had 114 lines rather than a three-line pointer. After: same check PASS. Root STATE.md now has a current authority section plus Archived history preserving the complete former root/docs state contents; no history content deleted. Docker/dependency stops marked superseded 2026-10-14. Current source command lists 0062, 0063, 0064; 0030 present=False; highest/next corrected to 0064/0065. docs/MIGRATIONS.md and IMPLEMENTATION_STATUS.md stale current claims corrected without rewriting their history. DECISIONS records signed-contract start/tender deferral, Redux removal, single STATE and localization/accessibility REV-019/020 L5-L11/R6 deferral. Phase 9 and GOLDEN_VALUES start at contract; Phase 10 deferral explicit. AGENTS.md already agrees; unchanged. Plan checkboxes ticked: none (no whole-phase acceptance inferred).

Full R0 gates: backend npm.cmd test -- --runInBand PASS 57 suites / 1,034 tests; TEST_PG=1 npm.cmd run test:pg PASS 70 suites / 644 tests after all 126 migrations on fresh throwaway PG16; lint:guards PASS; frontend test:ci PASS 32 suites / 131 tests; i18n:check PASS; parity PASS 35 namespaces / 1,285 keys; CI=true production build PASS. Counts exceed requested/review baseline by added regressions (mock +21, PG +9, frontend +3). Pre-change six-gate baseline was interrupted by superseded environment stops, so comparator counts are explicitly request/review counts, not a claim of unrun output.

First full PG exit run failed one MCP test because /777/ matched an invoice-number timestamp substring while the amount key was correctly redacted. Explained fixture issue: assertion now matches complete serialized monetary scalar values, retaining amount-key checks; summaries may be truncated JSON. Fresh full rerun PASS 70/644. This test-only repair does not weaken monetary redaction or alter runtime behavior. Exact erp-r01-remediation-20261014 container removed after each run. No secrets files or external adapters used.

R0 scorecard in docs/R0_R1_SCORECARD.md; R1 not yet implemented. Continue with R1.1 inventory-only commit before policy/handler edits. Commit message: R0.9: consolidate state and record verified closeout decisions.

## 2026-10-14 - R1.1 reject project identity conflicts and authorize moves

Required inventory-only commit made first: 940c41e, docs/R1_PROJECT_ID_INVENTORY.md only. Source census: 88 Joi project-id substring declarations / 29 files, including two query-only schemas, current_project_id asset placement and nested company-only batch items. Manual shared-schema/factory tracing refined the inventory to 91 mutation entries (generated issue/return/adjustment POST/PUT pairs and shared PR update schema); no declaration was omitted.

Reproduction before implementation: five valid expense/invoice/legal/payment/BOQ section calls with scoped query A and body B returned 201 and SELECT found one foreign-project row per case. Initial generic sweep returned 86/86 responses without required project_id_mismatch. Five unit source-conflict cases did not throw; equivalent sources already passed. Fixture setup initially used an invalid clients column and was corrected before reproducing the defect.

Fix: collect params/query/body snake/camel ids and asset current_project_id, reject distinct supplied ids with typed project_id_mismatch 400 before record SQL, preserve existing project_id_invalid code. Child record params.id is not treated as a second project id when the path names :projectId. req.policy now exposes authorized identity and source identity; a shared helper replaces all direct value.project_id reads in route files and normalizes validated project-bearing payloads before delegated engines/dynamic updates. Strict-zero direct-project-id lint cannot be baselined with --update. No baseline entries added.

Record moves require both source and destination grants; moving to unassigned/company data requires company-wide destination authority. Asset placement now resolves its original current_project_id, preventing destination-only users from moving another project's asset. Existing pre-authenticated v1/MCP chains use the same authorizer. Company-wide seats come exclusively from existing policy rows, not invented role lists.

After: five cases return typed 400 and SELECT confirms zero inserted rows; refined inventory sweep 91 handlers / 0 failures. Single-source scoped/owner calls succeed. HSE moves denied without destination grant (SELECT source unchanged), allowed with both grants and owner company-wide; asset destination-only move denied, owner move succeeds. Focused PG 9 tests, plus full R1.1 PG gate PASS 71 suites / 653 tests; only explicitly pending R1.2 reproduction excluded from that run. Full mock gate passed 58 suites / 1,042 before final additional unit case; final project/policy/helper focused checks passed 13 tests, and full R1 exit mock rerun remains due. Guards PASS; paired EN/AR checks PASS, 35 namespaces / 1,287 keys.

Explained corrections before green: duplicate imports from the temporary refactoring script were consolidated (all route syntax checks pass); a changed validation code was restored to project_id_invalid; child site-report ids were excluded from project identity collection. No unexplained failing gate is waived. Every PG run used fresh erp-r01- throwaway PG16, all 126 migrations and exact container removal; no credential files/externals used. No migration. R1.2 aggregates/discovery remain pending. Commit message: R1.1: enforce canonical project identity and both-project writes.

## 2026-10-14 - R1.2 scoped aggregates and final R0/R1 exit

Before: aggregate-scope.pg.test.js reproduced scoped finance totals 100/22/8 instead of own-project 10/2/1; discovery compared 237 parameterless mounted GETs and found 28 byte-identical nonempty responses, including financial/dashboard/HSE leaks. Owner pre-fix snapshots were retained outside tracked source. Fixtures use golden seed plus two known-total projects; no credentials are in snapshots. Final inventory also includes the direct health GET, bringing the census to 238.

Fix: request-local AsyncLocalStorage query context for authorized project GET/HEAD reads, using actual policy company-wide status/project IDs. A cached public-schema inventory selects project-bearing relations; filtered SQL CTEs restrict base records before sums/counts/nested joins. Parent-linked inventory, supplier, employee and journal records are scoped through their project relationships. Shared reference catalogs stay global; company-wide unfiltered SQL passes through unchanged. Explicit project query filters narrow owner reads and reject out-of-scope IDs for scoped users. PostgreSQL query-config objects are also handled, including separate prepared-statement names. Existing organization modules retain their established policy. v1 delivery/GRN readers now resolve their project through the purchase order rather than a nonexistent column. No migration.

After: focused real-PG 3/3 cases PASS; 238 GETs, 16 documented identical reference/zero payloads, zero unexplained bodies, zero server errors. The allowlist documents seven shared catalogs and nine zero-business-value responses and rejects nonzero numeric business values for zero exceptions. Finance 10/2/1, projects=1, portfolio budget=1000, HSE incidents=1, retention=3 all PASS; explicit own-project filter matches and foreign query returns 403. Eight owner target snapshots match pre-fix baseline after normalizing only timestamp-generated fixture codes. Query-scope unit tests 5/5 PASS.

Explained corrections: CTE-shadowed relations lose PostgreSQL primary-key functional-dependency inference, so forecast/version and procurement grouping now lists selected keys explicitly. Initial procurement fixture had no PO lines, making an empty spend aggregate identical; known-rate lines now prove actual scoped spend. Legacy GET commitment synchronization still writes and allocates a global document number (R3); only its private numbering COUNT is exempt, while driving project records and returned aggregates are filtered. One agent unit SQL stub cannot execute schema CTEs, so it isolates this query context; real-PG route discovery, policy/agent/MCP suites and separate query-scope tests exercise actual behavior. No failing runtime gate was waived.

Final gates, current command output: npm.cmd test -- --runInBand PASS 59 suites / 1,048 tests; TEST_PG=1 npm.cmd run test:pg PASS 72 suites / 656 tests; npm.cmd run lint:guards PASS lint-guards: ok. Initial sandbox mock/guard rerun blocked spawnSync git with EPERM; elevated local rerun passed. Frontend npm.cmd run test:ci PASS 32 suites / 131 tests; npm.cmd run i18n:check PASS; i18n parity PASS 35 namespaces / 1,287 keys; CI=true npm.cmd run build PASS, exit 0. Earlier focused Playwright login/shell/locale remains 16 passed / 8 existing skips; no frontend edits since then. git diff --check PASS.

Fresh reconciliation: authorized erp-r01-remediation-20261014 PG16 bound only to 127.0.0.1:55461, --pull=never; npm.cmd run migrate completed 126 applied / 0 already applied; npm.cmd run seed:golden-demo succeeded. RECONCILIATION_BACKUP_CONFIRMED=true node src/scripts/reconcile-database.js exit 0: all 16 [OK] checks reported 0 discrepancies, including allocation/project boundaries, stock/cost/journal/PO/workflow and sequences. Container removed in finally. This synthetic fresh-seed evidence does not establish restored-real-data readiness.

R0/R1 implementation complete; final scorecard overwritten in docs/R0_R1_SCORECARD.md, root STATE current section updated while archives remain. No new plan checkbox ticks, no R2 work, deployment/push/PR/external adapters or history rewrite. User audit/review files remain untouched and untracked. Production remains NO-GO for the independent deferred findings and human finance/UAT decisions. Commit subject: R1.2: scope aggregate reads before calculating project totals.

## 2026-10-14 - R2.0 UI/API project identity sanity

Pre-flight fresh erp-r02-remediation-20261014 PG16 loopback 55462: 126 migrations applied, backend mock PASS 59 suites / 1,048 tests, lint-guards: ok; exact container removed. Static frontend scan 69 production JS/JSX files / 360 fetch-wrapper expressions / 39 inline project-bearing mutations / zero duplicate query-body write candidates. Inspected indirect URL/body variables, workbench request/run/send wrappers and URLSearchParams builders; no clear bug or owner ambiguity found in requested scope, so no frontend change/test/dependency. docs/R2_UI_PROJECT_ID_SCAN.md holds file/call/verdict list. Commit 855b648; next R2.1 inventory-only commit. No secrets, externals or R3 work.

## 2026-10-14 - R2.1 live mutation audit inventory

Inventory-only commit 35a6bb9: docs/R2_AUDIT_INVENTORY.md only; no runtime fix or enforcement staged. Live Express stack enumerated 601 unique non-GET/non-HEAD endpoints including normalized v1 aliases/factory handlers; all 601 source handlers located. AST service tracing plus manual wrapper/client checks classifies 238 audited-in-transaction, 165 delegates to auditing service, 7 incomplete/non-atomic, 185 not audited (including conditional omissions), 6 justified exemptions. Completeness check PASS 601 live keys / 601 document rows / zero missing sources. Initial document check exposed three route parameter alternations whose pipe characters broke Markdown columns; encoded as &#124;, rerun PASS. EOF formatting corrected before commit. These are source classifications, not happy-path/rollback evidence; runtime reproduction remains due in R2.2/family tests. Convention studied: auditedTransaction/activity/policy/finance audit helpers and invoices/commercial/finance-ledger/procurement/workflow client binding; before/after goes into existing audit_events, no schema change needed. Additional gaps beyond Appendix C are explicitly retained in inventory. Temporary source tracer/check/PG runners are credential-free under TEMP erp-r02-*; no listening server, database mutation or external request from inventory tool. Next R2.2 enforcement before any family fix; R3 not started.

- R2.2 DONE (89ec15f): mutation-without-audit guard (now zero baseline), registry PG test, throwaway-PG helper.
- R2.3 fixes DONE for every endpoint the inventory classed unaudited (see docs/R2_SCORECARD.md for commits). NOT DONE: runtime fixtures for 323 audited/delegate endpoints; 4 audited-not-in-transaction endpoints.
- R2.4 gates run (interim): all green except the pre-existing time-of-day failure `event-integrity` (see scorecard). R2 not closed.

## 2026-10-15 - R2b resume Docker stop

Pre-flight HEAD 94b9815 on closeout/batch-a-to-6; preserved existing unstaged STATE.md and excluded untracked reports. Tracked PG baseline exited 1 before migration/test execution: Docker Desktop engine pipe access denied. No container created; exact-name cleanup also denied. No implementation or new commit. Prior counts, not rerun: 276/601 verified, 319 pending, 6 exempt. Labour-payment protection, QHSE consolidation and remaining fixtures pending; R3 not started. Restore authorized Docker engine access and rerun baseline before failing-first work. All current gates NOT RUN. See STATE.md for exact blocker/next action.

## 2026-10-15 - R2b.3 labour-payment deletion protection

Owner-authorized elevated docker version succeeded (server 28.3.2), superseding the Docker stop. Current tracked PG baseline PASS 74/1,223, 126 migrations, erp-r02-gate-20261015021031 removed. R2b.3 typed 409 protects costed or durable queued/posted labour payments, central cost reader, project record scope, paired error keys. Unposted hard deletes keep before snapshots; registry uses a legacy unposted payment. Initial regression 7 failed / 2 passed (including one scoped fixture missing its explicit permission); fixed and final focused runs 2 suites / 32 tests PASS. Guards unchanged PASS; mock 60/1,056 PASS; i18n 35/1,288 PASS. Full batch gates pending, 276/601 verified / 319 pending / 6 exempt. Next QHSE duplicates, then audit families. No R3.

## 2026-10-15 - R2b.4 QHSE duplicate PUT removal

Removed second unreachable PUT /ncrs/:id and /quality-tests/:id, preserving first handlers and audited transactions. Survivor test before: 2 duplicate-registration failures / 2 behavior passes. After removal, survivor + QHSE registry PASS 2 suites / 53 tests, 126 migrations, exact container removed. Unique registrations, before/after audit attribution, attachments, unsupported-field rejection and closed NCR protection verified. No new fields exposed. Coverage 276/601 / pending 319 / exempt 6 unchanged. Next finance-ledger/v1 audit fixtures; R3 gated.

## 2026-10-15 - R2b.5 finance-ledger/v1 audit fixtures and baseline-count stop

Added 30 finance-ledger/v1 registry fixtures; pending 319 -> 289, accumulated verification 306/601 (304 audit+rollback, 2 historical audit-only sweeps), 6 exempt. Valid-fixture reproduction: 2 valuation rollback failures / 59 passes; invoices, counters and lines committed when audit failed. Smallest fix wraps valuation create and its existing audit in one route transaction; fixed focused PASS 1 suite / 61 tests. AP review fixture corrected to include required project-owned PO; maker/checker prerequisites retain independent actors. No runtime policy or AP change in this slice.

Checkpoint mock PASS 60/1,054, below requested 60/1,056+ floor: two removed QHSE duplicate registrations previously generated two permission-isolation test cases. No mock failures; floor not declared met. Baseline-mismatch stop applies; finish current ticket and record running gate results, then stop. Next add independent mock uniqueness regressions or obtain explicit acceptance of count adjustment before inventory/warehouses. Frontend PASS 32/131, build PASS, guards PASS unchanged, i18n PASS 35/1,288. Fresh golden seed/reconcile PASS 16/16, zero violations, 126 migrations; exact container erp-r02-gate-20261015022249 removed. Full PG gate pending. R2 exit incomplete; R3 not started, R4 excluded.

FINAL R2b.5 checkpoint: full PG rerun PASS 76 suites / 1,296 tests (+2 suites/+73 tests vs 74/1,223 baseline: labour +9, QHSE +4, registry +60). 126 migrations, erp-r02-gate-20261015022512 removed, exit 0; all 306 registry fixtures exercised. Fresh golden already PASS 16/16; frontend/build/i18n/guards PASS. Mock remains 60/1,054 all passing, requested 1,056+ numerical floor NOT met because two unreachable registrations were removed. No floor/guard loosened and no next ticket started. Stop, preserve exact next action in STATE, R3 not started. R2b.5 ready to commit.

## 2026-10-15 - Session 4 R2b.6 mock uniqueness regressions

Preserved unstaged STATE/log; pre-flight HEAD 540af40 and requested branch, excluded reports untracked/unstaged. Owner accepted the explained two-test count reduction, superseding that stop. Added independent mock QHSE PUT uniqueness assertions for both removed duplicates. In-memory duplicate negative controls fail the assertion as expected; current source passes. No dead route restored or committed work redone. Elevated mock PASS 60 suites / 1,056 tests (+2 vs accepted baseline). Elevated Docker available; current PG baseline running. Registry 306/601 / pending 289 / exempt 6 unchanged; next inventory/warehouses. No R3.

## 2026-10-15 - R2b.7 inventory/warehouse atomic audits

47 new fixtures: registry success/rollback plus existing inventory integration suites PASS 4/126. Verified 306 -> 353/601, pending 289 -> 242, exempt 6. Failing-first 32 rollback failures / 63 passes; xmin scan could not detect two pure hard-delete losses. Added exact before/after row counts; unchanged handlers now 34 rollback failures / 61 passes. Existing auditedTransaction now binds lots, conversion create/update/delete, and document create/line replacement/post/void to activity audit. Warehouse handlers already pass; no runtime change there. Hard deletes and posted-return immutability retained. Guard PASS unchanged. Full baseline PASS 76/1,296; full end-of-batch gates pending. Next projects/setup/site; R3 gated.

## 2026-10-15 - R2b.8 projects/setup/site coverage

Added 25 fixtures, verified 353 -> 378/601 (376 rollback-verified + 2 historical audit-only sweeps), pending 242 -> 217, exemptions 6. Before: 21 failed / 84 passed (20 setup rollback leaks incl. 6 hard-delete cases; one instruction transition always returned 500). Isolated transition before: 1 failed / 2 passed. Required auditedTransaction result callback was missing, throwing after the inner audit and rolling back. Fixed callback and bound all setup service writes/activity audits to existing auditedTransaction. Existing lifecycle/business rules and hard deletes retained. After projects registry + setup integrations PASS 2/114; exact container removed, 126 migrations. Mock 60/1,056, frontend 32/131, i18n 35/1,288, build, guards PASS. Final full PG and fresh golden running before ticket commit. Context checkpoint after this ticket; next commercial/docs/organizations/invoices/rest. R3/R4 not started.

FINAL session 4 gates: PG PASS 76 suites / 1,440 tests (+144 vs 76/1,296 from 72 new fixtures x audit+rollback), all 378 registry endpoints rechecked with stronger hard-delete detection (376 rollback + 2 historical audit-only sweeps); 126 migrations, erp-r02-gate-20261015024123 removed, exit 0. Mock 60/1,056, frontend 32/131, i18n 35/1,288, unchanged guards, CI build, fresh golden 16/16 all PASS. Final git diff --check PASS. Context checkpoint after R2b.8 commit, not a technical blocker. Remaining 217 endpoints unverified, none waived; R2 exit incomplete, no R3/R4. Next commercial/docs/organizations/invoices/rest in order. Both excluded reports remain untouched.

## 2026-10-15 - Session 5 R2b.9 commercial

Preserved inherited STATE/log edits, branch/HEAD bae3e39 verified; elevated Docker available. Added 41 commercial fixtures sharing immutable family prerequisites. BEFORE: 2 rollback failures / 115 passes (internal/v1 contract number allocated outside transaction). Minimal fix moves existing nextNumber onto transaction client; AFTER same family registry PASS 1 suite / 117 tests. Both exact containers removed; 126 migrations each. Verified 378 -> 419/601, pending 217 -> 176, exempt 6. Family gates only; full gates once at session end. Next docs/documents, organizations, invoices, consultant, handover, HSE/QHSE, rest. R3 gated.

## 2026-10-15 - R2b.10 document control

34 new verified document/control and related aliases; shared category/reference document/client setup; current family registry PASS 1/73, no runtime change needed. Verified 419 -> 453/601, pending 176 -> 142, exempt 6. Initial 1 alias happy failure / 74 passes; isolated 1 failure / 4 passes confirms client v1 acknowledgement hits canonical portal-only guard (403), not a missing audit. It remains pending, with explicit product question in STATE/scorecard; direct client acknowledgement succeeds and rolls back on audit failure. No guard bypass. Full gates at session end; next organizations/invoices.

## 2026-10-15 - R2b.11 organizations

16 organization fixtures with shared setup. Valid-fixture BEFORE 5 failed / 28 passed: create/make-primary bank writes commit inner transaction ahead of audit; organization team create incorrectly canonicalizes project to NULL, breaking create and deletion prerequisite. Minimal optional transaction-runner injection keeps standalone banking atomic and shares audited route q. Team policy override and stored-assignment project resolution enforce project scope. AFTER family registry PASS 1/33. Added policy scope/record mock regressions, not run until final gates. Verified 453 -> 469/601, pending 142 -> 126, exempt 6. Required/unique fixture fields corrected without runtime validation relaxation. Full gates at end; next invoices.

## 2026-10-15 - R2b.12 invoices and session-end gates

5 invoice fixtures PASS family registry 1/11 on existing production handlers; shared client/database CURRENT_DATE, fresh mutable invoices, existing invoice void behavior retained. Verified 469 -> 474/601, pending 126 -> 121, exempt 6. Session adds 96 endpoints (41 commercial, 34 documents, 16 organizations, 5 invoices). One pending route has explicit client v1 portal-boundary product question; 120 others unverified without fixtures. No new waiver. Current end-of-session mock PASS 60/1,059 (+3 scope regressions), frontend 32/131, i18n 35/1,288, guards unchanged, build PASS. Single full PG and golden gates running. Stop after ticket commit at requested context checkpoint; next consultant/handover/HSE/QHSE/rest, no R3.

FINAL session 5 full gates PASS: mock 60/1,059; real PG 76/1,632 (+192 = 96 new fixture success/rollback pairs), all 474 registry endpoints exercised (472 rollback + 2 historical audit-only exceptions); frontend 32/131; i18n 35/1,288; guards baseline unchanged; CI build; fresh golden 16/16 with zero violations. Full PG exact erp-r02-gate-20261015031327 removed, golden erp-r02-gate-20261015031357 removed; 126 migrations each. One full gate set at end, no initial full baseline rerun. Current R2 coverage 474/601, pending 121, exemptions 6; one pending product-boundary question, 120 missing fixtures, no waiver. Stop at requested context checkpoint after R2b.12 commit. No R3/R4 work.

## Session 6 R2b.13 - 2026-10-15

- Owner decision applied: client writes remain canonical-only. Two v1 aliases return 403 with the externalPortalAllowed message; no audit increase. Initial 2 assertion failures / 3 passes were a fixture-envelope mismatch (v1 wraps error.message); corrected assertions PASS 1 suite / 5 tests, erp-r02-gate-20261015032020 removed, 126 migrations. No permission widening.
- Added 11 consultant/observation/canonical-client-variation fixtures, sharing immutable actor setup and seeding fresh formal workflow targets. R2_ONLY=/consultant/|/v1/observations|/client-portal/variations/ through tracked r02-pg-gate.ps1: PASS 1 suite / 31 tests, 126 migrations, erp-r02-gate-20261015032105 removed, exit 0. No production fix required. Canonical client variation separately passes audit + rollback; acknowledgement rechecked above.
- Coverage 474 -> 485/601 (483 audit+rollback, 2 historical audit-only); pending 121 -> 108; exemptions 6 -> 8 with owner reason: client writes exposed only via /api/client-portal by design. No product question waiting. Full session gates pending; R2 incomplete, R3/R4 untouched. Next handover, HSE/QHSE, rest. Inherited STATE/log edits preserved; excluded reports unstaged.

## Session 6 R2b.14 - 2026-10-15

- Nine handover fixtures added; immutable controlled document shared, fresh mutable targets and distinct process projects prevent idempotent no-op coverage. Existing hard-delete behavior untouched.
- Command: R2_ONLY=/handover/ backend/scripts/r02-pg-gate.ps1 -Suite src/scripts/__tests__/mutation-audit.pg.test.js. PASS 1 suite / 25 tests (11 family routes including earlier fixtures, two boundary tests, registry census); 126 migrations; erp-r02-gate-20261015032220 removed; exit 0. No runtime omission/leak or production fix required.
- Coverage 485 -> 494/601 (492 audit+rollback, 2 historical audit-only), pending 108 -> 99, exemptions 8. Full session gates pending once at session end. Next HSE/QHSE; R3 gated, R4 untouched. No decisions waiting.

## Session 6 R2b.15 - HSE/QHSE evidence, 2026-10-15

- HSE adds seven fixtures. BEFORE unchanged handlers: 2 failed / 41 passed, only POST /api/hse/permits/:id/status: no audit row and successful HTTP 200 despite forced audit failure. erp-r02-gate-20261015032317 removed, 126 migrations. Smallest fix replaces the null event callback with an attributed permit activity event inside the existing auditedTransaction. AFTER identical R2_ONLY=/hse/ registry PASS 1 suite / 43 tests; erp-r02-gate-20261015032404 removed, exit 0.
- QHSE adds 13 fixtures (WIR lifecycle, NCR lifecycle/v1 aliases, calibration, certificates, punch). R2_ONLY=/qhse/|/v1/ncrs registry PASS 1 suite / 77 tests; erp-r02-gate-20261015032426 removed, 126 migrations, exit 0. No QHSE runtime fix needed.
- Coverage 494 -> 514/601 (512 audit+rollback, 2 historical audit-only), pending 99 -> 79, exemptions 8. Session total +40 verified; two blocked client aliases now explicitly exempt by owner design decision. No decisions waiting; old canonical-only product questions superseded. Remaining pending entries have no fixture and are NOT waived; R2 incomplete, R3 gated, R4 untouched.
- Session-end backend mock PASS 60/1,059 exit 0; frontend PASS 32/131 exit 0; i18n check/parity PASS 35 namespaces / 1,288 English keys; lint:guards PASS unchanged; CI build compiled successfully exit 0 (existing fs.F_OK deprecation). Initial summary pipelines returned shell exit 1 with all tests passing; explicit LASTEXITCODE capture reruns confirm both test processes exit 0, no test assertion failure. Changed JS syntax and git diff --check PASS. Full PostgreSQL and golden results pending; do not count unrun results.
- Full PostgreSQL: `powershell -NoProfile -ExecutionPolicy Bypass -File backend/scripts/r02-pg-gate.ps1 -All` PASS 76/76 suites, 1,714/1,714 tests; 126 migrations; erp-r02-gate-20261015033636 removed; exit 0. Registry census: 514 fixtures, 8 exemptions, 79 pending, 0 unregistered/stale/redundant. Golden was previously PASS 16/16; not rerun this session.

## Session 7 R2b.16 - report v1 aliases

- Added four mutation fixtures for v1 saved-view and scheduled-report create/delete aliases, reusing valid canonical setup for deletes. Removed these exact entries from pending; no route changes.
- `R2_ONLY=/v1/reports/(saved-views|scheduled) powershell -NoProfile -ExecutionPolicy Bypass -File backend/scripts/r02-pg-gate.ps1 -Suite src/scripts/__tests__/mutation-audit.pg.test.js`: PASS 1 suite / 11 tests; 126 migrations; erp-r02-gate-20261015034107 removed; exit 0.
- Registry now 518/601 verified (516 audit+rollback, 2 historical audit-only), 75 pending, 8 exempt; 0 unregistered/stale/redundant. Full gates are not rerun after this slice. R3 remains gated.

## Session 7 R2b.17 - action audit fixtures

- Added six mutation fixtures: canonical action comment plus v1 create, acknowledge, comment, complete, and delegate. Removed only these exact entries from pending; no route changes.
- `R2_ONLY=/actions` through `backend/scripts/r02-pg-gate.ps1 -Suite src/scripts/__tests__/mutation-audit.pg.test.js`: PASS 1 suite / 27 tests; 126 migrations; erp-r02-gate-20261015034249 removed; exit 0.
- Registry now 524/601 verified (522 audit+rollback, 2 historical audit-only), 69 pending, 8 exempt; 0 unregistered/stale/redundant. Full gates are not rerun after this slice. R3 remains gated.

## 2026-10-15 — Session 8 R2b.18 suppliers

Added six supplier mutation fixtures and removed only their exact pending entries. BEFORE correction, family-only PG registry reported 2 failed / 11 passed: restore reused the supplier already soft-deleted by the delete case. Changed the fixture builder to create fresh mutable suppliers per operation. AFTER: `R2_ONLY=/suppliers/ powershell -NoProfile -ExecutionPolicy Bypass -File backend/scripts/r02-pg-gate.ps1 -Suite src/scripts/__tests__/mutation-audit.pg.test.js -Filter '^(FAIL|PASS) |Test Suites:|Tests:|^\\s+● |^\\s+R2 '`: PASS 1 suite / 13 tests; 126 migrations; erp-r02-gate-20261015035032 removed; exit 0. All route mutations produced an audit row and rollback left no table-count/xmin leaks. Census: 530 fixtures, 8 exemptions, 63 pending, no unregistered/stale/redundant. First default Docker attempt was denied engine access; approved elevated local retry passed. R2 gates remain pending until the shrinking list reaches zero or has substantive documented reasons; no R3 yet.

## 2026-10-15 — Session 8 R2b.19 assets

Added five asset mutation fixtures and removed only those five exact pending entries. BEFORE correction the broad `/assets/` filter included a handover route and one asset usage-log fixture failed (1 failed / 12 passed) because it received assignment-only `assigned_from`. Separate assignment and usage payload builders fixed the fixture. AFTER anchored family-only `R2_ONLY='^\\w+ /api/assets'` through the tracked PG runner: PASS 1 suite / 13 tests; 126 migrations; erp-r02-gate-20261015035227 removed; exit 0. All five mutations wrote activity rows and passed audit-failure rollback checks. Census 535 fixtures, 8 exemptions, 58 pending, zero unregistered/stale/redundant. R2 exit gates remain pending; R3 has not started.

## 2026-10-15 — Session 8 R2b.20 clients

Added three client create/update/hard-delete fixtures; removed only their exact entries from pending. Each update/delete builds a fresh client target. Family-only `R2_ONLY='^\\w+ /api/clients'` via tracked `r02-pg-gate.ps1`: PASS 1 suite / 9 tests; 126 migrations; erp-r02-gate-20261015035334 removed; exit 0. All routes wrote activity rows and passed forced-audit rollback with no leaked changes. Census 538 fixtures / 8 exemptions / 55 pending / 0 unregistered / 0 stale / 0 redundant. R2 exit gates pending; R3 gated.

## 2026-10-15 — Session 8 R2b.21 expenses

Added three expense fixtures. Create exercises the real journal/cost transaction; update/delete seed fresh unposted rows directly, preserving the posted-expense 409 protection. Removed only those three exact pending entries. Family-only `R2_ONLY='^\\w+ /api/expenses'` via tracked PG runner: PASS 1 suite / 9 tests; 126 migrations; erp-r02-gate-20261015035437 removed; exit 0. All operations wrote activity rows; forced audit failures produced no leaked changes. Census 541 fixtures / 8 exemptions / 52 pending / 0 unregistered / 0 stale / 0 redundant. R2 exit gates pending; R3 gated.

## 2026-10-15 — Session 8 R2b.22 legal

Added three legal document create/update/hard-delete fixtures with fresh targets for update/delete and removed those entries from pending. Family-only `R2_ONLY='^\\w+ /api/legal'` through the tracked PG runner: PASS 1 suite / 9 tests; 126 migrations; erp-r02-gate-20261015035530 removed; exit 0. Audit rows were written and forced-audit failures showed no leaked changes. Census 544 fixtures / 8 exemptions / 49 pending / 0 unregistered / 0 stale / 0 redundant. R2 final gates pending; R3 gated.

## 2026-10-15 — Session 8 R2b.23 payments

Added canonical payment create, v1 payment create, and payment void fixtures. Void prerequisites create actual payments and journal posts. Removed only the three exact pending entries. `R2_ONLY='^\\w+ /api/(v1/)?payments'` also included the already registered v1 allocation route; tracked PG gate PASS 1 suite / 11 tests; 126 migrations; erp-r02-gate-20261015035630 removed; exit 0. New mutations wrote audit rows and forced-audit failures had no leaks. Census 547 fixtures / 8 exemptions / 46 pending / 0 unregistered / 0 stale / 0 redundant. R2 gates pending; R3 gated.

## 2026-10-15 — Session 9 R2b.24 schedule

Added six fixtures for schedule budgeted cost, progress canonical/v1, assignments, assignment status, and CSV import. Assignment fixtures use a project-owned asset_register resource. Removed only those exact pending entries. Full schedule family `R2_ONLY='^\\w+ /api/(v1/)?schedule'`: PASS 1 suite / 45 tests; 126 migrations; erp-r02-gate-20261015041548 removed; exit 0. All 21 selected route registrations passed audit and rollback. Census 553 fixtures / 8 exemptions / 40 pending / 0 unregistered / 0 stale / 0 redundant. R2 exit gate still pending; R3 gated.

## 2026-10-15 — Session 9 R2b.25 webhooks

Added five v1 webhook fixtures: create/update/delete/rotate-secret/redrive. DNS lookup and outbound delivery are stubbed in-process; a synthetic test-only `WEBHOOK_ENCRYPTION_KEY` is process-local because runner JWT_SECRET is below the encryption helper's minimum. Initial fixture/census issues were corrected (helper scope, HTTPS/DNS prerequisites, JSON comma). Final `R2_ONLY='^\\w+ /api/v1/webhooks'`: PASS 1 suite / 13 tests; 126 migrations; erp-r02-gate-20261015042125 removed; exit 0. All five routes emitted audit rows and rolled back under failure injection. Census 558 fixtures / 8 exemptions / 35 pending / 0 unregistered / 0 stale / 0 redundant. R2 gates pending; R3 gated.

## 2026-10-15 — Session 9 R2b.26 items/material aliases

Added the four remaining item mutations and two v1 material aliases, with fresh targets for updates/deletes/restores; removed only those six pending entries. `R2_ONLY='^\\w+ /api/(items|v1/materials)'`: PASS 1 suite / 25 tests; 126 migrations; erp-r02-gate-20261015042244 removed; exit 0. Existing v1 material routes were included; the previously documented leader-locked replenishment sweep remained the sole rollback skip. Census 564 fixtures / 8 exemptions / 29 pending / 0 unregistered / 0 stale / 0 redundant. R2 exit pending; R3 gated.

## 2026-10-15 — Session 9 R2b.27 users/companies

Added three v1 company create/update/delete fixtures and three user update/deactivate fixtures; removed six routes from pending. First company run caught one redundant pending v1 users entry; corrected the entry and pending JSON syntax. Final company PASS 1 suite / 9 tests (`R2_ONLY='^\\w+ /api/v1/companies'`, container erp-r02-gate-20261015042548); user PASS 1 suite / 11 tests (`R2_ONLY='^\\w+ /api/(v1/)?users'`, container erp-r02-gate-20261015042516), both 126 migrations and exit 0. All new routes passed audit and rollback. Census 570 fixtures / 8 exemptions / 23 pending / 0 unregistered / 0 stale / 0 redundant. R2 exit pending; R3 gated.

## 2026-10-15 - Session 10 R2b.28 auth/agent

Added seven mutation fixtures covering agent token create/revoke, agent session status, auth registration/login/password change/logout-all. Fixtures use fresh users and credentials only in the disposable test process. The first runtime attempt found Joi rejects `.test.invalid`; synthetic `example.com` addresses corrected it. Final `R2_ONLY='^POST /api/(agent/(tokens|sessions)|auth/)'` through the tracked PG runner: PASS 1 suite / 17 tests; 126 migrations; no rollback leaks. Census 577 fixtures / 8 exemptions / 16 pending / 0 unregistered / 0 stale / 0 redundant. R2 exit gates pending; R3 gated.

## 2026-10-15 - Session 10 R2b.29 team/delegations/reports

Added six audit/rollback fixtures for the remaining team assignment, delegation, and report create routes. The tracked family gate `R2_ONLY='^(POST /api/(team|delegations|reports/(saved-views|scheduled))|DELETE /api/team)'` passed 1 suite / 15 tests; 126 migrations; container removed; no rollback leaks. Census 583 fixtures, 8 exemptions, 10 pending, zero unregistered/stale/redundant. R2 exit gates pending; R3 gated.

## 2026-10-15 - Session 10 R2b.30 final routes and alias boundary

Added nine audit/rollback fixtures for notifications, subcontractor portal canonical routes, client preview, daily-report assembly, and approval limits. The v1 subcontractor submission alias is rejected by the existing external portal path guard with 403; documented that boundary and added a regression denial test. Final tracked targeted PG gate: PASS 1 suite / 26 tests; 126 migrations; audit rows and rollback checks passed; container removed. Census 592 fixtures / 9 exemptions / 0 pending / 0 unregistered / 0 stale / 0 redundant. R2 full gate set is next; R3 gated.

## 2026-10-15 - Session 10 R2b.31 isolate notification retry actor

The full R2 PG gate reported 1/76 suites failed with 169/1,871 tests failing; failures were rollback tests after notification retry. The two-route reproducer confirmed the fixture marked the shared owner as the failure-injection user, breaking subsequent owner-authenticated setup (`POST /api/reports/saved-views` returned 500). Changed delivery ownership/audit actor to a fresh project-manager fixture account. Targeted order-dependent reproducer AFTER: PASS 1 suite / 8 tests; 126 migrations; retry audit failure rolled back cleanly and next report fixture proceeded. Full registry and R2 exit gates remain to rerun.

# 2026-10-15 — R3.3 source-backed commitment ledger

Commitment GET paths now read the ledger without reconciliation writes. Migration 0066 backfills active PO/subcontract sources and existing ledger state. PO issuance/cancellation and subcontract variation incorporation sync the ledger in the source transaction; PO issue/cancel and subcontract creation record transactional outbox events. Targeted PG verification PASS 2/2 suites / 28/28 tests, 128 migrations; container `erp-r02-gate-20261015052205` removed; exit 0. Coverage includes 20 concurrent read-only GETs, no repair writes, PO issue ledger + outbox, subcontract-create outbox, and existing commercial flows. R3.4–R3.6 remain open; R4 not started.
# 2026-10-15 — R3.4 commitment numbering concurrency

The real-PG commitment ledger test now drives 20 concurrent purchase-order source syncs through `commitmentLedger.syncPurchaseOrder`, verifies 20 distinct CM numbers and 21 total rows including the rollback/retry case. A failed source transaction leaves no commitment and reuses the rolled-back number. Existing numbering suite also passes: 2/2 suites / 9/9 tests, 128 migrations; container `erp-r02-gate-20261015052406` removed; exit 0. R3.5–R3.6 remain open; R4 not started.
# 2026-10-15 — R3.5 ranked query and FK indexes

Migration 0067 adds six indexes: invoice created-time list coverage, project/time/ID PO listing, project cost detail/aggregate, journal-line account FK, payment supplier FK, and supplier-invoice allocation FK. A seventh candidate for the open-invoice amount aggregate was intentionally omitted because PostgreSQL retained the parallel sequential scan for its 50% match set. Same disposable workload: invoice list plan 17.429 ms / 2,765 buffers → 0.041 ms / 5 buffers; active PO query plan 13.508 ms / 1,681 buffers → 0.055 ms / 5 buffers. The actual 200-row PO project list route plans with its new index at 0.070 ms / 8 buffers. The catalog audit ranked 483 uncovered FK columns across 481 constraints before selection and 478 columns / 476 constraints after five high-volume FK indexes. Performance container `erp-r3-perf-20261015052930` removed; 129 migrations; exit 0. The 0067 index existence suite passed 1/1 test at 129 migrations; container `erp-r02-gate-20261015053020` removed. R3.6 final gates remain; R4 not started.
# 2026-10-15 — R3.3 route-enumerated GET write guard

Added a real-PG test that enumerates all seven commercial/finance GET handlers invoking commitments, project commercial, or AR/AP ageing, issues each route, and instruments pool/client SQL for INSERT/UPDATE/DELETE/TRUNCATE. All seven returned 200, with zero SQL mutations and no commitment for an active PO lacking a ledger row; 1/1 suite / 1/1 test passed at 129 migrations. Container `erp-r02-gate-20261015053546` removed; exit 0.
## R3.6 final gate batch (2026-10-15)

- Backend mock: `npm.cmd test -- --runInBand --no-colors` PASS 60/60 suites, 1,059/1,059 tests, exit 0.
- Real PostgreSQL: tracked `r02-pg-gate.ps1 -All` PASS 81/81 suites, 1,884/1,884 tests, 129 migrations, disposable container removed, exit 0. The suite includes migration from 0064 through 0067 and verifies all six selected indexes plus the statement-level journal trigger.
- Performance: `r3-performance-gate.ps1` PASS; final plans and full 478-column FK ranking recorded in `docs/R3_EVIDENCE.md` and `docs/R3_FK_INDEX_PLAN.md`; disposable container removed.
- Frontend: `CI=true npm.cmd run test:ci -- --no-colors` PASS 32/32 suites, 131/131 tests. `i18n:check` and `i18n:parity` PASS (35 namespaces / 1,288 English keys).
- `npm.cmd run lint:guards` PASS. Root `CI=true npm.cmd run build` PASS (optimized production build). Golden reconciliation through `r02-pg-gate.ps1 -Reconcile` PASS 16/16, zero violations, 129 migrations, disposable container removed.
- R3 scorecard and evidence-limit notes are the remaining closeout documentation. R4 remains not started.

## R3 closeout (2026-10-15)

R3 is complete. The full backend mock, PostgreSQL, frontend, i18n, lint, production build, performance, migration-upgrade, and golden reconciliation gates are green. Results and explicit NOT VERIFIED/NOT DONE items are in `docs/R3_SCORECARD.md`, `docs/R3_EVIDENCE.md`, and `docs/R3_FK_INDEX_PLAN.md`. Final scorecard: backend mock 60/60 suites (1,059 tests), PostgreSQL 81/81 (1,884 tests, 129 migrations), frontend 32/32 (131 tests), i18n 35 namespaces/1,288 English keys, golden 16/16 with zero violations. R4 has not started.

## R4.0 baseline - 2026-10-15

Baseline measurements captured before fixes using the tracked `-R4Baseline` runner. Login rate was 4.58 req/s (10 concurrent requests), event-loop lag p95/max sample was 809.50 ms, pool waiting peak was 4/20, statement timeout was 0, SIGTERM reset an in-flight request, DB work continued after release/disconnect, two instances admitted requests above one process limit, and two immediate sweep invocations both ran. The failed Docker availability attempt is superseded by the successful elevated run. 129 migrations applied; disposable container `erp-r04-baseline-20261015144017` removed. See `docs/R4_EVIDENCE.md`. R4.0 commit `a4524ef`; R4.1 is complete and pending commit.

## R4.1 async scrypt password migration - 2026-10-15

Passwords now use built-in async `crypto.scrypt` with OWASP-listed N=32768/r=8/p=3, 32 MiB working memory, per-password salt, tagged format, and timing-safe compare. Legacy bcrypt hashes upgrade transparently at internal and OAuth login; registration, password change, initial owner setup, and staging seeds write scrypt. Production Docker and R4 test runner set `UV_THREADPOOL_SIZE=16`. Focused mock PASS 3/13, seed import guard PASS 1/4, PG password + token-typing PASS 2 suites / 16 tests. R4 post-measurement c=10 improved 4.58→42.12 req/s and event-loop p95 sample 809.50→23.74 ms; isolated Node 20 c=50 scrypt p95 913–969 ms, so the 500 ms target is NOT MET in the hash-only benchmark. Full-app c=50 remains unmeasured. See `docs/R4_EVIDENCE.md`; committed as `710c7c4`.
# R4.2 current position - 2026-10-15

- Shared Postgres rate limits and sweep minimum interval/retention implemented. Focused mocks PASS 3 suites / 61 tests. Real PostgreSQL PASS 2 suites / 10 tests at 130 migrations.
- Repeatable `-R4MultiInstance` gate PASS: 20 accepted + 1 limited across two server processes; one sweep run + one lock skip across two workers; immediate rerun suppressed. Both containers removed with exit 0.
- R4 remains in progress; continue remaining R4 findings and exit gates before R5.

# R4.3 current position - 2026-10-15

- Graceful shutdown, HTTP/DB timeouts, typed DB errors, cancellable report reads, and pool metrics are implemented. Focused mock PASS 3 suites / 13 tests; real PG PASS 1 suite / 3 tests at 130 migrations; i18n check and parity PASS (35 namespaces / 1,291 keys).
- `-R4Resilience` passed: an in-flight login returned 401 and the registered SIGTERM handler drained before exit 0. On Windows, direct OS SIGTERM delivery was observed to terminate Node immediately; test-only IPC invokes the same registered handler, so OS signal transport itself remains unverified.
- R4 remains in progress; R4.4 pagination and R4.5 remaining findings are next, then R4.6 exit gates.

- Existing report contract PASS 1/17 and v1 PG contract PASS 1/8 at 130 migrations; score/evidence logs include both regression results.

# R4.4 pagination current position - 2026-10-15

- Shared SQL pagination now enforces default 200/max 1,000, offset, stable order with ID tiebreak (or an explicitly selected domain identifier), and `X-Total-Count`; report/project/user and operational collection routes preserve their prior response shapes. Derived schedule/portal/site results use the same helper after their existing calculation/filtering.
- Route-enumerating test covers at least the review's 73 collection handlers and requires pagination, an existing SQL limit, or a documented finite-reference exemption. Focused pagination + reporting tests PASS 2 suites / 22 tests; route census passes. Full backend mock PASS 65 suites / 1,083 tests.
- PostgreSQL: GET smoke PASS 448 routes / 0 server failures, 1 suite / 8 tests, 130 migrations; QHSE route suite PASS 1/4; schedule suite PASS 1/6; organization/RBAC suite PASS 1/11. `users-policy.pg.test.js` passes 1/4 and exits cleanly using runner option `-NoForceExit`; container removed and exit 0.
- `docs/R4_PAGINATION_UI_IMPACT.md` inventories all 33 API-using frontend page files. UI paging controls remain for R5.3. No pagination index migration was added; an index requires `EXPLAIN` evidence. R4.5 is committed; R4.6 remains before R5.
- R4.4 implementation committed as `2e9b8de`; `STATE.md` records the post-commit position.

# R4.5 sweep health current position - 2026-10-15

- Metrics report retained-history failures and a separate rolling 24-hour count; only recent sweep failures degrade health. `outbox:stats` applies the same recent-failure window to its status and details.
- Regression PG contract PASS 1 suite / 9 tests at 130 migrations; container `erp-r04-gate-20261015154945` removed, exit 0. Users policy PG PASS 1 suite / 4 tests with `-NoForceExit`, container `erp-r04-gate-20261015155124` removed, exit 0. Syntax and diff checks passed before commit.
- Implementation commit `a7ac59c`. Proceed to full R4.6 gates; do not begin R5 until every R4 gate passes.

# R4.6 exit-gate current position - 2026-10-15

- Backend mock: PASS 65 suites / 1,083 tests. Frontend CI: PASS 32 suites / 131 tests. i18n check and parity: PASS (35 namespaces / 1,291 keys). Production build PASS. Backend lint:guards PASS after excluding JavaScript `Math.max` false positive from the SQL numbering detector.
- Golden reconcile: PASS 16/16 checks, 130 migrations, `erp-r02-gate-20261015155823` removed, exit 0.
- Fresh previous-number migration proof: PASS 0067 → 0068 exactly once, `erp-r04-migration-upgrade-20261015155757` removed, exit 0. Focused PG mutation audit PASS 1/1 / 1,188 tests; v1 metrics PASS 1/1 / 9; legacy R3 migration suite PASS 1/1 / 2. All at 130 migrations with containers removed.
- First full R4 PG attempt failed 3/84 suites / 200/1,896 tests. Identified the new distributed limiter table as infrastructure noise in the mutation rollback census and the metrics regression test's assumption of an empty suite-wide recent-failure window; both corrected. Full suite rerun is in progress. Legacy R3 migration test passes independently on a fresh database.
- R4.6 implementation commit `e32f8d7`; final full PG gate and scorecard update remain. R5 not started pending all-green R4 evidence.
- Follow-up `af318ac` isolates the old R3 migration replay fixture in a dedicated schema. Focused PG PASS 1 suite / 2 tests at 130 migrations, `erp-r04-gate-20261015161018` removed, exit 0. This resolves its dependency on test order; final full PG rerun remains.
- The second full PG rerun passed 83/84 suites / 1,895/1,896 tests. The remaining failure was a successful CSV export treated as an invalid non-JSON response; the probe now allows the two documented CSV routes. Focused v1 PG PASS 1 suite / 9 tests at 130 migrations, `erp-r04-gate-20261015161648` removed, exit 0. Commit `7eb27f5`; final all-suite rerun remains.
- Final full R4 PostgreSQL gate PASS 84/84 suites / 1,896/1,896 tests at 130 fresh migrations; `erp-r04-gate-20261015161743` removed, exit 0. Combined with backend mocks 65/1,083, frontend CI 32/131, i18n parity 35/1,291, lint:guards, production build, golden 16/16, and the 0067→0068 upgrade proof, all R4 exit gates are green. R4 is complete; R5.0 may start.

# R5.0 screen inventory - 2026-10-15

- Committed `docs/R5_SCREEN_INVENTORY.md` as `1375b5c` before application work. It maps all ten areas to mounted APIs, current routes/screens/menu gaps, server-side permission rules, and EN/AR key groups; records API/form architecture and the 61 fetch call / 41 file baseline (zero axios); and lists R5 implementation order.
- Key findings: `/settings` only manages account mappings; `/hr` is personnel rather than account/role management; no standalone role-definition CRUD exists; SLA is exposed as claim/workflow read/configuration fields rather than a standalone SLA CRUD API. New frontend route guards are needed in addition to existing module/action menu filtering.
- Next: R5.1 central API client and ratcheting direct-call guard, then R5.2 form kit adoption, R5.3 paging UI, and R5.4 in the requested screen order.

### R5.1 central API client

- Migrated all 60 prior direct fetch call sites in 40 files through `frontend/src/services/apiClient.js`; its one internal fetch is now the sole call site. Ratcheted the per-file guard baseline to 1; zero axios references.
- Added 401 session expiry redirect, typed network/503/504 errors mapped to EN/AR keys, total-count metadata, multipart-safe headers, and route/unmount abort handling.
- Focused tests PASS 2 suites / 8 tests; `lint:api`, i18n check/parity, and diff check PASS. i18n parity is 35 namespaces / 1,293 English keys.
- R5.1 implementation commit `ef6c6d4`; post-commit checkpoint is this docs commit. Next R5.2 and R5.3.

### R5.2 shared form kit

- Added `useManagedForm` to combine the existing validation/error mappers with field values, submit-in-flight state, and typed server errors; added shared `FormActions` and `LoadMore`; extended `FormField` to display translated errors. Added EN/AR pagination labels.
- Focused kit test PASS 1 suite / 2 tests; i18n check/parity PASS (35 namespaces / 1,295 English keys). Existing dependency set retained.
- Implementation commit `d9cfba7`; this is the post-commit checkpoint. R5.3 must wire paging to every screen listed in the R4.4 UI impact document.

### R5.4 administrative workspaces

- Added the ten work areas under `/admin/:area` with bilingual labels, role/module visibility and route checks, existing form kit adoption, load/empty/error states, project ID scoping where applicable, and paged list controls. Webhook/API-token secrets display once and clear on dismiss/area change. Backend CORS exposes paging/retry headers.
- Focused tests PASS 4 suites / 37 tests; i18n check/parity PASS (36 namespaces / 1,432 English keys); API guard PASS 1/1; optimized build PASS.
- Confirmed API limits: no user create or role-definition CRUD; delegation create/deactivate only; approval-limit list/upsert only; claim SLA read-only. UI does not invent unsupported operations.
- Implementation commit `b5a90f5`; this is the post-commit checkpoint. Run full frontend/backend gates now. R5.3 remains open for the 33 existing list pages. Visual/RTL/browser behavior remains unverified; RTL test dependency is absent and none was added.
## R5.4 full-gate verification - 2026-10-15

- `npm.cmd run test:ci -- --no-colors` (with PowerShell `$env:CI='true'`) — PASS 36/36 suites, 168/168 tests.
- Backend mock gate — PASS 65/65 suites, 1,084/1,084 tests (elevated rerun required for read-only `git ls-files` sandbox restriction).
- `npm.cmd run lint:api` — PASS, 1/1 direct fetch site; i18n check and parity — PASS, 36 namespaces / 1,432 English keys; optimized production build — PASS.
- `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/r02-pg-gate.ps1 -All -R4 -NoForceExit -Filter 'FAIL|Test Suites:|Tests:|● .*›|migrations:|removed'` — PASS 84/84 suites, 1,896/1,896 tests, 130 migrations; container `erp-r04-gate-20261015165905` removed, exit 0.
- `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/r02-pg-gate.ps1 -Reconcile` — PASS, all 16 golden checks; 130 migrations; container `erp-r02-gate-20261015170231` removed, exit 0.
- R5.3 remains NOT DONE: load-more wiring has not been applied to all 33 existing list page files. No visual, RTL-appearance, or real-browser check was run.
## R5.3 UI paging implementation - 2026-10-15 - partial

- Added response-header metadata support to the migrated page API helpers and wired offset/append load-more behavior into the 26 existing flagged pages currently using `LoadMore`; the new admin workspaces already had paging. See `docs/R4_PAGINATION_UI_IMPACT.md` for the covered groups and remaining page flows.
- Frontend CI PASS 36/36 suites / 169/169 tests; `npm.cmd run lint:api` PASS 1/1; i18n check and parity PASS (36 namespaces / 1,432 English keys); optimized build compiled successfully.
- Partial implementation commit `e5d7f9e`; this is the post-commit checkpoint. R5.3 remains open.
- R5.3 is NOT DONE. Remaining flagged flows include Dashboard, ProjectDetail, ProjectOperations, ProjectWizard, QHSEExtended, DocControlExtended, ProcurementReview, and PortalDashboard. Full R5.6 exit gates and scorecard remain open; visual/RTL/browser behavior is not verified.

## R5.3 and R5.6 closeout - 2026-10-15

- Completed the remaining procurement comparison, Project Operations, Project Wizard, Project Detail pickers, QHSE Extended, document-control, and portal dashboard paging flows. API-backed lists use offset requests, append results, and consume `X-Total-Count`; portal dashboard widgets expose the remainder of their already returned summary payload. Dashboard is a bounded alert summary; Login and Settings have no list views. The original pagination impact list is covered. Source commit: `9c7dc27`; prior R5.3 slice: `e5d7f9e`.
- Final backend mock `npm.cmd test -- --runInBand --no-colors`: PASS 65/65 suites, 1,084/1,084 tests. `npm.cmd run lint:guards`: PASS.
- Final PostgreSQL `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/r02-pg-gate.ps1 -All -R4 -NoForceExit -Filter 'FAIL|Test Suites:|Tests:|● .*›|migrations:|removed'`: PASS 84/84 suites, 1,896/1,896 tests, 130 migrations; container `erp-r04-gate-20261015172937` removed, exit 0.
- Golden reconciliation `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/r02-pg-gate.ps1 -Reconcile -Filter 'FAIL|PASS|violations|migrations:|removed'`: PASS all 16 checks with zero violations, 130 migrations; container `erp-r02-gate-20261015173330` removed, exit 0.
- Final frontend CI: PASS 36/36 suites, 169/169 tests. `lint:api`: PASS 1/1 direct call across one file (R5 baseline 61 call sites / 41 files). i18n check PASS; parity PASS 36 namespaces / 1,432 English keys; production build compiled successfully.
- R5.5 optional trial-balance endpoint remains unimplemented pending owner direction. Question and read-only, company/project-scoped aggregate proposal are recorded in `STATE.md`.
- R5.6 scorecard: `docs/R5_SCORECARD.md`. No visual layout, RTL appearance, or real-browser check was run. React Testing Library is absent; existing React DOM harness covers all area renders and shared core interactions, not individual visual behavior. R4 scrypt c=50 full-app performance and direct Windows SIGTERM transport limitations remain documented.
# Batch 1 housekeeping - 2026-10-16

Reviewed the existing lint-guards fallback and Docker-context launcher tests. Added a focused comparison of git and git-less backend script scanning. Targeted password-guard tests PASS 1 suite / 9 tests; `lint:guards` PASS. Removed only the stray root file `tatus --short`. Housekeeping commit is separate; reconciliation and pagination tickets remain open.

## Batch 1 implementation - 2026-10-16

- Reconciliation root cause: old delivery aggregation included cancelled/voided delivery rows and old GRN aggregation counted the full posted receipt even after returned quantities. The seeded throwaway row reproduces stored 4 delivered / 1 accepted versus legacy aggregate 9 / 2. The check now excludes cancelled/voided deliveries, filters to posted GRNs, and subtracts returned quantity. No historical write or migration was required.
- Pagination: all 4b/4c route groups were converted to shared query/row pagination. `/api/v1/webhooks` supports `limit`/`offset` plus legacy `page`/`per_page`; the v1 structured errors are parsed by the admin UI. The route test walks mounted Express stacks and includes nested `/:id/child` collections; the injected-route detector test passes. Exempt finite catalogues and generated files have reasons in `docs/R4_PAGINATION_UI_IMPACT.md`.
- Focused mock/API tests PASS: pagination and route audit 2 suites / 8 tests; admin workspace 1 suite / 27 tests. Throwaway PG reconciliation regression PASS 1 suite / 15 tests. Throwaway PG route smoke PASS 1 suite / 14 tests, 130 migrations, 448 GET routes / 0 server errors, container `erp-r02-gate-20261016153848` removed. Actual page-two/no-overlap/total checks cover assets, clients, suppliers, HR employees, notifications, and procurement project workspace. Page-two coverage in other touched route families remains NOT VERIFIED.
- Scorecard: `docs/BATCH1_SCORECARD.md`. Required final gates are pending; no result should be inferred from earlier R4 runs.

## Batch 1 exit gates - 2026-10-16

- Backend mock PASS 65/65 suites / 1,087/1,087 tests. Full PG gate PASS 84/84 suites / 1,904/1,904 tests at 130 migrations, container `erp-r02-gate-20261016154905` removed, exit 0. The stale v1 contract expected 50 rows; the focused and full gates pass after updating that expectation to the shared default 200. A newly added webhook PG test separately passes 1 suite / 10 tests.
- Golden reconciliation PASS 16/16 with zero violations at 130 migrations, container `erp-r02-gate-20261016154840` removed. `lint:guards`, `lint:api`, and root build PASS.
- Page-two/no-overlap/total PG verification is present for assets, clients, suppliers, HR employees, notifications, procurement project workspace, and v1 webhooks only. Remaining touched route-family page assertions are NOT VERIFIED; Batch 1 remains incomplete until addressed. See `docs/BATCH1_SCORECARD.md`.
- Implementation commit: `c19c2e6`; housekeeping commit: `4527166`. Post-commit working tree contains only the two prohibited untracked audit reports. Next action: add route-family PG page assertions for remaining touched list families, then update scorecard and commit.

## 2026-10-16 - Batch 1 page-two PostgreSQL coverage expansion

- Extended `get-routes.pg.test.js` with page-one/page-two, disjoint-row, and exact total-header assertions for consultant RFI/submittal history, document revisions, inventory lots, asset assignments/usage logs, HR laborers/attendance/leaves/labor-payments, BOQ allocations, item suppliers, supplier materials, quantity measurements, warehouse reservations, notification deliveries, and procurement supplier invoices.
- Latest focused throwaway PG command: `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/r02-pg-gate.ps1 -Suite src/scripts/__tests__/get-routes.pg.test.js -NoForceExit -Filter 'FAIL|PASS|Test Suites:|Tests:|●|Expected|Received|Error:|migrations:|removed'` - PASS 1 suite / 37 tests, 130 migrations, 448 mounted GET routes / 0 server failures; container `erp-r02-gate-20261016161342` removed, exit 0. Node syntax check passed.
- The fixtures avoid writes to historical/business data; inventory lots use `include_empty=true` so the test does not insert/delete rows in the immutable stock movement ledger.
- Seven endpoint-specific page-two checks remain NOT VERIFIED: expiring inventory lots, approvals pending, commercial legacy snapshots, procurement RFQ vendor quotations, warehouse movements, agent activity, and agent requests. `docs/BATCH1_SCORECARD.md` lists the exact routes. Batch 1 remains incomplete; no whole suite was rerun for these test-only changes.

## 2026-10-16 - Batch 1 pagination page-two coverage complete

- Added and passed page-two/no-overlap/total checks for the final seven collections: inventory expiring lots, pending approvals, commercial legacy snapshots, procurement vendor quotations, warehouse movements, and agent activity/requests. Immutable ledger fixtures use the throwaway PG database only.
- Latest focused route gate PASS 1 suite / 42 tests, 130 migrations, 448 mounted GET routes / 0 server failures; container `erp-r02-gate-20261016161710` removed, exit 0. The endpoint-specific page-two requirement in ticket 1.2 is now VERIFIED for each requested 4b/4c collection route. No application code changed in this coverage expansion.
- The full batch gates had passed earlier; only this targeted PostgreSQL route test and its documentation changed afterward. The entire PG suite was not rerun per the instruction to run task-related tests rather than whole suites repeatedly.

## Batch 2 - 2026-10-16

- 2.1 admin labels/CSS committed as `447e103`; `i18n:check` passed after adding the missing EN/AR keys. Human visual and RTL review NOT VERIFIED.
- 2.2 admin write-path coverage committed as `e115053`; focused admin suite PASS 1 suite / 84 tests, including the organization paging case.
- 2.3 smoke matrix covers the 21 named screens. Page-level paging cases cover all 34 source files containing `LoadMore`, including AdminWorkspace. Test slices committed as `41049da` and `4137544`; full frontend suite PASS 37 suites / 323 tests. Error-response cases verify page survival and no sentinel response data, not a visible error message.
- 2.4 dashboard canonical role aliases committed as `c2fbd51`; focused backend suite PASS 1 suite / 26 tests.
- 2.5 read-only Playwright matrix PASS 1 test for 38 accounts in EN/AR, with 76 ignored screenshots. Browser test/report committed as `1cbe7bc`. Two HIGH `/invoices` candidates for `accountant_ap` returned a data-bearing 200 response on a denied URL; visible data was not detected. No pilot access changes were made.
- Cross-project isolation is NOT VERIFIED: the owner project-list request returned one real project ID, and no out-of-scope project target was available for the 72 account/language checks. No synthetic project ID was used.
- Exit gates complete: frontend full suite PASS 37/37 suites / 323/323 tests; backend mock PASS 65/65 suites / 1,088/1,088 tests; PostgreSQL `-All` PASS 84/84 suites / 1,933/1,933 tests at 130 migrations, container `erp-r02-gate-20261016173024` removed, exit 0. `i18n:check`, `lint:api` (1/1 call in 1 file), `lint:guards`, and root production build all passed. The final gate-isolation update is committed as `795c1db`.
- The first full PostgreSQL run failed three suites / 11 tests; focused reruns isolated shared row totals and the disposable DB's auth-rate counters. Page assertions now compare totals to a baseline, and the gate supplies high test-only limits while dedicated rate-limit behavior tests keep their explicit thresholds. The three affected suites passed together 3/3 / 64/64 before the final `-All` pass.
- NOT VERIFIED / next action: no project outside the tested users' recorded scope was available (one project ID in the pilot); rerun cross-project checks when a second valid project exists. Error-response smoke assertions verify page survival/no response-data leakage, not visible error UI; add visible-state assertions if UX coverage is required. Human visual and RTL review remains outstanding; inspect the 76 screenshots in the ignored artifact folder. Preserve the running pilot and do not seed it.


## Batch 3 - 2026-10-16

- CI workflow slice committed as `8c0e3b5`; includes audit, API guard, root build, and existing dedicated Playwright browser setup. Remote workflow status NOT VERIFIED.
- Local requested gates: backend mock 65/1,089; PostgreSQL `-All` 84/1,933 at 130 migrations; golden reconciliation 16/16; frontend 37/323; i18n check, API guard, backend guard, and root build passed. Playwright local E2E: 74 passed. Production audits returned 0 vulnerabilities across all severities in both packages.
- Golden seed source and documentation corrections are in progress. See `docs/BATCH3_SCORECARD.md` for ticket states and decisions waiting.

## Batch 3 - completion checkpoint

- CI commits: `8c0e3b5`, `59df19f`; golden seed guard commit: `43ae0df`. Documentation truth and scorecard changes are complete; command results are in `docs/CLOSEOUT_LOG.md` and `docs/BATCH3_SCORECARD.md`.
- Local exit gates: backend mock 65/1,089; PG `-All` 84/1,933 at 130 migrations; golden reconciliation 16/16; frontend 37/323; Playwright 74 passed; i18n check, API guard, backend guard, and root build passed. Both production npm audits returned zero vulnerabilities at every severity.
- Remote GitHub Actions remains NOT VERIFIED. Production remains NO-GO pending human UAT, finance sign-off, native Arabic review, and security dispositions.
- CI follow-up `52cf9df` isolates Playwright and the Chromium install into a dedicated E2E job, separate from build/runtime image work.
- Documentation and scorecard committed as `52962e7`; completion evidence is in `docs/BATCH3_SCORECARD.md`.
- Scorecard correction committed as `0717699`; dedicated browser job wording now matches the workflow.

## Batch 4 checkpoint - 2026-10-16

Implemented tickets 4.1�4.5; commits and per-ticket evidence are recorded in `docs/BATCH4_SCORECARD.md` and `docs/CLOSEOUT_LOG.md`. Final requested gates passed: backend mock 65/65 suites / 1,095 tests; PG `-All` 84/84 suites / 1,934 tests at 130 migrations; golden reconcile 16/16 with zero violations; lint guards and root build pass. The two-server retention proof passed. Windows direct OS SIGTERM remains NOT VERIFIED after the real process was terminated and its in-flight request reset. Full HTTP scrypt load completed with 0 errors/timeouts at 1/10/25/50 clients; c=50 p95 was 902.5 ms. The pilot was untouched. Required owner actions are listed in the scorecard.


## Batch 4 hotfix 2 - implementation gate checkpoint - 2026-10-16

Compose runtime regression: 6 FAIL before / 6 PASS after. lint:guards PASS; full mocks 66 suites / 1,102 tests PASS (+1 suite / +6 tests); backend-only Docker test stage 64 suites / 1,075 tests PASS; throwaway image removed. Both local webhook assignment counts are 1, key length validation PASS, configuration remains ignored. Pilot read-only baseline matches backup row counts and 130 migrations. Implementation commit and authorized service rebuild/verification follow; runtime recovery NOT VERIFIED yet. See CLOSEOUT_LOG.md for commands and exact container baseline.


## Batch 4 hotfix 2 - STOP before commit/rebuild - 2026-10-16

Pre-commit staged-diff check failed twice (exit 2, CRLF trailing-whitespace/full-file additions). Request stop rule applied; no third attempt, no commit, no pilot rebuild. Task files are being unstaged while preserving working files. Regression 6/6 PASS after initial 6 failures; lint guards PASS; mocks 66/1,102 PASS; Docker test target 64/1,075 PASS and image removed. Local webhook entries appended safely and ignored. Runtime recovery, post-rebuild counts/health/HTTP, and pilot reconciliation NOT VERIFIED. See STATE.md and CLOSEOUT_LOG.md for exact blocker, baseline evidence, and next action.


## Batch 4 hotfix 2 resumed - 2026-10-16

LF staging blocker resolved under updated user authorization. Implementation commit 854e8bd: seven files, 87 insertions / 4 deletions including 35-line test; tracked-only pre-staging diff 52 / 4. Staged diff check, lint guards, and Compose regression 1 suite / 6 tests PASS. Both review reports unstaged and .env.docker ignored; key format/length/no-CR checks PASS. Pilot rebuild and runtime verification follow. LF .gitattributes is a proposal only, not implemented.


## Batch 4 hotfix 2 complete - 2026-10-16

Implementation 854e8bd and LF checkpoint 855ee52 committed. Pilot migrate exited 0 (0 applied / 130 already applied); backend/frontend rebuilt, recreated, healthy. All three use rebuilt named images different from baseline; db exact ID/creation time unchanged. HTTP / and /api/health return 200; normal startup with no webhook-key error. Counts unchanged: users 77, projects 2, POs 20, GRNs 11, journals 22; migrations 130. Read-only reconcile matches expected 15/16, sole violation PO-00008 line 8. Fresh lint/regression PASS (1 suite / 6 tests); fresh image test stage PASS 64/1,075; prior full mocks PASS 66/1,102. No manual data edits or seed/smoke. Human UAT/live webhook rotation and fresh full PG/frontend/mock suites NOT VERIFIED this resume. See STATE.md / CLOSEOUT_LOG.md for exact commands, creation times and image evidence. UAT starts with storekeeper posting the GRN for PO-00008 MIR in the UI.

## Batch 5A slice 1 — 2026-10-16

- Read-only inventory recorded in docs/I18N_SYSTEM_STRINGS.md: 1,097 inline system-text language branches, 107 Latin JSX occurrences, 13 literal UI attributes, 22 direct enum displays, 63 widget title calls and one comparison reason. These are static occurrences; branches already containing Arabic are catalog bypasses, not all English leakage.
- Widgets retain key/title/data and add title_key. RoleDashboardSection resolves widget/field catalogs, canonical role names, progress-source/scope labels, formats numbers with the selected locale and isolates values with bdi. Business notes remain unchanged. Coverage: 53 unique widget keys and 66 fields (including nested and handover).
- Failing-first: backend dashboard-widgets.test.js 1 failed / 26 passed before fix, then PASS 1 suite / 27 tests. Frontend Dashboard.test.js first reached 2 failing rendering assertions before export/implementation, then PASS 1 suite / 2 tests. Initial test setup needed a Jest mock-factory correction; no application fix was credited to that setup failure.
- Catalog contract test now passes, including EN/AR deletion probes. Page-language guard remains intentionally RED pending slice 2 (1,095 page branches after role headings moved). No pilot commands, database access, seeds, smoke, dependency changes, or external calls.
- Next: replace remaining system branches/literals, extend i18n:check, then recommendation codes and full requested gates. Human visual/RTL and native Arabic review NOT VERIFIED.

## Batch 5A slice 2A — 2026-10-16

- Migrated dashboard overview, approvals, agent activity, directories, finance, inventory, payroll and HR system text into existing EN/AR namespaces. Added canonical role/status labels and reused shared date/number/currency formatters. Stored names, notes, descriptions, justifications and references remain data.
- Failing-first page-branch guard and rendered-Latin-literal guard now pass. Existing DOM assertions were retained; affected key-only translation mocks now read migrated catalog strings. Admin role fixtures now supply a valid role key rather than undefined.
- Current full worktree (including pending slices) gates: npm.cmd --prefix frontend run test:ci -> 40 suites / 332 tests PASS vs 37 / 323; npm.cmd --prefix backend test -- --runInBand --no-colors -> 66 / 1,103 PASS vs 66 / 1,102. npm.cmd --prefix frontend run i18n:check -> i18n:check ok; i18n:parity -> 36 namespaces, 2,709 English keys; lint:api -> Direct API calls 1/1; backend lint:guards -> lint-guards: ok.
- npm.cmd run build initially hit sandbox spawn EPERM in concurrently. Approved local retry -> Compiled successfully; npm run build:frontend exited with code 0. Only Node dependency deprecation notices remain. No Docker/pilot build, restart, database connection, seeds or smoke.
- Initial heuristic counts are superseded by the refined baseline inventory: 64 widget-title calls (53 keys), 99 corrupt Arabic values, 66 unique widget fields. Corrected duplicate slice-1 log entry and trailing blank lines from the documentation retry; final staged whitespace/LF verification follows each slice.
- Remaining: commit project/field UI plus guards, then recommendation code slice. Human RTL/visual and native Arabic review remain NOT VERIFIED.

## Batch 5A slice 2B — 2026-10-16

- Slice 2A committed as eca18df after git diff --cached --check PASS. This slice migrates project, document-control, schedule, safety, site, work-order and portal system text, including 57 wizard helper calls. Repairs 99 pre-existing corrupt Arabic catalog values across five namespaces; corrupt-catalog regression was RED (1 failed / 4 passed), then PASS after repair. Four portal placeholders now use the translator's single-brace syntax in both languages.
- Extended npm.cmd --prefix frontend run i18n:check: checks every producer widget title/field against both catalogs; follows identifier-backed/nested data and handover readiness. Tests deliberately remove EN/AR keys and introduce a new widget/field. Page guards forbid literal language branches/helper calls and unapproved rendered Latin literals. Exact identifier/example exclusions are documented in docs/I18N_SYSTEM_STRINGS.md.
- Refined baseline -> current static counts: inline system branches 1,097 -> 0; helper calls 57 -> 0; JSX text/expressions/attributes 145 -> 9 (all nine are documented file formats, reference prefixes or input examples); direct raw enums 28 -> 0; corrupt Arabic catalog lines 99 -> 0. Backend English titles/reason remain compatibility fallbacks, translated at their UI consumers. No browser-wide exposure count is claimed.
- Current gates remain PASS: frontend 40 suites / 332 tests (baseline 37 / 323); mocks 66 / 1,103 (baseline 66 / 1,102); i18n:check ok; parity 36 namespaces / 2,709 keys; lint:api 1/1; lint:guards ok; root build Compiled successfully / exit 0. Command evidence recorded in slice 2A; catalog formatting was preserved using structural edits and deep equality checks.
- Remaining: commit procurement reason-code slice and final LF/whitespace/status checks. Human visual/RTL and native Arabic review NOT VERIFIED. Pilot remains untouched; owner must rebuild it separately to see these source changes.

## Batch 5A complete — 2026-10-16

- Implementation slices committed: 6d609d9 (role widgets); eca18df (dashboard/business UI catalogs); b4efa62 (project/field UI, catalog repair and guards). Procurement reason-code slice is staged/committed after this checkpoint, with the same required Claude trailers.
- Procurement API preserves English reason and adds reason_code=highest_commercial_score_lowest_price_tiebreak plus reason_params={}; frontend resolves the code with English compatibility fallback, isolates mixed-direction supplier/value text and formats numeric columns by locale. Supplier names, payment/delivery terms, deviations and every other entered business value remain unchanged. PO/MIR status displays now use enum catalogs.
- Failing-first procurement evidence: npm.cmd --prefix backend test -- --runInBand --no-colors procurement.test.js -> 1 failed / 7 passed, missing reason_code; new Arabic DOM scenario -> 1 failed before reason localization. Full final frontend run includes the original two comparison tests plus the new Arabic scenario, which verifies unchanged English supplier/terms data and Arabic negative numeric output. CEO and PM DOM tests verify Arabic labels/role/source/nested fields, fallback behavior and preserved note data.
- Final requested gates: npm.cmd --prefix frontend run test:ci -> Test Suites: 40 passed, 40 total; Tests: 332 passed, 332 total (baseline 37 / 323, +3 suites / +9 tests). npm.cmd --prefix backend test -- --runInBand --no-colors -> Test Suites: 66 passed, 66 total; Tests: 1,103 passed, 1,103 total (baseline 66 / 1,102, +1 test). npm.cmd --prefix frontend run i18n:check -> i18n:check ok; i18n:parity -> 36 namespaces, 2,709 English keys (namespace baseline 36); lint:api -> Direct API calls 1/1; npm.cmd --prefix backend run lint:guards -> lint-guards: ok. npm.cmd run build -> Compiled successfully / npm run build:frontend exited with code 0; sandbox spawn EPERM resolved by approved local retry. No unrun gate is marked passed.
- Inventory: docs/I18N_SYSTEM_STRINGS.md groups baseline file/line/category counts. Scanned JSX Latin literals 145 -> 9, all nine documented identifiers/input examples (136 cataloged); inline system branches/helper calls 1,154 -> 0; raw direct enums 28 -> 0; corrupt Arabic catalog lines 99 -> 0. Backend titles at 64 call sites (53 unique keys) and recommendation text remain English compatibility fields, translated in the UI. Catalog contract checks 66 widget fields in both languages. Counts are static findings, not a claim of browser-wide visual certification.
- Change scope: dashboard/procurement services, affected React pages/components, existing EN/AR catalogs, i18n tooling/tests and closeout documentation. No dependencies, migrations, authentication/authorization/business-rule changes, .env edits or stored business-data changes. No pilot/Docker interaction, seeds, smoke, deployment, push, PR or external message. Both excluded review reports remain unstaged and unchanged.
- LF verification before final staging: git ls-files --eol -> 113 tracked changed files, 0 non-LF; all changed/new working files contain no CR. Prior slice staged whitespace checks PASS; final slice is gated by git diff --cached --check before commit. Initial slice-1 trailing-blank-line findings were corrected in subsequent documentation changes; no history rewrite.
- NOT VERIFIED: human browser/RTL/visual review, native Arabic review of new or repaired strings, live pilot behavior, PG integration/E2E (not requested). Unknown widgets/enums preserve compatibility fallbacks. Recommended next steps: owner rebuilds the pilot to see the changes, then reviews Arabic layout, mixed-direction/negative values and wording with a native Arabic reviewer. No stop condition remains.

## Pre-UAT sweep (requested 2026-10-16; Cairo completion 2026-10-17)

- Report-only slice on closeout/batch-a-to-6: docs/SWEEP_REPORT_2026-10-16.md; 7 findings (2 HIGH, 4 MEDIUM, 1 LOW). Application code/dependencies/migrations were not changed. No phase-authority checkboxes or human UAT signoffs were advanced.
- Pilot boundary: exactly one read-only docker exec pg_dump, into ignored .sweep/pilot.sql. No other pilot command, SQL count query, login, health call, build/restart, seed or smoke. .env.sweep/.sweep/e2e dependencies are locally ignored (git check-ignore verified); no protected env values/passwords/tokens were printed.
- Clone project erp-sweep-20261016, DB construction_erp_sweep, UI 8091, PG 55441; fresh volumes, restore successful. Pilot dump COPY counts vs clone before sweep: users 77/77, projects 2/2, purchase_orders 20/20, goods_receipt_notes 11/11, journal_entries 22/22. owner_ceo clone login PASS. Migration logs: 0 applied / 130 already applied. Backend egress isolated; host-facing db/nginx network added only on the clone after internal-only published ports refused host connections.
- node backend/src/scripts/sweep-api.js (final GET refresh: gets) -> routes GET 448, POST 427, PUT 116, DELETE 58; 38 accounts, 17024 GETs, 2 GET 500s; main 1777 write probes, 9 excluded routes, 0 write 5xx. Final v1 alias/read-model metadata covers ordinary permission decisions; 228 public/self-service/file/assistant observations lack that oracle. 1,330 requests record unavailable sample IDs/non-ID parameters. No unexpected GET success or explicit foreign-project ID flag; this is not universal confidentiality certification.
- node backend/src/scripts/sweep-valid.js -> 12 final bounded valid-body probes, 10 successful, every success increases actor activity_log/audit_events; 0 5xx. Schema-valid owner_ceo POST /api/projects -> 403 despite projects/create grant. Main audit_events-only candidates were reviewed: client create is in activity_log; organization deactivation audited; two replenishment sweeps were no-op job calls. No claim of audit rollback/transaction certification.
- npm.cmd --prefix e2e run sweep -> 14 roles, EN then AR, 31 distinct routes, 400 pages, 3340 controls clicked, 5754 skipped with reasons; 400 page screenshot references exist. 12 uncaught exceptions; 0 final raw-key/undefined/null/NaN/object-text observations; 200 AR pages at 1280/390, 0 page overflow/direction flags, 0 locale mismatches. Forms/non-login writes blocked. Unlabeled/obscured controls and exhaustive input states remain unverified.
- node e2e/sweep-confirm-ui.js -> My Actions alone: React #31 + blank body in all 4 procurement_officer/storekeeper x EN/AR cases; dashboard-only loads 0/4 failures. Raw English severity/channel enums remain in AR. Denied/failed browser requests and 347 no-change clicks include expected or harness-caused observations and are not all defects.
- node backend/src/scripts/sweep-invariants.js -> collected SQL clients 0 / suppliers 9130 / all 9130; dashboard and finance report collected 9130, outstanding -9130 (expected 0): D-002 reproduced. Journal debits=credits=18260; 0 unbalanced entries; 51 number columns, 0 duplicate groups; 1 PO disagreement: PO-00008 line 8 ordered 10, delivered 6, accepted 6, delivery lines 6, posted GRN 0, accepted MIR 6. List-count matches 9/10; RFQ X-Total-Count absent. No accessible >200 total dataset was observed, so large pagination remains NOT VERIFIED.
- node backend/src/scripts/sweep-evidence.js -> 99,555 backend log lines scanned; 77 distinct error/stack/unhandled lines listed in report; known [WEBHOOK] global.eventBus unavailable occurrences 0. Missing project_id column in procurementWidgets explains the two dashboard 500s; clone network-correction disconnect stack is distinguished from product findings.
- Verification: initial sweep guard RED was missing module, then 1 suite / 6 tests PASS including port 8090 and pilot DB rejection; full backend mocks 67 suites / 1,109 tests PASS; frontend 40 / 332 PASS; i18n:check ok; parity 36 namespaces / 2,709 English keys; lint:api 1/1; lint:guards ok; npm.cmd run build Compiled successfully / exit 0. Clone build backend-context checks 65 / 1,082 PASS. All new JS syntax checks PASS. Full PostgreSQL regression gate was not run; real clone SQL/API evidence above is separate.
- Tooling corrections only: clone host-network access, invariant PO column, scope-matched SQL counts, multi-store audit accounting, v1 policy metadata, fixed-locale UI crawling, PO unit_rate payload. The first lint check after report-generator addition flagged COUNT prose near a computed finding ID; stable S-008 ID removed that false positive and the second lint check passed. No baseline/guard weakening. Preliminary crawl and diagnostic runs are privately retained where available; final evidence is authoritative. No step remains failed twice; no stop blocker remains.
- Scope/risks: complete happy paths for all writes, live adapters/webhooks, uploaded files, hidden/non-discovered routes, >200-row datasets, independent scalar/file data-leak proof, exact control-enabled RBAC oracle, native Arabic review and human UAT are NOT VERIFIED. D-001 ticket identity was unavailable; no duplicate relationship invented. Clone-only directory/draft changes are intentional; clone remains running for inspection. Next: triage the report in a separately authorized fix batch, prioritizing D-002 and canonical owner project creation. No app defects fixed, production deployment, push, PR, external message, paid adapter or legacy role switch.
- Staging verification: git diff --cached --check -> exit 0; git ls-files --eol -> all 18 task files i/lf w/lf; runtime secret-value scan -> 0 matches; ignored clone/artifact/dependency paths verified. Exact 18-file staging excludes both pre-existing review reports. Final restaging is gated again before commit.

- Sweep metadata follow-up to 671de0a: persist the audit stores counted by each run and retain original single-store metadata when refreshing GETs. The report now labels historic and future rerun counters accurately. Regenerated report remains 7 findings / 400 pages; syntax checks and lint:guards PASS. No HTTP/DB write rerun or application changes; full suites were not repeated after this reporting-only change.

## 2026-10-17 - Batch 5A defect fixes STOPPED

- Honored the explicit two-failed-attempt stop rule at the first S-001 regression fixture. No application fix implemented. Branch closeout/batch-a-to-6, starting HEAD e2d4bf1091b22e6b79e007e91d7dfec21f4bc118.
- `powershell -NoProfile -File backend/scripts/r02-pg-gate.ps1 -Suite src/scripts/__tests__/client-collections.pg.test.js -Filter 'FAIL|PASS|Test Suites:|Tests:|Expected:|Received:|error:|migrations:'` ran twice on fresh disposable PG containers. Each: 130 migrations; 1 failed suite / 2 failed tests; exit 1. First setup error: value too long for type character varying(20). Corrected the fixture tag. Second setup error: payments_void_has_reason check constraint. Containers erp-r02-gate-20261017024316 and erp-r02-gate-20261017024349 removed. These are NOT behavioral regression failures.
- Next action: create actor before voided fixture payment and provide voided_by plus nonblank void_reason per migration 0009, then obtain intended finance assertion failure before implementing a shared AR-only collection predicate. WIP test remains untracked. `node --check backend/src/scripts/__tests__/client-collections.pg.test.js` -> exit 0.
- Initial sandbox Docker access denial resolved via authorized escalation; only new throwaway containers used. Already-started PG -All baseline allowed to finish; final evidence follows. Other required gates NOT RUN due to stop. No pilot/clone query, seed, rebuild, restart, smoke or mutation; no env/secret reads, external services, push, PR or deployment. Both excluded local reports untouched and unstaged; ignore entries still open.
- Full open-item status and owner-only cmd.exe rebuild-with-data command: docs/BATCH_5A_DEFECT_FIX_REPORT_2026-10-17.md. S-001/S-002/S-004/S-005/S-006/S-007/reconcile/hygiene all remain incomplete; no phase or UAT completion advanced.

- Final baseline command: `powershell -NoProfile -File backend/scripts/r02-pg-gate.ps1 -All` -> `[migrate] all migrations completed (130 applied, 0 already applied)`; `Test Suites: 1 failed, 83 passed, 84 total`; `Tests: 1 failed, 1933 passed, 1934 total`; `container erp-r02-gate-20261017024243 removed; exit=1`. Failed suite v1-contract.pg.test.js (33.577 s); existing default filter omits assertion details, so failure cause remains unverified. Full run enumerated original 84 suites, excluding new WIP test. No rerun after stop; next session should preserve focused assertion output.
- Stop checkpoint: four documentation files only; WIP regression remains untracked, excluded reports never staged. `git diff --check` -> exit 0; all five task working files have zero CR bytes. Final staged whitespace check is required before the documentation checkpoint commit. Other gates NOT RUN.

- Final staging verification: `git diff --cached --check` -> exit 0; exact four documentation paths staged; `git ls-files --eol` -> all four i/lf w/lf. WIP test and both excluded reports unstaged.

## Batch 5A resume - S-001 - 2026-10-17

- Started at 897e823 on closeout/batch-a-to-6. No pilot, sweep clone or demo operations.
- Schema inspected before fixture: migrate-13 invoice_number VARCHAR(20); migration 0009 voided_by FK to users and payments_void_has_reason requires actor plus nonblank reason. Existing WIP tag is 17 characters; actor now precedes the void row.
- Failing-first fresh-PG output: collected expected 300 received 9430; outstanding expected 700 received -8430; net_profit expected 260 received 9390 (2 failed tests; fixture completed, 130 migrations).
- Additional receivables widget red: collected expected 300 received 9480; outstanding expected 700 received -8480 (1 failed / 2 passed). Widget also counted the voided receipt.
- Shared clientCollections helper now supplies summary SQL, exact minor-unit differences, and AR/non-supplier/live receipt predicate to finance, dashboard overview/project finance, and role widgets. Preserves invoice-linked and unallocated client receipts.
- Focused verification: r02-pg-gate.ps1 -Suite src/scripts/__tests__/client-collections.pg.test.js -Filter '.*' -> 1 passed suite / 3 passed tests, 130 migrations, erp-r02-gate-20261017025552 removed, exit 0. All final batch gates remain pending.
- v1 focused diagnostics at HEAD and clean ad2eaa1 both PASS 1 suite / 10 tests, 130 migrations, exit 0. Full-suite diagnostic still running; prior exact failure and regression classification remain unestablished.
## Batch 5A resume - S-002 - 2026-10-17

- Failing first: canonical owner_ceo and coo project create expected 201, received 403; legacy owner/admin and denied storekeeper controls passed (2 failed / 3 passed).
- Project templates, legacy create and wizard entry now use the existing per-action RBAC policy instead of the outdated owner/admin/project_manager allow-list. Other privileged coarse restrictions are preserved.
- Focused fresh-PG verification: 1 suite / 5 tests passed; 130 migrations; erp-r02-gate-20261017025759 removed; exit 0. Successful creates checked activity_log audit records.
- Full mounted coarse-role table generated at docs/BATCH_5A_COARSE_ROLE_TABLE.md: 1,048 mounted method/routes; all 73 remaining explicit coarse lists, effective module/action and every grant-layer blocked role. This records possible mismatches, including intentional security restrictions, rather than silently widening unrelated endpoints. Inventory test PASS 1 suite / 1 test; erp-r02-gate-20261017025902 removed.
- Full unfiltered diagnostic PG at current source: 85 passed suites / 1,937 passed tests, 130 migrations, 214.139 s, erp-r02-gate-20261017025419 removed, exit 0. It began before S-002 was authored and is not the final batch gate. v1-contract passes focused at HEAD and clean ad2eaa1; old failure remains unreproduced. Full clean-baseline comparison pending.
## Batch 5A resume - S-004 - 2026-10-17

- Schema inspection: deliveries has purchase_order_id and no project_id. Existing deliveries read model already uses a PO-derived projectExpression.
- Failing-first PG: procurement dashboard expected 200 received 500; full 48-role x 4-scope HTTP matrix found four 500 mismatches (procurement_manager/purchasing_mgr, company and explicit own-project seats). Delivery list/own-record/foreign-record test already passed.
- Fixed procurement widget ownership predicate to use the parent purchase order. No migration or resource rewrite needed.
- Fresh focused PG verification PASS 1 suite / 3 tests, matrix 192 cases / zero mismatches, 130 migrations, erp-r02-gate-20261017030056 removed, exit 0. The matrix preserves policy-based 403 outcomes rather than treating every role as entitled to a dashboard.
- S-005 diagnosis in progress: fresh scoped procurement_officer/storekeeper notification responses expose created_at as {} instead of an ISO string; corresponding two backend tests fail. Matching EN/AR UI regression reproduces React invalid-object-child error (6 expected red tests); no S-005 fix yet.
## Batch 5A resume - S-005 and v1 diagnosis - 2026-10-17

- Diagnosed S-005 from schema through payload: notification title/body are text; created_at is TIMESTAMPTZ and pg returns a Date. Scoped payload traversal converted Date to {}; sharedDate returned that invalid object and React rejected it as a child. Fresh throwaway tests reproduced created_at={} for both procurement_officer and storekeeper (2 red tests); EN/AR rendering reproduced the exact invalid-object-child exception (6 red tests).
- Scope filtering now preserves Date serialization without weakening record filtering. Date formatters safely reject non-Date objects. My Actions has localized EN/AR recovery and retry for unexpected render failures.
- Fresh PG PASS 1 suite / 2 tests, 130 migrations, erp-r02-gate-20261017030218 removed, exit 0; notifications and actions now return ISO timestamps and retain own project ID. Mock scope-filter PASS 1 suite / 2 tests, including timestamp preservation plus foreign-record exclusion. Focused frontend PASS 3 suites / 14 tests, including both roles x EN/AR, malformed data, recovery/retry and existing behavior.
- Clean ad2eaa1 full unfiltered PG PASS 84 suites / 1,934 tests, 216.063 s, 130 migrations, erp-r02-gate-20261017025850 removed, exit 0. The clean worktree uses an ignored junction to existing dependencies; tracked source status is clean.
- v1-contract.pg.test.js standalone: HEAD PASS 10/10 and clean ad2eaa1 PASS 10/10; both complete full-suite comparisons also PASS. Source file unchanged between ad2eaa1 and 897e823. Historic failing assertion is NOT REPRODUCED and cannot be recovered from the earlier filtered gate output; no evidence supports classifying it as a hotfix/5A/sweep regression, or as a pre-existing deterministic failure. No speculative v1 fix made. Final gate must retain complete failure output.
## Batch 5A resume - S-006 - 2026-10-17

- Failing-first RFQ header evidence: expected X-Total-Count '3', received null for owner and project-scoped procurement seat (2 failed / 1 passed tests). No fixture setup failure.
- Extracted one RFQ list SQL/filter builder and used shared queryPaginated in the route, preserving service array callers, line/vendor/quotation counts and stable descending ID order.
- Focused fresh PG PASS 1 suite / 3 tests: exact scoped totals, page-two no overlap, empty-page totals, status filters and implicit project scope. Full mounted GET table includes 448 routes / zero 5xx, actual array shapes and header values. 130 migrations; erp-r02-gate-20261017030435 removed; exit 0.
- docs/BATCH_5A_LIST_ROUTE_TABLE.md includes every GET, rather than a sampled list subset. It explicitly records other absent-header array responses and missing-record/denied cases as additional coverage gaps; it does not claim all lists have correct pagination or SQL totals.
- PG gate default is now unfiltered, preserving assertion detail automatically. The successful focused command used the new default without -Filter.
## Batch 5A resume - S-007 and Arabic report labels - 2026-10-17

- Failing-first UI: 3 tests failed with raw critical/high/medium/low, in_app/email/sms/whatsapp and English report tab/column labels. Dynamic report/enum contract initially found 320 missing locale keys.
- Priority and channel controls now use translateEnum without changing machine values. Added EN/AR labels for all 22 report definitions, their catalog columns, three packs and 19 automatic-report section titles; report tabs, headers, saved-view module labels and section headings resolve catalog keys while preserving business data.
- New report-contract guard is included in i18n:check: 164 report/enum keys x 2 locales, zero missing. Focused Arabic UI PASS 1 suite / 3 tests; i18n:check PASS; i18n:parity PASS 36 namespaces / 2,871 English keys.
- Native Arabic review and localization of generated narrative report lines/export documents remain unverified; this slice addresses labels and controls, not a claim of complete Arabic reports content.
## Batch 5A resume - reconciliation redesign - 2026-10-17

- Schema/service diagnosis: MIR decision increases PO accepted_quantity; GRN records that acceptance later and posts no additional usable stock. Supplier returns decrement both grn_lines.returned_quantity and PO acceptance. The old GRN-only checker therefore falsely flagged accepted MIRs awaiting receipt.
- First fixture attempt hit PostgreSQL inconsistent parameter types at numeric accepted/rejected subtraction. Inspected NUMERIC(15,3) schema and corrected explicit numeric casts; the next run reached the intended red: expected zero added violations, received one for both MIR-before-GRN and mixed posted/pending partial receipts. Two new stale/return checks were absent. These are intended behavioral red assertions, not repeated fixture retries.
- Acceptance now sums decided MIR acceptance plus legacy posted receipt quantities without MIR links, subtracting returns once; linked GRNs never add acceptance twice. Separate checks detect stale posted GRN snapshots and return-document/projection disagreement. Pending accepted MIRs without posted GRN are explicit workflow notices, not integrity failures. Read-only verifier only; no stored data repaired.
- Focused existing/new PG PASS 3 suites / 29 tests (before two final test additions); expanded reconciliation PASS 1 suite / 6 tests covers pending receipts, partial receipts, returns, stale receipts, rejected/cancelled records and genuine projection drift. Mock reconciliation PASS 1 suite / 3 tests.
- Disposable golden rehearsal PASS 18/18 checks, zero violations, zero pending receipts, 130 migrations; seed guard refused non-staging target; fixture seed exit 0; erp-r02-gate-20261017030948 removed; exit 0. No existing demo environment was accessed.
- Current final gates already run: backend mock 67/67 suites, 1,110/1,110 tests; frontend 42/42 suites, 341/341 tests; i18n check/parity (36 namespaces, 2,871 English keys), API lint and lint:guards PASS. Root CI build PASS after sandbox spawn EPERM required an elevated local rerun. Docker test stage PASS 65 suites / 1,083 tests; 91 PG suites / 1,962 tests skipped in that stage, not represented as PG execution; its two repo-context suites are covered by host mock gate. FULL PG final remains RUNNING; no pass claimed.
## Batch 5A resume - report hygiene - 2026-10-17

- Added explicit root-anchored ignore entries for docs/REVIEW_REPORT_2026-10-14.md and docs/CODEX_AUDIT_REPORT.md. Local copies are preserved; neither file was read, edited, staged or committed during this resume.
- git ls-files -- <both excluded paths> returned no tracked paths. git check-ignore -- <both excluded paths> returned both exact paths. Temporary label-generation script removed after generating locale catalogs; no dependency manifests, lockfiles or env files changed.
- Complete list inspection: 448 GET rows; 254 responses contained array fields; 81 of those lacked X-Total-Count. This includes fixed-size catalogs/nested arrays and needs route-specific classification, not 81 asserted product defects. RFQ's exact scoped header/page contract is verified. Coarse inventory remains complete at 73 explicit lists; unrelated privileged restrictions were preserved.
- Final FULL PG gate remains in progress; original v1-contract failure remains unreproduced. No pilot, sweep clone or existing demo operation was performed.
## Batch 5A STOP - aggregate-isolation integration - 2026-10-17

- Full unfiltered final PG FAILED: 90 passed / 1 failed suites; 1,956 passed / 1 failed tests; 91 / 1,957 total; 215.101 s; 130 migrations; erp-r02-gate-20261017031051 removed, exit 1. v1-contract passed (9.941 s). aggregate-scope.pg.test.js:101 expected []; received 21 unexplained identical responses after Date serialization stopped masking shared timestamp-bearing data.
- Schema/source diagnosis found real indirect workforce, payroll and alert ownership gaps alongside shared catalogs. Fresh failing-first tests showed scoped laborer/payroll queries returning own + foreign + unassigned/company records. Follow-up scopes daily_laborers through project-linked laborer records; payroll_periods/details only when all salary allocations are inside the caller scope and sum to the header total; replenishment_alerts only through an owned PO. Documented 17 verified shared-catalog or explicitly organization-scope responses; did not exempt sensitive payroll/labor/alert records.
- Second post-fix attempt, focused new-directory-scope + aggregate-scope PG, FAILED: 1 passed / 1 failed suites; 5 passed / 1 failed tests; 130 migrations; erp-r02-gate-20261017031708 removed, exit 1. All three new ownership tests pass; aggregate-scope.pg.test.js:101 still expects [] and receives ['/api/suppliers','/api/clients','/api/organizations/team','/api/team','/api/v1/companies/'].
- STOP under the user two-failed-attempt rule. No third attempt; no further application edits/gate retries. Updated source and failing gate are checkpointed as incomplete, not all-green. Previous mock/frontend/i18n/lint/build/Docker/golden results were run before this follow-up; backend-related final gates have NOT been rerun on it.
- Remaining diagnosis/next action: current aggregate fixture deliberately shares the same client and supplier across both projects, and v1 companies aliases clients. Team lists read identity assignments without an explicit project filter; identity reads must remain intact for authentication. Resume with distinct foreign directory records plus foreign/company team seats and exact ID/total assertions before changing list scoping or classifications. Do not simply allowlist these five.
- No protected environment or env file touched. Both excluded reports remain preserved, ignored and unstaged. Full unfiltered outputs retained in .batch5a-pg-final.log and .batch5a-scope-integration-green.log; the latter filename is not a passing claim. Historical v1 failure remains unreproduced. STATE.md contains exact blocker and next action.


## RUN C2 checkpoint - Gate C owner-ceo diagnosis and low stock - 2026-10-18

- Target guard and read-only demo DB preflight succeeded for `erp-demo-20261017` / `construction_erp_demo`; project codes A/B/C resolve to IDs 1/2/3. The first inline PowerShell command failed at shell parsing before execution (quoting error); replaced by `.scratch-company-demo/c2-preflight.js`, which completed with exit 0. No SQL from the failed command reached PostgreSQL.
- Approval-limit source inspection: `role_action_approval_limits` is applied by gated monetary MCP actions at approval time. `issue_purchase_order` queues `finance_manager` (`agentPolicy.requiredApproverRole`), not `owner_ceo`. The public pending readback is `/api/agents/requests?status=pending`; this surface cannot create an owner_ceo wait state. C2 owner-ceo item stopped only; no PO or approval-limit configuration was changed.
- Approved C-INVENTORY-001 exception completed with `node .scratch-company-demo/c2-low-stock.js` -> exit 0, exactly 2 target stock rows updated, in one transaction after verifying database identity and stable `(warehouse, project, item)` keys: Project A `DEMO-MAT-023` quantity 75 / reorder 100; Project B `DEMO-MAT-021` quantity 0 / reorder 1. No amount, status or key changed.
- Readback `node .scratch-company-demo/final-states.js` -> exit 0: low-stock alert present; six of nine requested states currently present. Project B retention remains pending; owner_ceo step unavailable; rejected DLV-00003 remains without return by accepted C-PROC-002 decision.
- Gate C is still in progress. Back-dating, full five-module reseed, final census, Gate D, documentation finalization and commits are outstanding.


## RUN C2 checkpoint - Project B retention - 2026-10-18

- First `node .scratch-company-demo/c2-retention.js` attempt exited 1 after the real API created the contract and valuation invoice. It attempted `draft -> issued`; the transition endpoint returned HTTP 400. Code inspection confirmed the allowed lifecycle is `draft -> approved -> issued`. The script was corrected to use those two authorized API transitions; existing records were reused by title/description. No raw SQL writes occurred in this attempt.
- Corrected `node .scratch-company-demo/c2-retention.js` -> exit 0. Contract `CC-00001` (`DEMO-CONTRACT-B-RETENTION-001`) at 10%; client valuation `INV-0005` (`DEMO-RETENTION-B-001`) gross 100,000 EGP, retention 10,000 EGP, net invoice 90,000 EGP; transitioned through approved and issued, then settled by AR receipt `DEMO-RETENTION-B-RCPT-001` for 90,000 EGP. Finance-manager API recorded 10,000 EGP held against the invoice; release remains 0.
- Idempotency rerun `node .scratch-company-demo/c2-retention.js` -> exit 0; contract, invoice, payment and retention were all reused, with no new rows. Project B public readback is `held=10000, released=0, balance=10000`; `.scratch-company-demo/final-states.js` -> exit 0, seven of nine census states present (low-stock and Project B retention now present).
- Still missing: owner_ceo approval wait state (unavailable from the configured monetary approval tool mapping); a return linked to rejected `DLV-00003` (accepted C-PROC-002 limitation). Timestamp-only back-date, five-module created=0 rerun, before/after amount/status digest, complete document-number census and Gate D remain NOT RUN.


## RUN C2 Gate C closeout - 2026-10-18

- Exact target only: `erp-demo-20261017` / `construction_erp_demo`, UI 8092 and PostgreSQL 55442. No pilot/clone, reset, external send, credential output or application/product route change. Demo-only seed fixture dates were aligned to the authorized back-dated documents in `backend/src/scripts/company-demo-procurement.js` and `company-demo-site.js`; these changes do not alter product routes or business rules.
- Gate C final five-module rerun: masters `npm.cmd --prefix backend run seed:company-demo:masters` exit 0, created 0; procurement after correcting its date stable keys `npm.cmd --prefix backend run seed:company-demo:procurement` exit 0, created 0; finance `npm.cmd --prefix backend run seed:company-demo:finance` exit 0, created 0; HR `npm.cmd --prefix backend run seed:company-demo:hr` exit 0, created 0; site/QHSE after correcting report-date stable keys `npm.cmd --prefix backend run seed:company-demo:site-qhse` exit 0, created 0.
- Diagnosed interrupted attempts: procurement initially returned HTTP 400 because its idempotency key was the date changed by back-dating; the attempted POST added no delivery, and readback remained three. Site/QHSE initially reported created=3 for the same reason; readback remained three reports because the API idempotency key returned the original three. Seed fixture dates were aligned and both failed created=0 criteria now pass. The back-date helper's first three trial transactions rolled back on script/query issues (missing parent project_id in indirect digest; untyped unused SQL placeholder; excess bind parameter); each was diagnosed from schema/query construction before the successful transaction.
- Back-date transaction: `node .scratch-company-demo/c2-backdate.js` exit 0; 134 project-owned rows across 31 table families, changing only created_at/updated_at, approved document dates and payment_date. Audit/action request timestamps, amounts, statuses and keys were not updated. Observed created_at ranges: Project A 2026-03-17..2026-09-14; Project B 2026-02-19..2026-10-09; Project C 2026-10-04..2026-10-17. Project progress readback remains A 55%, B 90%, C 5%.
- Amount/status/key digest: before/after `87a85c2d9aaf262c08aa332c6ac6ab189531c187af204beff299b23f079398f5`, 115 table families; `node .scratch-company-demo/c2-backdate.js --digest` exit 0 after reseed, identical.
- API census: `node .scratch-company-demo/c2-census.js` exit 0. Clients 3, projects 3, suppliers 6, subcontractors 2, materials 30, warehouses 2, cost codes 12, phases 12, milestones 9, locations 9, BOQ 3 sections/15 items, team seats 32. Procurement PR 12, RFQ 4, quotes on RFQ-00001: 3, PO 10, DLV 3, MIR 3, GRN 2, supplier returns 1. Finance client invoices 5, AR receipts 3 (240,000 EGP), supplier invoice 1, AP payment 1 (43,000 EGP). HR employees/attendance 25/25, leaves 4 (2 approved/2 pending), inductions 3, payroll 1 period/25 lines. Site reports 3, inspections 3, open NCR 1, incident 1, permit 1, RFI 1, variation 1, project settings 3.
- Nine-state census readback: 7/9 present (INV-0004 overdue; INV-0002 partially paid; RFQ-00001 award pending with three quotes; two low-stock alerts; NCR-2026-0001 open; VAR-0001 workflow-linked). Missing owner_ceo wait state is an item-only stop: approval limits apply to gated monetary agent tools; `issue_purchase_order` requires finance_manager, and no mapped document type waits on owner_ceo. PR-00001 remains draft. Accepted C-PROC-002: DLV-00003 / MIR-00003 remains rejected with no return. Existing SRN-00001 is separately linked to GRN-00002, not DLV-00003.
- Project B retention created via authenticated APIs: CC-00001 at 10%; INV-0005, 100,000 gross / 10,000 held / 90,000 net; invoice paid by AR receipt DEMO-RETENTION-B-RCPT-001 for 90,000. Public retention readback: held 10,000, released 0, balance 10,000. A repeat helper run reused contract/invoice/payment/retention with zero new rows.
- Gate C: data counts and reseed/digest criteria PASS; the owner_ceo state is unavailable as requested and C-PROC-002 is accepted. Gate D is next; no D API sweep, invariants, Playwright crawl, Gate E flows or Gate D counts have run as of this checkpoint.
# 2026-10-18 - RUN C2 Gate D stop checkpoint

- `node .scratch-company-demo/c2-invariants.js` exit 1: collected 240,000 EGP equals client AR receipts only; AP payments are separately 43,000 EGP; unclassified receipts 0. AR open 270,000 vs GL receivable 180,000 (fail); AP open 43,000 vs GL payable credit 67,500 (fail). No overallocated invoices, PO/delivery/GRN quantity mismatches, negative stock, and A/B/C project dashboard reads returned HTTP 200.
- Read-only `node .scratch-company-demo/c2-finance-diagnosis.js` exit 0 attributes the AR difference to paid/allocated INV-0005 (90,000 EGP) lacking its client-invoice GL posting. AP ledger rows show GRN accrual credits 72,000, supplier invoice cost credit 43,000, supplier payment debit 43,000, and supplier return debit 4,500; GL payable credit 67,500 vs aging 43,000. These are logged defects; no fixes or data changes.
- `node .scratch-company-demo/c2-api-sweep.js` exit 0: all 38 logins succeeded; 1,444 requests (38 login + 1,406 GET); 523 2xx, 883 403, 0 other 4xx, 0 500/other 5xx, 0 transport failures. No allowlisting.
- `node e2e/c2-demo-ui-crawl.js` exit 1: 76 account/locale jobs, 0 UI logins, pages/routes, React crashes, HTTP 500s, or captured request failures. All login-navigation waits timed out; the single-account UI showed `Failed to fetch`, while API login succeeded. Cause remains unexplained, so stopped; locale and route coverage unverified. Gate E and later flows NOT RUN. No product changes.

# 2026-10-18 - RUN F AR and approval verification

- Target guard/database identity: `erp-demo-20261017` / `construction_erp_demo`; API health HTTP 200. Docker engine inspection was unavailable (engine pipe Access denied), so no Docker management command was run. Product source unchanged.
- Reproduced `C-FIN-AR-001` HIGH. Plain `POST /api/invoices` created sent `INV-0006` EGP 1,200 and posted `JE-00016`; receipt closed AR and GL delta 0. Contract valuation/retention created `INV-0010` gross 1,000 / retention 100 / net 900 as draft. `GET /api/invoices` moved it to overdue without an invoice JE; receipt then produced only `JE-00023` (900), leaving invoice open 0 vs GL receivable net -900, delta +900. Transition to issued after paid returned 400. Code path: `routes/invoices.js` GET recalculation bypasses `glPosting.syncInvoicePosting`; `routes/payments.js` accepts and pays the draft/overdue row; `financeEngine.transitionInvoice` refuses paid→issued. `INV-0005` audit/amount/contract fields match this path shape (historical GET itself is inferred, not logged).
- Plain draft `INV-0008` EGP 1,500 transitioned approved→issued through `POST /api/finance-ledger/invoices/:id/transition`, posting `JE-00020`; receipt left subledger and GL both 0 (delta 0). Supplemental full cert workflow `INV-0007` issued correctly (JE-00018 Dr/Cr 1,000; net AR 900 plus retention 100 matches GL); supplemental draft-receipt `INV-0009` also omitted invoice posting.
- `GET /api/approval-limits`: HTTP 200, 35 enabled EGP rows. All 35 are in `docs/CLOSEOUT_LOG.md`; roles are accountant, accountant_ap, finance_manager, owner, admin across all seven monetary actions. PO issue limits are 100K / 100K / 1M / 1B / 1B respectively. Owner/admin can approve above 1M; owner user 1 approved request #1 for PO-00012 (1.1M) as a different account from maker user 37. Request execution HTTP 200/success, status `executed`; PO workflow instance 9 started, PO remains draft awaiting its separate workflow. No limit changes.
- Counts: requested three paths created INV-0006, INV-0010, INV-0008 and three receipts; two supplementary controls created INV-0007 and INV-0009 and two more receipts. Five invoices, five client receipts, three client_invoice postings, two reproduced omissions. No suite/build/full closeout gate or Docker test stage run. No reset, code changes, push, or pilot/clone contact.

## 2026-10-20 - Phase B continuation (B5/B6/B7) closeout

- B5: fix commit `7e9619a` (workflowEngine.js PRIVILEGED_ROLES + b5-pr-owner-ceo.test.js). Red-first: 3 failed against the pre-edit engine; green 4/4; workflow-engine regression 25/25. PG deferred.
- B6: analysis-only entry in STATE.md; no code change (C-PROC-002 rejected-delivery return needs an owner decision first).
- B7: commit `b1cf4de` (approvalLimits contract test + company-demo-approval-limits.js + --approval-limits seed stage). Helper tests 5/5. Demo stage NOT RUN (demo stack down: 127.0.0.1:55442 refused; Docker engine unavailable). Production limits: owner decision, not configured.
- Standing deferrals: B1 repair-script dry run and `--apply` (awaiting owner approval + demo stack), all PG suites, lint:api this session, full PG gate.

## 2026-10-20 - Phase C closeout

- Before/after: raw-error-message 485 -> 374 (scope files 103 -> 0); inlineBranches 82 -> 53 (C3 screens 31 -> 0); hardcodedEnglish 0 -> 0; hardcodedFormat 0 -> 0; rawEnumRendering 1 -> 1 (Handover.js, out of scope); prompts 68 unchanged (Phase 6).
- Commits: c783004 (C2 backend), 3a66e3d (C2 frontend), 901c573 (C3), 0ba4a98+56d5b7e (C4 + build-gate fix), 30d23a5 (C5), f3ccf23 (C6 review pack).
- Defects found by the screenshot gate and fixed in-scope: Approvals/Payroll missing localizedName imports (compile-error overlay); SiteWorkspace crash on non-object workspace payload; unused-locale build failure on the 8092 demo build.
- Open after Phase C: full PG gate (all .pg suites incl. the new C5 matrix), B1 repair-script dry run/--apply on construction_erp_demo, --approval-limits demo stage, owner visual review, native Arabic review, C5 external-portal role-map decision.

## 2026-10-27 - Remote batch 0-4 session, Batch 0 (environment)

- Base `dd86ab5` on `claude/erp-closeout-batches-0-4-qvzg2x` (== `closeout/batch-a-to-6`). Order per `docs/prompts/REMOTE_BATCH_0_4_PROMPT.md`: Batch 0 -> 1 -> 3 -> 4 -> 2.
- Docker daemon unavailable in this sandbox; used the pre-installed local PostgreSQL 16 service instead (`pg_ctlcluster 16 main start`). Throwaway DB `erp_closeout_test` created. `backend/node_modules` installed via `npm ci` (445 packages, exit 0).
- `npm --prefix backend run migrate` with `DB_*`/`JWT_SECRET`/`TEST_PG=1` in the process env only: exit 0, 130 applied. Rerun: exit 0, 0 applied / 130 already applied (repeatable). Highest migration `0068`; next new one is `0069`; `0030` confirmed still a gap.
- `.github/workflows/ci.yml` script references checked against `backend/package.json`, `frontend/package.json`, root `package.json`: all exist, no drift. Correction to the remaining-plan prompt: `lint:api` is a frontend script (`frontend/scripts/api-client-guard.js`), run as `npm --prefix frontend run lint:api`.
- No remote CI triggered (push approval not sought). Proceeding to Batch 1.

## 2026-10-27 - Remote batch 0-4 session, Batch 1 (finance correctness)

- C-FIN-AR-001 was already fixed before this session (`d5cf55c`, 2026-10-19): read-only GET derivation, `ISSUED_FAMILY_STATUSES` gate, `invoice_not_issued` payment refusal. No code change needed.
- Its regression suite `b1-invoice-money.pg.test.js` had never run against real PG. First run: 4/6 failed — all three distinct failures were pre-existing bugs in the test file itself (a `project.id` typo, a `gl_account_map`-join ambiguity against the intentionally provisional default account seed, and a PUT-bypass test using a status value the route's own Joi allowlist already blocks). Fixed all three in the test file only; reran: 6/6 PASS.
- AP mismatch (RUN D2: subledger 43,000 vs GL payable 67,500) diagnosed as NOT a defect: (a) unbilled GRN liability (GR/IR), (b) the demo seed used the generic unlinked `/api/payments` route instead of the reconciling payment-batch workflow. New `b1-ar-ap-invariant.pg.test.js` proves the AR invariant, the payment-batch reconciling path, and the full AP delta explanation (2000 + 430 - 400 = 2030, both ways) on real PostgreSQL. `docs/CLOSEOUT_GAPS.md` updated with the full diagnosis and code references.
- Demo-repair script for the AR side (`repair-demo-ar-postings.js`) already existed; not run (no demo stack, needs owner approval). No AP-side repair script needed (GL postings are correct; only the demo invoice's own status would need re-paying through the proper flow against the demo stack, out of scope).

## 2026-10-27 - Remote batch 0-4 session, Batch 3 (Phase 1 security re-audit)

- Audited all 15 unchecked Phase 1 boxes against code first: 13 already implemented (file:line evidence in STATE.md), 2 genuinely open.
- Implemented: audit denial logging + ip_address/request_id on audit_events (`39217d2`); MFA design stub, columns + doc (`82ed7fc`); AV-scan queue stub (`18c5ce4`); converted the 8 single-site raw-error-message files, baseline 374->366 across 40->32 files (`62e42db`).
- Deferred, recorded not silently dropped: the remaining 366 raw-error-message sites (32 files, led by qhse.js/hse.js/doccontrol.js/schedule.js/portal.js/site.js) - mechanical but large, out of this batch's remaining budget; documents.js's thin audit-call coverage (2 sites) relative to its mutation surface.

## 2026-10-27 - Remote batch 0-4 session, Batch 4 (Phase 4 test infrastructure)

- All five items already built by an earlier session under labels B4 (concurrency, constraints)/B5 (OpenAPI contract)/B6 (permission matrix), found via each file's own header comment and independently confirmed by reading the files directly. No new test files needed; nothing rebuilt.
- Verification: confirmed file existence, spot-read headers, syntax-checked all 100 .pg.test.js files (0 errors) - collect-only, no execution (none of these tests have ever run against real PG before this session; actual pass/fail evidence is Batch 2's job).
- docs/CLOSEOUT_GAPS.md Phase 4 section updated to verified-by-code.

## 2026-10-27 - Remote batch 0-4 session, Batch 2 (final gate) - GREEN after triage

- Full real-PG suite (test:pg, run once): first run 10 suites/11 tests failed out of 100/2099. Root-caused each via direct reproduction: 3 genuine product defects (business-rule errors thrown without .status in procurementService.js/inventoryEngine.js, causing misleading 500s; a stale-status bug in financeEngine.computeLifecycleStatus after a payment void) and 9 pre-existing test-file bugs. All fixed; all 10 suites reconfirmed green (individually, or by test name for the one with a rerun-collision risk).
- Full backend mock suite (run once): 1 suite/2 tests failed (stale static-check assertions in inventory.test.js predating already-shipped warehouse CRUD routes). Fixed; reconfirmed green.
- lint:guards, frontend i18n:check, i18n:parity, lint:api: all green on first run.
- Commits: fda42d4 (PG triage), 6fd3dc6 (mock triage), plus this docs commit. Full session commit list and gate table in STATE.md.
- NOT RUN: demo-stack items (B1 repair --apply, --approval-limits stage), remote CI.

## 2026-10-27 - Session F: F1 + F2 (hardening, error contract)

- F1: denial-audit dedupe (bounded, 60s window); MIR-already-decided 400->409 review fix; svcError typed throws (~125 sites, 6 new EN/AR codes); document mutations on auditedMutation + ip/request id for all auditedMutation callers.
- F2: raw error-message route sites 366 -> 0 via routeFail (32 files); `upload_rejected` EN/AR key.
- Focused tests: f1-denial-dedupe 4/4, f1-typed-service-errors 18/18, f1-documents-audit 9/9, f2-error-contract 27 groups pass (3 groups dropped, see STATE.md).
- NOT RUN: all suites, build (deferred to Session T).

## 2026-10-27 - Session F: F3 (portal grants, rejected-delivery record, decisions)

- F3: portal grants 0072 + family-based data gates + LandingRedirect; C-PROC-002 supplier-collection record 0073 (service, route, audit fixture, UI, EN/AR); owner_ceo census item dropped (docs); approval-limits decision sheet written.
- Focused tests: f3-portal-family 19/19, f3-mir-supplier-collection 8/8, frontend portalFamily + Sidebar 32/32.
- NOT RUN: all suites, build, PG files (nav-visibility.pg.test.js edited, node --check only).

## 2026-10-27 - Session F: F4 (Arabic PDF, inline branches) + final report

- F4: production Arabic PDF (Chromium + bundled fonts, fails closed), CSV hygiene tested; inlineBranches 53->0 and rawEnumRendering 1->0 via shared helpers/enum keys; ARABIC_REVIEW_PACK regenerated (NOT a native sign-off).
- Final static checks run once: lint:guards --update (baseline wrote; raw-error-message {} ), i18n:inventory (baseline), i18n:parity ok (37 namespaces, 3072 keys); i18n:check ok (run mid-F4, not at the very end).
- NOT RUN: all suites and build (deferred to Session T).

- 2026-11-02: role testing + DEMO data partially done (see TEST_REPORT.md). Remaining: access matrix run, UI pass, open items 1-7, gates.

- 2026-11-02: role-testing follow-up done except live deploy of the new code (blocked) and re-running failed seed steps; see TEST_REPORT.md.

- 2026-11-02: owner decisions 1-5 implemented and deployed (backend); frontend rebuild + full-suite re-run pending; see TEST_REPORT.md.

## 2026-12-28 - Hardening phases 0-8 (owner approved)

- Code complete on `closeout/batch-a-to-6`, local only. Done, not done, decisions and gaps: top of `STATE.md`. Results: end of `docs/CLOSEOUT_LOG.md`.
- New reference: `docs/ROLES_AND_APPROVALS.md` (tabs of every role, approval chains).

## 2026-12-29 - Daily-work UI finished and checked (cloud session)

- Branch `feature/daily-work-ui`, pushed, not deployed, no pull request. Summary, gaps and decisions: top of `STATE.md`. Form results: top of `docs/FORM_CHECK_FINDINGS.md`.

## 2026-12-29 - Essential screens (owner approved)

- Project access per user, warehouses and transfers, locations, quantity review, guarantees and insurances, claim reject/withdraw, credit note void, batch cancel, three small form fixes. Branch `feature/daily-work-ui`, pushed, not deployed. No migration. Details: top of `STATE.md`.

## 2026-12-29 - Pull request 62 and owner approvals 1-5

- Draft pull request 62 (`feature/daily-work-ui` to `main`). Migration 0100 gives the approved permissions; two names-only lists; a payment claim picks its contract. Not merged, not deployed. Details: top of `STATE.md`.

## 2026-12-29 - All remaining screens and small fixes (owner approved)

- The screens and fixes listed as items 12 to 14 at the top of `STATE.md`, on `feature/daily-work-ui` (pull request 62). Migrations 0101 and 0104. Not merged, not deployed.
- 2026-12-29: second owner approvals (migration 0105) built and tested; see STATE.md item 15.

- 2026-12-29: owner decisions of STATE.md item 16 (migration 0106) built and tested; merge of pull request 62 approved, deployment not.
