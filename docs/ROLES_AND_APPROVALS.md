# Roles, tabs and approvals

What each role sees, read from the running application on 2026-12-28 by signing in as every role in a real browser.
Every internal role also has Notification preferences and Change password. The server checks every request again; hiding a tab is not the protection.
To print the current permissions: `npm --prefix backend run report:access -- --matrix`.

Updated 2026-12-29 (branch `feature/daily-work-ui`, not deployed): every role now starts on My Work and the menu is grouped. Migration 0098 adds `actions:respond` (answer and finish one's own tasks) and 0099 lets `site_manager` and `construction_manager` upload photos. All 25 current internal roles were walked again, English and Arabic, desktop and phone.

**Which projects a person sees** (owner approval 2026-12-29). Project and site staff see only their assigned projects; owner, admin, CEO, COO, finance, HR and the other head-office roles see all. A new account of a project or site role starts without a project until one is chosen. Existing people keep what they have until an owner, admin, CEO or COO gives them a project with "Only the projects assigned to this person" ticked. Set it on the project page ("Who can open this project") or in Administration > Users > Project access. New screens follow the existing permissions: Warehouses (`warehouses:view`), Quantity review, Guarantees and insurances (`commercial:view`).

**Added by migration 0100** (owner approval 2026-12-29): `owner_ceo` and `coo` create user accounts (only owner and CEO create owner-level ones); `owner_ceo`, `coo` and `project_manager` add and edit warehouses and transfer stock; `site_manager` and `site_engineer` add locations; `project_manager` and `contracts_manager` withdraw payment claims and close guarantees and insurances; `accountant_ap` and `accountant_ar` void credit notes and cancel payment batches. Voiding a retention release now goes with approving one, so the accountants do not get it.

**Added by migration 0105** (owner approval 2026-12-29), each as an action of its own: `finance_manager` marks a certified subcontractor certificate paid (`subcontractors:pay`; not one they certified themselves) and edits bank accounts (`organizations:manage_bank_accounts`); `accountant_ap` reads bank accounts (`organizations:view_bank_accounts`), with full numbers since migration 0106 (`organizations:view_full_bank_accounts`), under Administration; `owner_ceo` and `coo` approve or reject leave (`hr:decide_leave`), never their own; `planning_engineer` adds and edits parts of the work breakdown (`projects:edit_wbs`) and `project_manager` deletes them (`projects:delete_wbs`). Whoever could do one of these before still can.

## Current roles (34)

| Role | Main tabs | Tabs inside a project |
|---|---|---|
| Payables Accountant (`accountant_ap`) | Dashboard, Inventory, Price comparison, Suppliers, Expenses, Invoices, Cash flow, Approvals, My Actions, Administration | - |
| Receivables Accountant (`accountant_ar`) | Dashboard, Clients, Expenses, Invoices, Cash flow, Approvals, My Actions | - |
| Business Development (`business_development`) | Dashboard, Projects, Clients, Legal, My Actions | Operations, Reports, Units |
| Client Executive (`client_executive`) | Client portal | - |
| Client Reviewer (`client_reviewer`) | Client portal | - |
| Commercial Manager (`commercial_manager`) | Dashboard, Projects, Clients, Invoices, Cash flow, Approvals, My Actions, Administration | BOQ, Operations, Reports, Units, Locations |
| Construction Manager (`construction_manager`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Approvals, My Actions, Administration | BOQ, Site, Operations, Documents, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports |
| Consultant Coordinator (`consultant_coordinator`) | Consultant portal | - |
| Consultant Reviewer (`consultant_reviewer`) | Consultant portal | - |
| Contracts Manager (`contracts_manager`) | Dashboard, Projects, Clients, Invoices, Legal, Approvals, My Actions, Administration | BOQ, Operations, Documents, Reports |
| Chief Operating Officer (`coo`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Price comparison, Clients, Suppliers, Assets, HR, Payroll, Expenses, Invoices, Cash flow, Legal, Approvals, My Actions, Settings, Administration, Agent activity | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Document Controller (`document_controller`) | Projects, My Actions, Administration | Locations, Documents |
| Equipment Manager (`equipment_manager`) | Dashboard, Projects, Inventory, Reservations, Price comparison, Assets, Approvals, My Actions, Administration | Operations, Reports, Handover |
| Finance Manager (`finance_manager`) | Dashboard, Projects, Inventory, Reservations, Price comparison, Clients, Suppliers, HR, Payroll, Expenses, Invoices, Cash flow, Approvals, My Actions, Administration | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Human Resources Manager (`hr_manager`) | Dashboard, Projects, HR, Payroll, Approvals, My Actions | Reports |
| Safety Manager (`hse_manager`) | Dashboard, Projects, Approvals, My Actions | Schedule, Site, Reports, Site workspace, Quality, Safety |
| Owner / CEO (`owner_ceo`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Price comparison, Clients, Suppliers, Assets, HR, Payroll, Expenses, Invoices, Cash flow, Legal, Approvals, My Actions, Settings, Administration, Agent activity | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Planning Engineer (`planning_engineer`) | Dashboard, Projects, Approvals, My Actions | BOQ, Operations, Reports, Locations, Schedule |
| Project Management Consultant Manager (`pmc_manager`) | Client portal | - |
| Procurement Manager (`procurement_manager`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Price comparison, Suppliers, Invoices, Approvals, My Actions, Administration | Operations, Reports |
| Procurement Officer (`procurement_officer`) | Projects, Inventory, Deliveries, Reservations, Price comparison, Suppliers, My Actions | Operations |
| Project Manager (`project_manager`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Clients, Suppliers, Invoices, Approvals, My Actions, Administration | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Projects Director (`projects_director`) | Dashboard, Projects, Inventory, Clients, Invoices, Approvals, My Actions | BOQ, Site, Operations, Documents, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports |
| Quality Manager (`qa_qc_manager`) | Dashboard, Projects, Approvals, My Actions, Administration | Schedule, Site, Documents, Handover, Site workspace, Work orders, Quality, Safety, Reports |
| Quantity Surveyor (`quantity_surveyor`) | Projects, Price comparison, Invoices, Approvals, My Actions, Administration | BOQ, Operations, Documents, Locations, Schedule, Reports |
| Site Engineer (`site_engineer`) | Projects, Reservations, My Actions | BOQ, Site, Documents, Locations, Schedule, Site workspace, Work orders, Quality, Safety |
| Site Manager (`site_manager`) | Dashboard, Projects, Reservations, Approvals, My Actions | BOQ, Site, Documents, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports |
| Storekeeper (`storekeeper`) | Projects, Inventory, Deliveries, Reservations, My Actions, Administration | Locations |
| Subcontractor Manager (`subcontractor_manager`) | Subcontractor portal | - |
| Subcontractor Site Engineer (`subcontractor_site_engineer`) | Subcontractor portal | - |
| Supplier Sales (`supplier_sales`) | Supplier portal | - |
| Technical Office Engineer (`technical_office_engineer`) | Projects, My Actions, Administration | BOQ, Documents, Locations |
| Testing Laboratory (`testing_lab`) | Supplier portal | - |
| Viewer (`viewer`) | Projects | - |

The two accountants cannot open projects. In the invoice form (`accountant_ar`) and the new-expense form (`accountant_ap`) they choose from a list of project codes and names only (`GET /api/invoices/projects` and `/api/expenses/projects`, under `invoices:create` and `expenses:create`, no new grant). The receivables accountant chooses the client by hand.

## Old roles (14), to be retired

The old internal roles still open almost everything, **including payroll and all finance**. Give every person a current role before going live.

| Role | Main tabs | Tabs inside a project |
|---|---|---|
| Owner (`owner`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Price comparison, Clients, Suppliers, Assets, HR, Payroll, Expenses, Invoices, Cash flow, Legal, Approvals, My Actions, Settings, Administration, Agent activity | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Administrator (`admin`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Price comparison, Clients, Suppliers, Assets, HR, Payroll, Expenses, Invoices, Cash flow, Legal, Approvals, My Actions, Settings, Administration, Agent activity | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Manager (`manager`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Price comparison, Clients, Suppliers, Assets, HR, Payroll, Expenses, Invoices, Cash flow, Legal, Approvals, My Actions, Administration | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Accountant (`accountant`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Price comparison, Clients, Suppliers, Assets, HR, Payroll, Expenses, Invoices, Cash flow, Legal, Approvals, My Actions, Administration | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Engineer (`engineer`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Price comparison, Clients, Suppliers, Assets, HR, Payroll, Expenses, Invoices, Cash flow, Legal, Approvals, My Actions, Administration | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Site Supervisor (`site_supervisor`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Price comparison, Clients, Suppliers, Assets, HR, Payroll, Expenses, Invoices, Cash flow, Legal, Approvals, My Actions, Administration | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Purchasing Manager (`purchasing_mgr`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Price comparison, Clients, Suppliers, Assets, HR, Payroll, Expenses, Invoices, Cash flow, Legal, Approvals, My Actions, Administration | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Legal Manager (`legal_mgr`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Price comparison, Clients, Suppliers, Assets, HR, Payroll, Expenses, Invoices, Cash flow, Legal, Approvals, My Actions, Administration | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Maintenance Manager (`maintenance_mgr`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Price comparison, Clients, Suppliers, Assets, HR, Payroll, Expenses, Invoices, Cash flow, Legal, Approvals, My Actions, Administration | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Staff (`staff`) | Dashboard, Projects, Inventory, Deliveries, Reservations, Price comparison, Clients, Suppliers, Assets, HR, Payroll, Expenses, Invoices, Cash flow, Legal, Approvals, My Actions, Administration | BOQ, Site, Operations, Documents, Handover, Locations, Schedule, Site workspace, Work orders, Quality, Safety, Reports, Units |
| Client (`client`) | Client portal | - |
| Consultant (`consultant`) | Consultant portal | - |
| Subcontractor (`subcontractor`) | Subcontractor portal | - |
| Supplier (`supplier`) | Supplier portal | - |

## Who approves what

| Record | Steps, in order |
|---|---|
| Purchase request | AP accountant (budget), procurement manager |
| Purchase order | Procurement manager, finance manager |
| Supplier award | Procurement manager, CEO or COO |
| Supplier invoice | Quantity surveyor, AP accountant, finance manager |
| Variation | Quantity surveyor, project manager, CEO or COO, consultant, client |
| Payment certificate | Quantity surveyor, project manager, consultant, finance manager |
| Safety permit | HSE manager, project manager |
| Work inspection | QA/QC manager, project manager, consultant |
| Payroll | HR prepares; finance manager, CEO or COO; finance pays and posts |
| Budget | Project manager, CEO or COO |
| Subcontract | Contracts manager, project manager, CEO or COO |

Rules: nobody approves their own request. The next approver is notified, and the requester hears about each decision. A rejection needs a reason.
The owner, admin, CEO and COO may step in outside their own step, but only with a written reason, which is kept in the audit log.
