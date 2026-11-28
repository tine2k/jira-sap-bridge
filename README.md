# jira-sap-bridge

Small CLI with three operations against SAP CATS (`HCM_CATS_MANAG_V1`):

- `add` — create one time entry
- `read` — list existing entries for an employee and day/range
- `import` — preview a monthly Jira export, compare it with SAP, and optionally apply the hours

## Setup

```bash
npm install
npx playwright install chromium
cp .env.example .env
```

Fill `.env` with the tenant URL and employee/entry defaults.

## Authentication

Each command that talks to SAP opens a Chromium window, you complete the tenant's SSO/MFA login, and the run continues with that session. No cookie is copied.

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

`npm run import` guides you through a monthly Jira export, compares it with SAP, and can apply the reviewed hours.

- It scans `JIRA_EXPORT_DIR` (default `~/Downloads`) first for `User_ <Name>_<YYYY-MM-DD>_<YYYY-MM-DD>.csv` files, where the two dates are the first and last day of one calendar month.
- The picker lists each export found in the directory, newest month first, as the month name followed by the filename in brackets. Only files that match the pattern and span one full calendar month are listed.
- The file for the previous month is preselected on days 1–10 and the file for the current month on days 11–31, if they exist; otherwise the newest file is preselected.
- If no matching export is found, it reports the searched directory, asks you to download the monthly export from Tempo/Jira, and exits without showing a picker.
- After the preview it asks whether to compare with SAP. Declining exits after the preview; confirming logs in through the browser, reads the export month for `EMPLOYEE_ID`, and prints the recorded hours next to the hours the import would insert.
- After the comparison it asks whether to apply all hours, offering **Apply**, **Dry run**, and **Cancel**. Dry run is the default and changes nothing in SAP.
- Apply creates one SAP entry per preview day, using the day's aggregated hours and note plus `ENTRY_PROFILE` and `ENTRY_EXTRA_DATA_FIELDS`. Days that already have a SAP entry are skipped and reported instead of being written twice. If a day totals more than 24 hours, nothing is written and the day is named.
- Afterwards the tool reads the month again and compares the total hours in SAP with the CSV total, reporting both totals and the difference.
- Pass `--dry-run` to skip the apply question and only plan the entries:

```bash
npm run import -- --dry-run
```

The preview and comparison read only the export and SAP. SAP entries are created only after the user chooses Apply; dry run, Cancel, and declining the comparison never create, update, or delete anything.

```text
$ JIRA_EXPORT_DIR=csv-sample npm run import

┌  Jira hours -> SAP preview
│
│  Hi Anna 👋
│
◆  Which export are you filing?
│  ● November 2026 (User_ Muster-Lang Anna_2026-11-01_2026-11-30.csv)
│  ○ October 2026 (User_ Muster-Lang Anna_2026-10-01_2026-10-31.csv)
...
◇  Which export are you filing?
│  November 2026 (User_ Muster-Lang Anna_2026-11-01_2026-11-30.csv)
│
◇  Read 8 entries.
🗓  November 2026  2026-11-01 - 2026-11-30
8 entries across 2 days  ·  16 h total
...
◇  Compare with SAP? Yes
│
◇  Read 0 SAP entries.
SAP recorded: 0 h across 0 entries
Import would insert: 16 h across 8 entries

◇  Apply all hours to SAP?
│  ● Dry run (change nothing)
│  ○ Apply 16 h to SAP
│  ○ Cancel
...
Dry run: nothing was written to SAP.
Would create 2 entries · 16 h
  Mon 02 Nov · 7 h
  Tue 03 Nov · 9 h

SAP total: 0 h
CSV total: 16 h
Difference: -16 h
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
| `JIRA_EXPORT_DIR` | Directory searched for monthly Jira exports (default `~/Downloads`) |

## Behaviour

- `add` sends exactly one create request per run; it never updates or deletes.
- `read` is read-only and reports record ID, date, hours, status, and note.
- `import` reads SAP only after you confirm the comparison and creates entries only after you choose Apply.
- `import` dry run, Cancel, and declining the comparison never create, update, or delete a SAP entry.
- Days that already have a SAP entry are skipped, and the final SAP-versus-CSV comparison reports any difference.
- Non-2xx responses print the SAP status and error body and exit non-zero.
- Session writes fetch and reuse a CSRF token automatically.

## Development

```bash
npm test
npx tsc --noEmit
```
