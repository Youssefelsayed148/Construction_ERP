# Legacy role switch: dry-run report (Phase 5.1b)

Status: **no user has been moved.** The report below is read only. The move is `npm run roles:move`: it reads the roles
the owner wrote in the sheet, previews by default, changes all rows or none with `--apply`, and can be undone with
`--undo <batch>`. Steps for the live system: `docs/LAUNCH_CHECKLIST.md`, steps 16-21.

## What it is

The 11 legacy role keys hold a blanket `('*','*')` grant. 5.1 seeded the 24 + 9 canonical roles with real
per-module grants and a compatibility table, `user_legacy_role_aliases`, that says which canonical role each
legacy key would become. Switching a user means moving their role seats (`user_project_roles.role_id`) to the
mapped role, which swaps the blanket for the canonical role's real grants.

`backend/src/services/legacyRoleDryRun.js` computes, for every legacy seat, the old role, the new role and the
exact `(module, action)` pairs the user would gain and lose. It expands wildcards against the permission
catalog, so a blanket grant counts as every catalog pair. It only runs SELECTs (the test runs it inside a
`READ ONLY` transaction).

## Run it (restored copy preferred; it only reads)

```
cd backend
npm run report:legacy-roles                                   # one block per user on the console
npm run report:legacy-roles -- --csv users.csv                # the sheet to decide from
npm run report:legacy-roles -- --seats-csv seats.csv --json report.json
```

`users.csv` has one row per user: `user_id, name, is_active, current_role, suggested_role, decision, projects, gained_count,
lost_count, permissions_gained, permissions_lost, note`. Write the new role in `decision`. It opens in Excel and
holds staff names, so keep it private and delete it when the decision is recorded. `seats.csv` is the per-assignment
detail (`seat_id, user_id, name, email, ...`).

## Role-level result (seeded catalog: 137 permission pairs)

| Legacy role | Provisional canonical role | Before | After | Lost | Gained |
|---|---|---|---|---|---|
| owner | owner_ceo | 137 | 66 | 71 | 0 |
| admin | coo | 137 | 66 | 71 | 0 |
| manager | construction_manager | 137 | 32 | 105 | 0 |
| staff | site_engineer | 137 | 30 | 107 | 0 |
| engineer | site_engineer | 137 | 30 | 107 | 0 |
| site_supervisor | site_manager | 137 | 28 | 109 | 0 |
| accountant | accountant_ap | 137 | 21 | 116 | 0 |
| purchasing_mgr | procurement_manager | 137 | 23 | 114 | 0 |
| legal_mgr | contracts_manager | 137 | 21 | 116 | 0 |
| maintenance_mgr | equipment_manager | 137 | 19 | 118 | 0 |
| finance_manager | finance_manager (identity) | 137 | 137 | 0 | 0 |

Nothing is gained anywhere: a blanket role already has everything. The report shows, per module, what a
mapping would take away (`mappings[].lost_by_module` in the JSON), for example `owner -> owner_ceo` loses
`actions 1, assets 2, boq 2, commercial 4, consultant 6, docs 4, finance-ledger 2, invoices 4, payments 3,
payroll 2, qhse 4, team 1, ...` (full list in the JSON).

## What to review before any user moves

1. **owner and admin.** Both would lose 71 of 137 permissions. Decide whether they keep the blanket
   (recommended: owner and admin stay blanket by design, only the other nine roles move) or move to
   `owner_ceo` / `coo`.
2. **finance_manager is both a legacy key and a canonical key.** The identity mapping changes nothing:
   the canonical `finance_manager` role still carries the blanket today. Replacing it with real grants is a
   separate step of the same switch; say whether you want it in the first migration.
3. **The provisional map** (`user_legacy_role_aliases`): `staff` and `engineer` both map to `site_engineer`,
   `accountant` to `accountant_ap`, `legal_mgr` to `contracts_manager`, `manager` to `construction_manager`.
   These were picked, not confirmed. Correct any row with an UPDATE before the switch is built.
4. **users.role is a different thing.** The coarse role lists in the routes (`authorize('owner','admin',...)`)
   read `users.role`, not the seat. The switch moves seats; whether `users.role` changes too is part of the
   same decision, and every route list naming a legacy key would have to be re-checked if it does.
5. Seats keep their `expires_at`, project-bound seats stay project-bound, inactive users are listed
   (`is_active`) so they can be skipped.

## What `roles:move` does

- Refuses the whole sheet if a row names an unknown or old role, a portal account, an unknown project, or a person whose
  role changed since the sheet was made; and if no active owner or CEO would be left.
- Changes the account role and its assignments together. Project limits and expiry dates are kept. Old roles held as a
  second assignment are replaced too, because they would keep everything open.
- Ends the person's sessions, writes an audit entry with the state before and after, and prints the undo command.
- Warns about people still on an old role, people who will work on every project, and approval steps nobody holds.
- Removes no permission from the old roles themselves; that is safe to do once nobody holds them.
