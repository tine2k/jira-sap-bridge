# jira-sap-bridge

Small CLI that imports a month of Tempo worklogs from Jira, compares it with SAP CATS (`HCM_CATS_MANAG_V1`), and optionally applies the hours:

## Setup

```bash
npm install
npx playwright install chromium
cp .env.example .env
```

Fill `.env` with the tenant URL and the CATS data entry profile.

## Authentication

Each command that talks to SAP opens a Chromium window, you complete the tenant's SSO/MFA login, and the run continues with that session. No cookie is copied.

The monthly import also needs Jira access. It sends `JIRA_PAT` as a bearer token to `JIRA_HOST`; no browser login is involved. Create the token in Jira under your profile's **Personal Access Tokens**, and make sure its owner can use Tempo Timesheets.

The browser profile is kept in `.sap-browser-profile/` so the IdP session is
reused between monthly runs; you only need to log in again when the
session has expired. Set `SAP_BROWSER_PROFILE` to use another directory.

## Commands

```bash
npm run import
```

## Monthly import

`npm run import` reads one month of Tempo worklogs from Jira, compares it with SAP, saves the reviewed hours, and can submit them for approval.

- The month comes from the calendar day: days 1–10 select the previous month, days 11–31 the current month.
- It reads the token owner's identity first (`GET /rest/api/2/myself`) and greets them before asking anything. Jira's `displayName` supplies the name: the second whitespace-separated part (`Maier-Moessner Martin` → `Martin`), or the whole value when it has no second part. A missing name means the plain intro.
- Then it shows the month and its date range and asks you to confirm; declining or cancelling sends no worklog search.
- It reads that month for the token owner: `POST /rest/tempo-timesheets/4/worklogs/search` returns the worklogs, filtered with the worker key from the identity lookup.
- The preview shows one row per day with summed hours, the number of worklogs, and a note built from issue keys and comments (`KEY: comment, comment; KEY2: comment`). A worklog without a comment contributes only its issue key.
- After the preview it asks whether to compare with SAP, defaulting to Yes. Declining exits after the preview; confirming logs in through the browser, reads the month for the signed-in employee, and prints the recorded hours next to the hours the import would insert.
- After the comparison it asks whether to save all hours, offering **Save**, **Semi-dry run**, **Dry run**, and **Cancel**. Dry run is the default and changes nothing in SAP.
- Save sends one OData `$batch` changeset with one SAP entry per preview day, using the day's aggregated hours and note plus `ENTRY_PROFILE` and the task assignment SAP returns for the signed-in employee. The changeset is atomic: if SAP rejects one day, no day is saved. Days that already have a SAP entry are skipped and reported.
- Semi-dry run saves only the first eligible day, so one real SAP entry confirms the write path while the rest of the month stays untouched. It reports the saved day, the days already recorded in SAP, and the days left unsaved.
- After a successful save it asks whether to submit the saved entries, defaulting to **Keep them saved**. If the month already contains saved entries from before this run, it offers **Submit the whole month**, **Submit only the entries saved just now**, or **Keep them saved**.
- Submit sends one `$batch` changeset with one minimal update per selected entry and releases them for approval. The changeset is atomic, and only status-`10` entries are submitted; submitted, approved, and rejected entries are left alone.
- Afterwards the tool reads the month again, compares the total hours in SAP with the preview total, and warns when saved entries remain: `Still saved, not submitted: 2 entries · 8 h`.
- Pass `--dry-run` to skip the save question and only plan the entries:

```bash
npm run import -- --dry-run
```

- Pass `--semi-dry-run` to skip the save question and save only the first eligible day:

```bash
npm run import -- --semi-dry-run
```

The two options cannot be combined.

The import never writes to Jira or Tempo. It saves no SAP entry until you choose Save or Semi-dry run, and submits no entry until you confirm the submit step.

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

◇  Save all hours to SAP?
│  ● Dry run (change nothing)
│  ○ Save 24 h to SAP
│  ○ Semi-dry run (save only the first day)
│  ○ Cancel
...
Dry run: nothing was saved to SAP.
Would save 3 entries · 24 h
  Mon 02 Nov · 8 h
  Tue 03 Nov · 9 h
  Wed 04 Nov · 7 h

SAP total: 8 h
Preview total: 24 h
Difference: 16 h
Totals differ by 16 h.

└  Dry run complete. Nothing was saved to SAP.
```

## Configuration

| Variable | Purpose |
| --- | --- |
| `S4_HOST` | Tenant base URL |
| `SAP_BROWSER_PROFILE` | Browser profile directory (default `.sap-browser-profile`) |
| `SAP_BROWSER_LOGIN_TIMEOUT_MS` | Login timeout (default 5 minutes) |
| `ENTRY_PROFILE` | CATS data entry profile (`S4H_EXT`) |
| `JIRA_HOST` | Jira Data Center base URL (no trailing slash) |
| `JIRA_PAT` | Personal access token for the Tempo worklog read |

## Behaviour

- `import` reads Jira only after you confirm the month, reads SAP only after you confirm the comparison, and saves entries only after you choose Save or Semi-dry run.
- `import` never writes to Jira or Tempo; dry run, Cancel, and declining the comparison never create, update, or delete a SAP entry, and semi-dry run saves at most one.
- Saving uses one atomic `$batch` changeset, so a rejected day saves nothing. Submitting uses a second atomic changeset, so a rejected update submits nothing.
- The employee number and accounting assignment come from SAP after login. A single task is used silently; several tasks are offered as a choice before saving.
- Days that already have a SAP entry are skipped, and the final SAP-versus-preview comparison reports any difference.
- The final warning lists any status-`10` entries still saved and not submitted in the selected month.
- Non-2xx responses print the SAP status and error body and exit non-zero.
- Session writes fetch and reuse a CSRF token automatically.

## Development

```bash
npm test
npx tsc --noEmit
```
