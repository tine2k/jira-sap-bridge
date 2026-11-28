# jira-sap-bridge

Small CLI with three operations against SAP CATS (`HCM_CATS_MANAG_V1`):

- `add` — create one time entry
- `read` — list existing entries for an employee and day/range
- `import` — read a month of Tempo worklogs from Jira, compare it with SAP, and optionally apply the hours

## Setup

```bash
npm install
npx playwright install chromium
cp .env.example .env
```

Fill `.env` with the tenant URL and employee/entry defaults.

## Authentication

Each command that talks to SAP opens a Chromium window, you complete the tenant's SSO/MFA login, and the run continues with that session. No cookie is copied.

The monthly import also needs Jira access. It sends `JIRA_PAT` as a bearer token to `JIRA_HOST`; no browser login is involved. Create the token in Jira under your profile's **Personal Access Tokens**, and make sure its owner can use Tempo Timesheets.

The browser profile is kept in `.sap-browser-profile/` so the IdP session is
reused between monthly runs; you only need to log in again when the
session has expired. Set `SAP_BROWSER_PROFILE` to use another directory.

## Commands

Create one entry from the `ENTRY_*` settings:

```bash
npm run timesheet -- add
```

Read entries for the configured `ENTRY_DATE` (one day):

```bash
npm run timesheet -- read
```

Read a range, or print JSON:

```bash
npm run timesheet -- read --from 2026-11-01 --to 2026-11-30
npm run timesheet -- read --json
```

## Monthly import

`npm run import` reads one month of Tempo worklogs from Jira, compares it with SAP, and can apply the reviewed hours.

- The month comes from the calendar day: days 1–10 select the previous month, days 11–31 the current month.
- Before any request, it shows the month and its date range and asks you to confirm; declining or cancelling sends nothing.
- It then reads that month for the owner of `JIRA_PAT`: `GET /rest/api/2/myself` supplies the worker key, and `POST /rest/tempo-timesheets/4/worklogs/search` returns the worklogs.
- The preview shows one row per day with summed hours, the number of worklogs, and a note built from issue keys and comments (`KEY: comment, comment; KEY2: comment`). A worklog without a comment contributes only its issue key.
- After the preview it asks whether to compare with SAP. Declining exits after the preview; confirming logs in through the browser, reads the month for `EMPLOYEE_ID`, and prints the recorded hours next to the hours the import would insert.
- After the comparison it asks whether to apply all hours, offering **Apply**, **Dry run**, and **Cancel**. Dry run is the default and changes nothing in SAP.
- Apply creates one SAP entry per preview day, using the day's aggregated hours and note plus `ENTRY_PROFILE` and `ENTRY_EXTRA_DATA_FIELDS`. Days that already have a SAP entry are skipped and reported instead of being written twice. If a day totals more than 24 hours, nothing is written and the day is named.
- Afterwards the tool reads the month again and compares the total hours in SAP with the preview total, reporting both totals and the difference.
- Pass `--dry-run` to skip the apply question and only plan the entries:

```bash
npm run import -- --dry-run
```

The import reads Jira and SAP and writes nothing to either until you choose Apply. It never creates, updates, or deletes a Jira or Tempo worklog.

```text
$ npm run import

┌  Jira hours -> SAP preview
│
◇  Read 2026-11-01 to 2026-11-30 (November 2026) from Jira? Yes
│
◇  Read 18 worklogs.
🗓  November 2026  2026-11-01 - 2026-11-30
18 worklogs across 3 days  ·  24 h total
...
◇  Compare with SAP? Yes
│
◇  Read 2 SAP entries.
SAP recorded: 8 h across 2 entries
Import would insert: 24 h across 18 worklogs

◇  Apply all hours to SAP?
│  ● Dry run (change nothing)
│  ○ Apply 24 h to SAP
│  ○ Cancel
...
Dry run: nothing was written to SAP.
Would create 3 entries · 24 h
  Mon 02 Nov · 8 h
  Tue 03 Nov · 9 h
  Wed 04 Nov · 7 h

SAP total: 8 h
Preview total: 24 h
Difference: 16 h
Totals differ by 16 h.

└  Dry run complete. Nothing was written to SAP.
```

## Configuration

| Variable | Purpose |
| --- | --- |
| `S4_HOST` | Tenant base URL |
| `SAP_BROWSER_PROFILE` | Browser profile directory (default `.sap-browser-profile`) |
| `SAP_BROWSER_LOGIN_TIMEOUT_MS` | Login timeout (default 5 minutes) |
| `EMPLOYEE_ID` | SAP personnel number (`Pernr`) |
| `ENTRY_DATE` | Day to add, and default day to read |
| `ENTRY_HOURS` | Hours for the created entry |
| `ENTRY_PROFILE` | CATS data entry profile (`S4H_EXT`) |
| `ENTRY_NOTE` | Entry note |
| `ENTRY_EXTRA_DATA_FIELDS` | JSON assignment fields (PO, WBS, project, …) |
| `JIRA_HOST` | Jira Data Center base URL (no trailing slash) |
| `JIRA_PAT` | Personal access token for the Tempo worklog read |

## Behaviour

- `add` sends exactly one create request per run; it never updates or deletes.
- `read` is read-only and reports record ID, date, hours, status, and note.
- `import` reads Jira only after you confirm the month, reads SAP only after you confirm the comparison, and creates entries only after you choose Apply.
- `import` never writes to Jira or Tempo; dry run, Cancel, and declining the comparison never create, update, or delete a SAP entry.
- Days that already have a SAP entry are skipped, and the final SAP-versus-preview comparison reports any difference.
- Non-2xx responses print the SAP status and error body and exit non-zero.
- Session writes fetch and reuse a CSRF token automatically.

## Development

```bash
npm test
npx tsc --noEmit
```
