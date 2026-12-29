# Live form check

## Triage (2026-12-29)

`ui/forms` is merged. The forms with findings were rerun on the merged code and after each fix. The raw list further down is the original, older run.

**Real, fixed**
- Dates shown a day early when editing; optional amounts and employee status (from `ui/forms`).
- A double click saved two records.
- Browser alerts and raw server English on a refused save.
- Inline forms had no visible labels.
- Emptied fields stayed stored on edit (assets, maintenance, organizations, variations, recipes, cost codes, client contracts).
- An empty required field went to the server with no message.
- Admin, budget, forecast and safety record forms kept the last entry after saving.
- A typed site-visit action item was lost unless "+" was pressed.
- English in Arabic: safety checklist, priority "normal", built-in document categories.
- Database numbers replaced by lists (document location and organizations, certificate document and MIR, payment batch supplier invoice, cost codes); the amount of a posted invoice is locked in the window.
- Found by the reruns: the subcontract work-verification list was refused to everyone; the approval limits list did not load.

**False alarms or intended**
- A posted invoice cannot change its amount (ledger rule).
- One daily report per project per day; one attendance per employee per day; one payroll period per month; one quote per vendor; one delegation per pair.
- Rfq invite (3 rows) and bulk units (16 rows) from one double click: one request each, one row per vendor or unit.
- "Arabic label in English: الاسم العربي" and similar: the Arabic-name fields are deliberately labelled in Arabic. Confirm with the owner.
- "English option in Arabic": names typed by users or in the test data (work packages, vendors, locations).
- Tax ID is the company's tax number, not a database id. Commitment adjustment reason is stored (`commitment_adjustments`).
- Payroll and invoice-payment windows stay open on purpose to show the result.

**Real, not fixed**
- A new payment application asks for the contract number; accountant_ar and contracts_manager still type a supplier invoice or cost code number (they may not read those lists).
- Client contract retention and advance % cannot be emptied (type 0).
- Numbering revision prefix (max 5) and maintenance interval (whole number) are only checked by the server.
- A few file pickers and the RFI work package have visible text that is not linked to the field for screen readers.

**Not verified by the runner**
- Retention release, schedule resource assignment (no resource in the test data), BOQ item reopen, stock issue and adjustment (moved to `/inventory/documents`; the page was opened, not submitted). Their server rules have their own tests.
- New project wizard: the runner cannot finish it; checked separately in English and Arabic, project created.

## Raw findings of the first run (2026-12-28)

Produced by the runner on branch `ui/forms` (`frontend/e2e/forms-live.spec.js`, `forms-dialogs.spec.js`): every form is filled in a real browser against a throwaway PostgreSQL and compared with what was stored. The run was stopped part-way at the owner's request.

**Read this first:** the problems below are the runner's raw output and are NOT triaged. Some may come from the runner's own test values or fixtures (for example a refusal of a business rule), and some may already be fixed on `ui/forms` or `feature/daily-work-ui`, because the run used an older state of the code. Confirm each one before changing code. A form that is not listed was not run.

## Forms: filled, saved, compared

106 run: 73 without a reported problem, 33 with at least one.

**No problem reported:** api-token, attendance, award, boq-section, budget-version, building, calendar, calibration, capa, client, correspondence-amend, correspondence, credit-note, daily-report-measurement, daily-report, delegation, delivery, document, emergency-drill, equipment-inspection, forecast-version, handover-asset, hse-inspection, incident, induction, instruction-close, instruction, invoice-payment, invoice-void, item-delete, item, itp, jsa, labour-payment, legal-document, mock-up, ncr-resolve, ncr, near-miss, payment-application, payroll, permit, phase, punch-item, purchase-order, purchase-request, qaqc-certificate, qhse-incident, qhse-inspection, quality-test, quotation, rfi, rfq, risk-assessment, saved-view, schedule-activity, schedule-budget, schedule-progress, subcontract, submittal, supplier-delete, supplier-invoice, team-member, toolbox-talk, transmittal, user, warranty-claim, warranty, wir, wo-completion, wo-equipment, wo-labor, work-order-cancel.

