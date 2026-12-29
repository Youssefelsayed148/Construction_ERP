# Launch checklist

Steps in order. **Owner** = the person who decides for the company. **Operator** = the person with access to the
server. Commands run on the server, in the project folder. If the installation uses its own Compose project name or
override file, set `COMPOSE_PROJECT_NAME` / `COMPOSE_FILE` first.

```bash
dc() { docker compose --env-file .env.docker "$@"; }   # used below
```

## Not rehearsed yet

Read this first. None of the following has been run on real containers or on the server:

- every `docker compose` command on this page, including the upgrade and the rollback;
- the backup and restore scripts with real containers (their logic was run against a throwaway PostgreSQL with a
  stand-in for `docker`);
- the preflight against your real data;
- the password prompt of `admin:create` in a real terminal;
- the `TRUST_PROXY=2` value behind Traefik;
- sending e-mail through a real mail server.

The Traefik configuration is not part of this repository, so it could not be checked.

## Before launch day

| # | Who | Step | Command or action | Expected result |
|---|-----|------|-------------------|-----------------|
| 1 | Owner | Decide whether to start with an empty database. The pilot server was filled with test accounts and test data (`seed:staging`, `seed:pilot-data`); these must not go live. | Decision: empty database, or keep the current one and deactivate every test account. | Written down. |
| 2 | Owner | Decide where backup copies go (a second machine or storage) and whether e-mail is wanted at launch. | Decision. | Written down. |
| 3 | Operator | Note the running version, for rollback. | `git rev-parse HEAD` | A commit id, written down. |
| 4 | Operator | Get the new version and build it without starting it. | `git pull` then `dc build` | Build ends without errors (it runs the tests). |
| 5 | Operator | Check the settings in `.env.docker` (compare with `.env.docker.example`). Behind Traefik set `TRUST_PROXY=2`. A live installation also needs its real `FRONTEND_URL` (https). | Edit the file; never share or commit it. | See `docs/STAGING.md` "Trusted proxies". |
| 6 | Operator | Back up the current system. | `sh backend/src/scripts/backup-daily.sh` | `BACKUP_OK <folder>` |
| 7 | Operator | Check the existing data against the new rules (read only). Skip for an empty database. | `dc run --rm --no-deps migrate npm run preflight` | `0 with problems`. Otherwise go to step 8. |
| 8 | Owner + Operator | Fix listed rows by hand. Rows marked "migration stops" must be fixed; others may wait, but editing them will be refused until fixed. | Repeat step 7. | No "migration stops" rows. |

## Launch day

| # | Who | Step | Command or action | Expected result | If it fails |
|---|-----|------|-------------------|-----------------|-------------|
| 9 | Operator | Take a fresh backup. | `sh backend/src/scripts/backup-daily.sh` | `BACKUP_OK <folder>` | Stop. Do not upgrade without it. |
| 10 | Operator | Start the new version. Database changes are applied automatically, including 0098 (`actions:respond`) , 0099 (site photo upload) and 0100 (approvals of 2026-12-29), which only add permissions, 0101 (maker of a subcontractor certificate) and 0104 (cancelled transfers), which add columns, and 0105 (second approvals of 2026-12-29 and cancelled subcontractor certificates) and 0106 (one permission). | `dc up -d --build` | `dc ps` shows backend and frontend healthy; `migrate` exited with code 0. | `dc logs --tail 100 migrate backend`, then **Rollback**. |
| 11 | Operator | Health check. | `curl -fsS http://127.0.0.1:8090/api/health` and open the public address. | `"status":"ready"`; the sign-in page loads over https. | Rollback. |
| 12 | Operator + Owner | Empty database only: create the first owner. The owner types the password. | `dc exec backend npm run admin:create` | `Owner account created: ...` and the owner can sign in. | The message says why; nothing is created on failure. |
| 13 | Owner | Sign in, open a project, upload a file and download it again. | In the browser. | Works in English and Arabic. | Rollback. |
| 14 | Operator | Schedule the nightly backup and the copy to the second location. | `docs/OPERATOR_RUNBOOK.md` "Daily backup" | Next morning a new folder exists, also at the second location. | Run the script by hand and read the message. |
| 15 | Operator | Prove a backup can be restored, on a **separate** machine or Compose project, never on the live one. | `sh backend/src/scripts/backup-restore.sh <folder> --replace-data` | `RESTORE_OK`; sign in on the copy and open an uploaded file. | Treat backups as not working; fix before relying on them. |

## After launch

| # | Who | Step | Command or action | Expected result |
|---|-----|------|-------------------|-----------------|
| 16 | Operator | Produce the role sheet (read only). | `dc exec -T backend npm run report:legacy-roles -- --csv /tmp/users.csv` then `dc cp backend:/tmp/users.csv ./users.csv` | One row per user. |
| 17 | Owner | In the sheet, write each person's new role in `decision`. To limit someone to certain projects, write the project ids or codes in `projects`, separated by spaces. An empty decision leaves the person as they are. | Spreadsheet, saved as CSV. | Every active user has a decision. The file holds staff names: keep it private. |
| 18 | Operator | Preview the move. `<owner id>` is the owner's `user_id` in the sheet. | `dc cp ./users.csv backend:/tmp/users.csv` then `dc exec -T backend npm run roles:move -- --file /tmp/users.csv --by <owner id>` | Every move is listed and "Nothing was changed". Read each WARNING: people still on an old role, people who will see every project, approval steps nobody holds. |
| 19 | Owner + Operator | Back up, then move everyone at a quiet hour. All rows change or none does. | `sh backend/src/scripts/backup-daily.sh`, then the command of step 18 with `--apply` | "N users moved" and the undo command: write it down. People sign in again with the same password. |
| 20 | Owner | Ask one person per role to sign in and open their usual screens. | `docs/ROLES_AND_APPROVALS.md` lists what each role sees. | If someone sees too many or too few projects, use Users > Project access. If something else is wrong, change that person in the Users screen, or run the undo command to put everyone back. |
| 21 | Operator | Delete the sheet from the server and the container. | `rm users.csv` and `dc exec -T backend rm /tmp/users.csv` | Gone. |
| 22 | Owner + Operator | Optional: turn on e-mail. | Set `NOTIFICATION_EMAIL_PROVIDER=smtp`, `NOTIFICATION_LIVE_SEND_ENABLED=true` and the `SMTP_*` values in `.env.docker`, then `dc up -d backend`. | A test notification arrives. To undo: set the second flag to `false` and run the same command. |

## Rollback

Use it when steps 10-13 fail. Database changes only go forward, so going back needs the backup from step 9.
Anything entered after that backup is not in the restored database (the newer database is kept aside, not deleted).

1. `sh backend/src/scripts/backup-restore.sh <folder from step 9> --replace-data` (do this first: the older version
   does not contain the script). Expected: `RESTORE_OK`; the application is stopped.
2. `git checkout <commit from step 3>`
3. `dc up -d --build`
4. `curl -fsS http://127.0.0.1:8090/api/health` shows `ready`; sign in and open an uploaded file.

For an empty new installation there is nothing to restore: stop it with `dc stop`.