| Form | Reported problems |
|---|---|
| asset | edit does not show Purchase Date: typed 2027-03-09, shows "2027-03-08"<br>cleared but still stored: Purchase Cost, Hourly Rate, Daily Rate |
| boq-item | locator.click: Timeout 4000ms exceeded. Call log: - waiting for locator('tr, .card, [data-item-id]').filter({ hasText: 'Z07q ' }).last().locator('button:has(svg.lucide-square-pen), button:has(svg.lucide-pen)').first()  |
| bulk-units | typed but not stored: Start Floor = 7 |
| client-contract | edit does not show Contract date: typed 2027-03-09, shows ""<br>edit does not show Start date: typed 2027-03-10, shows ""<br>edit does not show End date: typed 2027-03-11, shows ""<br>changed but not stored: Original value * = 21<br>changed but not stored: Contract date = 2027-03-20<br>changed but not stored: Start date = 2027-03-21<br>cleared but still stored: Client ID, Title, Retention %, Advance %, Advance amount, Notes |
| commitment-adjustment | typed but not stored: Reason = Z11q 3 |
| cost-code | cleared but still stored: Level |
| delivery-receipt | locator.waitFor: Timeout 5000ms exceeded. Call log: - waiting for locator('main form.card').last() to be visible  |
| employee | sent status = inactive, stored active<br>typed but not stored: Status = inactive<br>edit does not show Hire Date: typed 2027-03-10, shows "2027-03-09"<br>edit does not show Status: typed inactive, shows "active"<br>clearing refused: PUT /api/hr/employees/2 400 {"success":false,"error":"\"salary\" must be a number","error_code":"validation_error","error_params":{"field":"salary"}}<br>cleared but still stored: Department, Designation, Email, Phone, Basic Salary |
| expense | edit does not show Date *: typed 2027-03-05, shows "2027-03-04" |
| invoice | edit does not show Issue Date *: typed 2027-03-05, shows "2027-03-04"<br>edit does not show Due Date: typed 2027-03-06, shows "2027-03-05"<br>change refused: PUT /api/invoices/2 409 {"success":false,"error":"This invoice is already posted to the ledger; void it and issue a new one instead of changing its amount","error_code":"invoice_posted","error_params":{}}<br>changed but not stored: Amount (EGP) * = 1513.75<br>changed but not stored: Issue Date * = 2027-03-15<br>changed but not stored: Due Date = 2027-03-16<br>changed but not stored: Description = Z06qb 16 |
| laborer | clearing refused: PUT /api/hr/laborers/2 400 {"success":false,"error":"\"daily_rate\" must be a number","error_code":"validation_error","error_params":{"field":"daily_rate"}}<br>cleared but still stored: Daily Rate, Phone |
| maintenance | edit does not show Scheduled date *: typed 2027-03-08, shows ""<br>edit does not show Next due date: typed 2027-03-09, shows ""<br>cleared but still stored: Description, Maintenance type, Priority, Interval, Interval unit, Estimated hours, Estimated cost, Assigned technician, Actual hours, Actual cost, Completion notes |
| milestone | cleared but still stored: Achieved Date |
| numbering | refused: PUT /api/docs/numbering/1 500 {"success":false,"error":"The request could not be completed","error_code":"internal_error","error_params":{"request_id":"eed81549-1a8d-41b0-a403-d7b3f2084df2"}} |
| organization | cleared but still stored: Contact person, Email, Phone, City |
| payment-batch | relation "payment_batch_lines" does not exist |
| ppe | locator.click: Timeout 4000ms exceeded. Call log: - waiting for locator('main').last().getByRole('tab', { name: /^\s*PPE\s*(\d+/\(\d+\))?\s*$/i }).or(locator('main').last().getByRole('button', { name: /^\s*PPE\s*(\d+/\(\d+\))?\s*$/i })).or(locator('main').last().getByRole('link', { name: /^\s*PPE\s*(\d+/\(\d+\))?\s*$/i })).first |
| project-edit | edit does not show Start Date: typed 2027-03-12, shows "2027-03-11"<br>edit does not show Expected Completion: typed 2027-03-13, shows "2027-03-12" |
| project-wizard | locator.click: Timeout 4000ms exceeded. Call log: - waiting for locator('main').last().getByRole('button', { name: /Create Project/i }).last()  |
| recipe | cleared but still stored: BOQ item ID, Output description, Output unit, Notes |
| reservation | refused: POST /api/warehouses/reservations 400 {"success":false,"error":"Insufficient available stock: 0 available, 12.5 requested","error_code":"insufficient_stock","error_params":{}} |
| retention-release | page.waitForTimeout: Target page, context or browser has been closed |
| rfq-invite | typed but not stored: Spare vendor = true |
| schedule-resource | locator.click: Timeout 4000ms exceeded. Call log: - waiting for locator('[role=dialog] form').last().locator('.modal-footer .btn-primary, .form-actions .btn-primary, button[type=submit], .btn-primary').last() - locator resolved to <button disabled type="submit" class="btn btn-primary">Add assignment</button> |
| site-visit | typed but not stored: Action Items = Z04q 5 |
| stock-adjustment | edit does not show Lines (JSON array) *: typed [{"material_id":6,"quantity":-2.5}], shows "[{\"material_id\":6,\"quantity\":\"-2.500\"}]"<br>cleared but still stored: Project ID, Reason, Notes |
| stock-issue | edit does not show Lines (JSON array) *: typed [{"material_id":6,"quantity":2.5}], shows "[{\"material_id\":6,\"quantity\":\"2.500\"}]"<br>cleared but still stored: Project ID, Reason, Notes |
| subcontract-verification | locator.click: Timeout 4000ms exceeded. Call log: - waiting for locator('tr, .card, [data-item-id]').filter({ hasText: 'SC-F1' }).last().getByRole('button', { name: 'Edit' }).first()  |
| supplier | changed but not stored: Price = 1524.75<br>changed but not stored: Lead Time = 1525.75<br>changed but not stored: Notes = Z02qb 26 |
| unit | locator.click: Timeout 4000ms exceeded. Call log: - waiting for locator('tr, .card, [data-item-id]').filter({ hasText: 'Z013q ' }).last().locator('button:has(svg.lucide-square-pen), button:has(svg.lucide-pen)').first()  |
| variation | cleared but still stored: Description, Time impact (days), Recommended amount |
| wo-material | locator.click: Timeout 4000ms exceeded. Call log: - waiting for locator('main').last().getByRole('tab', { name: /^\s*Material\s*(\d+/\(\d+\))?\s*$/i }).or(locator('main').last().getByRole('button', { name: /^\s*Material\s*(\d+/\(\d+\))?\s*$/i })).or(locator('main').last().getByRole('link', { name: /^\s*Material\s*(\d+/\(\d+\))?\ |
| work-order | edit does not show Planned Start: typed 2027-03-06, shows "2027-03-05"<br>edit does not show Planned End: typed 2027-03-07, shows "2027-03-06" |

## Dialogs: labels, defaults, required fields, keyboard, Arabic

82 run: 6 without a reported problem, 76 with at least one.

**No problem reported:** expense, legal-document, ncr, qhse-incident, quality-test, warranty-claim.

| Form | Reported problems |
|---|---|
| api-token | runner: locator.innerText: Error: strict mode violation: locator('main') resolved to 2 elements: 1) <main class="main-content">…</main> aka getByRole('main').first() 2) <main dir="ltr" class="page-container admin-workspace">…</main> aka getByRole('main').nth(1) |
| asset | a refusal shows the raw server text<br>Arabic label in English: الاسم العربي * |
| attendance | a refusal shows the raw server text<br>required fields only is not accepted: "The request could not be completed" |
| boq-item | a refusal shows the raw server text<br>English option in Arabic: SEC-001 - Y05q 2, SEC-002 - Y05qr 22<br>Arabic label in English: الوصف العربي * |
| boq-section | a refusal shows the raw server text<br>English option in Arabic: SEC-001 - Y05q 2, SEC-002 - Y05qr 22<br>Arabic label in English: الاسم العربي * |
| building | a refusal shows the raw server text |
| calendar | a refusal shows the raw server text<br>required fields only is not accepted: "This field is required." |
| calibration | no visible label: Instrument name, Serial no., date, Certificate ref, Pass<br>a refusal opens a browser alert: RAW SERVER ENGLISH<br>a double click made 2 records |
| capa | no visible label: Description, Assigned role, date<br>a refusal opens a browser alert: RAW SERVER ENGLISH |
| client-contract | asks for a database id or JSON: Project ID *, Client ID<br>runner: locator.innerText: Error: strict mode violation: locator('main') resolved to 2 elements: 1) <main class="main-content">…</main> aka getByRole('main').first() 2) <main dir="ltr" class="page-container admin-workspace">…</main> aka getByRole('main').nth(1) |
| client | asks for a database id or JSON: Tax ID<br>a refusal shows the raw server text<br>Arabic label in English: الاسم العربي * |
| correspondence | no visible label: Letter, Response due, Subject, Body<br>a refusal opens a browser alert: RAW SERVER ENGLISH |
| cost-code | asks for a database id or JSON: Parent cost code ID<br>runner: locator.innerText: Error: strict mode violation: locator('main') resolved to 2 elements: 1) <main class="main-content">…</main> aka getByRole('main').first() 2) <main dir="ltr" class="page-container admin-workspace">…</main> aka getByRole('main').nth(1) |
| daily-report-measurement | a refusal shows the raw server text<br>not saved: {"success":false,"error":"A report already exists for this project and date"}<br>required fields only is not accepted: "A report already exists for this project and date" |
| daily-report | a refusal shows the raw server text |
| delegation | asks for a database id or JSON: Delegate user ID *<br>runner: locator.innerText: Error: strict mode violation: locator('main') resolved to 2 elements: 1) <main class="main-content">…</main> aka getByRole('main').first() 2) <main dir="ltr" class="page-container admin-workspace">…</main> aka getByRole('main').nth(1) |
| document | no visible label: File<br>asks for a database id or JSON: Project location ID, Originator organization ID, Recipient organization ID<br>required fields only is not accepted: "Choose a file first"<br>English option in Arabic: Contracts, Correspondence, Drawings, Permits & Approvals, Photos, Reports |
| emergency-drill | no visible label: Drill type, Participants<br>a refusal opens a browser alert: RAW SERVER ENGLISH<br>a double click made 2 records<br>a new form still holds the last record: Drill type |
| employee | a refusal shows the raw server text<br>required fields only is not accepted: "\"hire_date\" must be in ISO 8601 date format"<br>Arabic label in English: الاسم العربي * |
| equipment-inspection | no visible label: Equipment name<br>a refusal opens a browser alert: RAW SERVER ENGLISH<br>a new form still holds the last record: Equipment name |
| handover-asset | a refusal opens a browser alert: Database conflict |
| hse-inspection | no visible label: Findings<br>a refusal opens a browser alert: RAW SERVER ENGLISH<br>a new form still holds the last record: Findings |
| incident | no visible label: Description, Injury, Minor, Injured party, Lost days<br>a refusal opens a browser alert: RAW SERVER ENGLISH<br>a double click made 2 records |
| induction | no visible label: Person name<br>a refusal opens a browser alert: RAW SERVER ENGLISH<br>a new form still holds the last record: Person name |
| instruction | a refusal shows the raw server text |
| invoice-payment | a refusal shows the raw server text<br>the dialog stays open after saving |
| invoice | a refusal shows the raw server text |
| item | a refusal shows the raw server text<br>Arabic label in English: الاسم العربي * |
| itp | no visible label: Title, Discipline, Work package, — Location —<br>a refusal opens a browser alert: RAW SERVER ENGLISH<br>English option in Arabic: WP-1 - Concrete package, First floor |
| jsa | no visible label: Title, Activity, Controls<br>a refusal opens a browser alert: RAW SERVER ENGLISH |
| laborer | a refusal shows the raw server text |
| labour-payment | a refusal shows the raw server text |
| maintenance | asks for a database id or JSON: Project ID *, Equipment ID *<br>not saved: {"success":false,"error":"The request could not be completed","error_code":"internal_error","error_params":{"request_id":"18d40cdb-958e-4ef1-954e-1f99241e44df"} |
| milestone | a refusal shows the raw server text<br>Arabic label in English: العنوان العربي * |
| mock-up | no visible label: Title, Discipline<br>a refusal opens a browser alert: RAW SERVER ENGLISH |
| near-miss | no visible label: Description, Category, Minor, Immediate action<br>a refusal opens a browser alert: RAW SERVER ENGLISH |
| numbering | asks for a database id or JSON: Project ID *<br>not saved: {"success":false,"error":"\"rev_prefix\" length must be less than or equal to 5 characters long"}<br>required fields only is not accepted: "" |
| organization | runner: locator.innerText: Error: strict mode violation: locator('main') resolved to 2 elements: 1) <main class="main-content">…</main> aka getByRole('main').first() 2) <main dir="ltr" class="page-container admin-workspace">…</main> aka getByRole('main').nth(1) |
| payment-application | asks for a database id or JSON: Contract ID<br>not saved: {"success":false,"error":"A subcontract is required","error_code":"contract_required","error_params":{"party_type":"subcontractor"}}<br>required fields only is not accepted: "A clientcontract is required" |
| payroll | the dialog stays open after saving<br>required fields only is not accepted: "Payroll period already exists for this month/year" |
| permit | no visible label: Title, Work, Conditions, Description, Valid from, Valid to<br>a refusal opens a browser alert: RAW SERVER ENGLISH<br>a double click made 2 records |
| phase | a refusal shows the raw server text<br>Arabic label in English: الاسم العربي * |
| ppe | no visible label: Person name, PPE item<br>a refusal opens a browser alert: RAW SERVER ENGLISH<br>a new form still holds the last record: Person name, PPE item |
| punch-item | no visible label: Description, Discipline, Minor, date, Verification authority<br>a refusal opens a browser alert: RAW SERVER ENGLISH<br>a double click made 2 records |
| purchase-order | runner: locator.click: Timeout 4000ms exceeded. Call log: - waiting for locator('main section.card form').first().last().locator('.modal-footer .btn-primary, .form-actions .btn-primary, button[type=submit], .btn-primary').last() |
| purchase-request | empty save went to the server: "\"title\" is not allowed to be empty"<br>an empty save says nothing |
| qaqc-certificate | asks for a database id or JSON: Linked project document ID, Linked MIR ID |
| qhse-inspection | English label in Arabic: PPE compliance (helmets, boots, vests), Scaffolding safety, Excavation protection, Electrical safety, Fire extinguishers available, First aid kit available, Housekeeping / site cleanliness |
| recipe | asks for a database id or JSON: Project ID, BOQ item ID, Lines (JSON array)<br>runner: locator.innerText: Error: strict mode violation: locator('main') resolved to 2 elements: 1) <main class="main-content">…</main> aka getByRole('main').first() 2) <main dir="ltr" class="page-container admin-workspace">…</main> aka getByRole('main').nth(1) |
| reservation | not saved: {"success":false,"error":"Insufficient available stock: 0 available, 12.5 requested","error_code":"insufficient_stock","error_params":{}} |
| rfi | no visible label: Work package<br>a refusal shows the raw server text<br>English option in Arabic: normal, F1 · First floor, WP-1 - Concrete package |
| rfq | empty save went to the server: "\"title\" is not allowed to be empty"<br>an empty save says nothing |
| risk-assessment | no visible label: Title, Activity, Likelihood: Low, Severity: Low, Controls<br>a refusal opens a browser alert: RAW SERVER ENGLISH |
| schedule-activity | no visible label: Activity name, Planned start, Planned finish, Work package, Duration (days)<br>a refusal opens a browser alert: RAW SERVER ENGLISH<br>English option in Arabic: WP-1 - Concrete package |
| schedule-progress | a refusal opens a browser alert: RAW SERVER ENGLISH |
| schedule-resource | runner: locator.click: Timeout 4000ms exceeded. Call log: - waiting for locator('[role=dialog] form').last().locator('.modal-footer .btn-primary, .form-actions .btn-primary, button[type=submit], .btn-primary').last() |
| site-visit | no visible label: Photos<br>a refusal shows the raw server text |
| stock-adjustment | asks for a database id or JSON: Project ID, Warehouse ID *, Lines (JSON array) *<br>runner: locator.innerText: Error: strict mode violation: locator('main') resolved to 2 elements: 1) <main class="main-content">…</main> aka getByRole('main').first() 2) <main dir="ltr" class="page-container admin-workspace">…</main> aka getByRole('main').nth(1) |
| stock-issue | asks for a database id or JSON: Project ID, Warehouse ID *, Lines (JSON array) *<br>runner: locator.innerText: Error: strict mode violation: locator('main') resolved to 2 elements: 1) <main class="main-content">…</main> aka getByRole('main').first() 2) <main dir="ltr" class="page-container admin-workspace">…</main> aka getByRole('main').nth(1) |
| subcontract-verification | asks for a database id or JSON: Sub-contract ID *, BOQ item ID *<br>runner: locator.innerText: Error: strict mode violation: locator('main') resolved to 2 elements: 1) <main class="main-content">…</main> aka getByRole('main').first() 2) <main dir="ltr" class="page-container admin-workspace">…</main> aka getByRole('main').nth(1) |
| subcontract | asks for a database id or JSON: Project ID *, Subcontractor ID *, BOQ item ID<br>runner: locator.innerText: Error: strict mode violation: locator('main') resolved to 2 elements: 1) <main class="main-content">…</main> aka getByRole('main').first() 2) <main dir="ltr" class="page-container admin-workspace">…</main> aka getByRole('main').nth(1) |
| submittal | a refusal shows the raw server text |
| supplier-invoice | a refusal shows no message<br>not saved<br>required fields only is not accepted: "" |
| supplier | asks for a database id or JSON: Tax ID<br>a refusal shows the raw server text<br>Arabic label in English: الاسم العربي * |
| team-member | a refusal shows the raw server text<br>required fields only is not accepted: "Employee already in team" |
| toolbox-talk | no visible label: Title, Attendees<br>a refusal opens a browser alert: RAW SERVER ENGLISH<br>a double click made 2 records<br>a new form still holds the last record: Title |
| transmittal | no visible label: Outgoing<br>a refusal opens a browser alert: RAW SERVER ENGLISH |
| unit | a refusal shows the raw server text |
| variation | asks for a database id or JSON: Project ID *<br>runner: locator.innerText: Error: strict mode violation: locator('main') resolved to 2 elements: 1) <main class="main-content">…</main> aka getByRole('main').first() 2) <main dir="ltr" class="page-container admin-workspace">…</main> aka getByRole('main').nth(1) |
| warranty | no visible label: Warranty document (optional) |
| wir | no visible label: Work package, — ITP (optional) —, Notes<br>a refusal opens a browser alert: RAW SERVER ENGLISH<br>a double click made 2 records<br>English option in Arabic: WP-1 - Concrete package |
| wo-completion | a refusal shows the raw server text |
| wo-equipment | a refusal shows the raw server text<br>required fields only is not accepted: "\"hourly_cost\" must be a number" |
| wo-labor | a refusal shows the raw server text |
| wo-material | a refusal shows the raw server text<br>not saved: {"success":false,"error":"Insufficient stock: 0 available, 1503.75 requested","error_code":"insufficient_stock","error_params":{}}<br>required fields only is not accepted: "\"planned_quantity\" must be a number" |
| work-order | a refusal shows the raw server text<br>Arabic label in English: العنوان العربي * |
