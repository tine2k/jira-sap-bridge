# Spec Delta

## MODIFIED Requirements

### Requirement: SAP hours comparison

After the preview, the tool SHALL ask whether to continue to SAP. On confirmation it SHALL authenticate through the existing browser session flow, read the `EMPLOYEE_ID` entries for the first through last day of the selected month, keep the per-day entries, and print the hours SAP records, the hours the import would insert, and both entry counts. Declining SHALL keep the preview-only exit and send no SAP request.

#### Scenario: User declines the comparison

- **WHEN** the preview is shown and the user declines to continue
- **THEN** the tool reports that nothing was sent to SAP and no SAP request is made

#### Scenario: Recorded and planned hours are reported

- **WHEN** SAP holds 4 h across 1 entry for November 2026 and the preview totals 16 h across 8 entries
- **THEN** the tool reports 4 h recorded, 16 h to insert, and both entry counts

#### Scenario: SAP holds no entries for the month

- **WHEN** the employee has no SAP entries in the selected month
- **THEN** the tool reports 0 h recorded and still reports the hours the import would insert

#### Scenario: Login is not completed

- **WHEN** the browser login is not completed within the configured timeout
- **THEN** the tool reports the timeout, exits non-zero, and sends no write request

#### Scenario: Required SAP settings are missing

- **WHEN** `EMPLOYEE_ID` or the `S4_*` connection settings are absent
- **THEN** the tool fails before the SAP request, names the missing settings, and exits non-zero

#### Scenario: SAP rejects the read

- **WHEN** SAP responds to the month read with a non-2xx status
- **THEN** the tool reports the status and SAP error body and exits non-zero

#### Scenario: Nothing is written

- **WHEN** the comparison completes and the user has not confirmed the apply step
- **THEN** no time entry has been created, updated, or deleted

## ADDED Requirements

### Requirement: Reporting month determination

The tool SHALL determine the month to process from the current calendar day and SHALL NOT offer a list of months or files to choose from. Calendar days 1–10 SHALL select the previous calendar month; days 11–31 SHALL select the current calendar month. When the previous month crosses a year boundary, the tool SHALL select December of the preceding year.

#### Scenario: Default at the start of a month

- **WHEN** the tool starts on a calendar day between 1 and 10
- **THEN** the previous calendar month is selected for processing

#### Scenario: Default later in a month

- **WHEN** the tool starts on a calendar day between 11 and 31
- **THEN** the current calendar month is selected for processing

#### Scenario: Selecting across a year boundary

- **WHEN** the tool starts on 2027-01-05
- **THEN** December 2026 is selected for processing

#### Scenario: No month list is offered

- **WHEN** the tool starts
- **THEN** no list of months or files is shown and the month follows only from the calendar day

### Requirement: Confirmation before Jira access

The tool SHALL ask the user to confirm the selected month, showing the month name and the first and last calendar day of its range, before sending any request to Jira. The confirmation SHALL default to proceeding. Declining or cancelling SHALL end the run without a Jira request.

#### Scenario: Month confirmed

- **WHEN** the tool shows the selected month and the user confirms
- **THEN** the tool reads that month from Jira

#### Scenario: Month declined

- **WHEN** the tool shows the selected month and the user declines
- **THEN** the tool exits without sending a request to Jira

#### Scenario: Confirmation cancelled

- **WHEN** the user cancels the confirmation
- **THEN** the tool exits with the cancel status and sends no request to Jira

#### Scenario: No request before confirmation

- **WHEN** the tool is waiting for the month confirmation
- **THEN** it has sent no request to Jira

### Requirement: Jira connection and authentication

The tool SHALL read the Jira base URL from `JIRA_HOST` and a personal access token from `JIRA_PAT`, and SHALL send the token as `Authorization: Bearer` on every Jira request. When either value is missing, the tool SHALL fail before any request, name the missing setting, and exit non-zero.

#### Scenario: Token is sent as a bearer token

- **WHEN** the tool sends a Jira request
- **THEN** the request carries the token from `JIRA_PAT` in the `Authorization: Bearer` header

#### Scenario: Token is missing

- **WHEN** `JIRA_PAT` is absent or blank
- **THEN** the tool names `JIRA_PAT`, exits non-zero, and sends no request

#### Scenario: Host is missing

- **WHEN** `JIRA_HOST` is absent or blank
- **THEN** the tool names `JIRA_HOST`, exits non-zero, and sends no request

#### Scenario: No interactive login

- **WHEN** the tool reads Jira
- **THEN** it never opens a browser or prompts for credentials and relies only on `JIRA_PAT`

### Requirement: Tempo worklog read

The tool SHALL read the confirmed month's worklogs from the Tempo timesheets endpoint for the owner of `JIRA_PAT`, restricted to the first through last day of the month. It SHALL map each worklog to one entry carrying its issue key, description, calendar work date, and duration in minutes, and SHALL derive the authenticated user's identity from Jira.

#### Scenario: Worklogs are returned

- **WHEN** the month holds three worklogs
- **THEN** the preview receives three entries with issue key, description, work date, and minutes

#### Scenario: Empty month

- **WHEN** the month holds no worklogs
- **THEN** the preview receives no entries

#### Scenario: Work date comes from the worklog

- **WHEN** a worklog was entered on one day for work on another day
- **THEN** the entry uses the worklog's own work date

#### Scenario: Duration is converted to minutes

- **WHEN** a worklog records 5400 seconds
- **THEN** the entry carries 90 minutes

#### Scenario: Empty comment

- **WHEN** a worklog has an empty comment
- **THEN** its entry has an empty description

### Requirement: Worklog read failure

The tool SHALL report a rejected token as an authentication failure naming `JIRA_PAT` and Tempo access, report any other non-2xx response with its status and response body, and report a transport failure with its message. In every case it SHALL exit non-zero, show no preview, and send no write request.

#### Scenario: Token rejected

- **WHEN** Jira answers 401 for a request
- **THEN** the tool reports that the personal access token was rejected and exits non-zero

#### Scenario: Permission missing

- **WHEN** Jira answers 403 for a request
- **THEN** the tool reports that the token lacks access to the worklogs and exits non-zero

#### Scenario: Server error

- **WHEN** Jira answers a non-2xx status other than 401 or 403
- **THEN** the tool reports the status and response body and exits non-zero

#### Scenario: Network failure

- **WHEN** the request fails before a response arrives
- **THEN** the tool reports the failure message and exits non-zero

#### Scenario: No preview after a failed read

- **WHEN** the worklog read fails
- **THEN** the tool shows no preview and sends no request to SAP

### Requirement: Daily aggregation by work date

The tool SHALL group entries by calendar work date, SHALL sum their durations, SHALL group the day's entries by issue key, and SHALL build the note as `KEY: description, description; KEY2: description`. An entry with an empty description SHALL contribute only its issue key to the note.

#### Scenario: Several entries on one day are summed

- **WHEN** a day has four entries totalling seven hours
- **THEN** the day appears once with seven hours and four entries

#### Scenario: Repeated issue key is merged

- **WHEN** the same issue key appears twice on one day with different descriptions
- **THEN** the key appears once and its descriptions are joined with a comma

#### Scenario: Empty description contributes only the key

- **WHEN** an entry has an empty description
- **THEN** its note segment contains the issue key without a description

### Requirement: Monthly preview summary

Before any SAP interaction, the tool SHALL display a per-day table containing the date and weekday, summed hours, entry count, and aggregated description, together with the selected month, total hours, and the number of days with entries. The table SHALL start with a blank spanning row containing a left-aligned, colored `Week <ISO week number>` title for the first day and repeat it at each week change. Week titles SHALL draw no horizontal rule and never appear after the last day.

#### Scenario: Summary reflects the worklogs

- **WHEN** November 2026 holds eight worklogs over two days totalling sixteen hours
- **THEN** the preview shows two day rows, sixteen total hours, and eight total entries

#### Scenario: The month has no worklogs

- **WHEN** the month read returns zero worklogs
- **THEN** the tool reports that no hours were found and shows no day table

#### Scenario: A new calendar week starts

- **WHEN** consecutive displayed day rows are Friday 2026-11-06 and Monday 2026-11-09
- **THEN** `Week 45` appears before the Friday row and `Week 46` appears immediately before the Monday row, each as a left-aligned title in a blank separator row without a horizontal rule

#### Scenario: The first displayed day of a week is not Monday

- **WHEN** consecutive displayed day rows are Friday 2026-11-06 and Tuesday 2026-11-10
- **THEN** `Week 45` appears before the Friday row and `Week 46` appears immediately before the Tuesday row without adding rows for missing dates

#### Scenario: Days belong to the same calendar week

- **WHEN** the preview contains only day rows within one Monday-based ISO week
- **THEN** one week title appears before the first day and no other week title appears between those days or between the final day and the total row

#### Scenario: Marker color follows output color settings

- **WHEN** color output is enabled and a week separator is rendered
- **THEN** its left-aligned `Week <number>` title is colored independently of the day-row status colors and no horizontal rule is drawn

#### Scenario: ISO week numbering crosses a year boundary

- **WHEN** consecutive displayed day rows are Friday 2027-01-01 and Monday 2027-01-04
- **THEN** the title before the Friday row is `Week 53` and the title before the Monday row is `Week 1`

### Requirement: Monthly preview warnings

The preview SHALL warn about weekend entries, days above twelve hours, days above twenty-four hours, and description truncation.

#### Scenario: Weekend entry

- **WHEN** an entry falls on a Saturday or Sunday
- **THEN** the preview flags that day as a weekend entry

#### Scenario: Long day

- **WHEN** a day totals more than twelve hours
- **THEN** the preview flags that day as longer than a normal working day

#### Scenario: Day above twenty-four hours

- **WHEN** a day totals more than twenty-four hours
- **THEN** the preview flags the day as invalid for a single SAP entry

#### Scenario: Description is truncated

- **WHEN** an aggregated description exceeds the SAP note length limit
- **THEN** the preview truncates it and states which issue keys were affected

### Requirement: Read-only behaviour

The tool SHALL send no SAP request before the user confirms the comparison. It SHALL send only read requests to Jira and SHALL never create, update, or delete a Tempo worklog. Unless the user confirms the apply step, it SHALL create, update, and delete no SAP entry.

#### Scenario: No SAP traffic

- **WHEN** the preview completes and the user has not confirmed the comparison
- **THEN** no SAP request has been made and no time entry has been created, updated, or deleted

#### Scenario: Jira is only read

- **WHEN** the preview, comparison, apply, and reconciliation complete
- **THEN** every request sent to Jira was a read and no worklog was created, updated, or deleted

#### Scenario: Preview and comparison only

- **WHEN** the comparison completes and the user declines or cancels the apply step
- **THEN** no time entry has been created, updated, or deleted

### Requirement: Post-apply reconciliation against the preview

After the apply or dry run finishes, the tool SHALL re-read the selected month from SAP, sum the recorded hours, and compare that total with the import's total hours. It SHALL report both totals and their difference, and SHALL report whether the totals match.

#### Scenario: Applied total matches the preview

- **WHEN** the apply created every missing day and SAP now records the preview total
- **THEN** the reconciliation reports both totals as equal

#### Scenario: Skipped days leave a shortfall

- **WHEN** days were skipped because SAP already held entries with different hours
- **THEN** the reconciliation reports the SAP total, the preview total, and the difference

#### Scenario: Dry run reports the unchanged SAP total

- **WHEN** the dry run completes
- **THEN** the reconciliation reports the current SAP total and the preview total without claiming that SAP changed

#### Scenario: Reconciliation read rejected

- **WHEN** SAP rejects the reconciliation read with a non-2xx status
- **THEN** the tool reports the status and SAP error body and exits non-zero

## REMOVED Requirements

### Requirement: Reporting month selection

**Reason**: The month is now derived from the current calendar day instead of chosen from a list of export files, so the offering, default-among-files, and user-choice scenarios no longer apply.

**Migration**: Use the derived month with `JIRA_HOST` and `JIRA_PAT` configured; no download step is required. See "Reporting month determination".

### Requirement: Export file discovery

**Reason**: There is no export file to discover; the hours are read from Tempo for the derived month.

**Migration**: Delete `src/import/discover.ts` and its tests. Nothing needs to be downloaded before running the import.

### Requirement: Person identity from the export

**Reason**: The person's name came from the export filename, which no longer exists.

**Migration**: Delete `src/jira/filename.ts` and its tests. The tool no longer greets the user by name and produces no identity warning; the worklogs are always those of the `JIRA_PAT` owner.

### Requirement: Jira CSV parsing

**Reason**: Worklogs are read from the Tempo REST API instead of a comma-separated file.

**Migration**: Delete `src/jira/csv.ts` and its tests, and remove the `csv-parse` dependency.

### Requirement: Work date and hours interpretation

**Reason**: The API returns ISO dates and integer seconds, so the month/day ambiguity, the `Period` column, and decimal-hours parsing no longer exist.

**Migration**: Delete `src/jira/fields.ts` and its tests. The worklog's own date and duration are used as returned.

### Requirement: Daily aggregation

**Reason**: The note format is kept but the `Issue summary` fallback and the out-of-month exclusion are removed; an empty description now contributes only the issue key.

**Migration**: See "Daily aggregation by work date". Rows no longer carry an issue summary.

### Requirement: Preview summary

**Reason**: The table is unchanged, but the summary no longer describes an export: it describes the month read from Tempo, and the zero-row case is a month without worklogs.

**Migration**: See "Monthly preview summary".

### Requirement: Preview warnings

**Reason**: The outside-month warning is removed because the requested range is authoritative; the identity and period mismatch warnings disappear with the export filename and `Period` column.

**Migration**: See "Monthly preview warnings".

### Requirement: Read-only preview

**Reason**: The export file no longer exists, and Jira and Tempo reads are now part of the run, so the requirement covers Jira reads as well as SAP writes.

**Migration**: See "Read-only behaviour".

### Requirement: Post-apply reconciliation

**Reason**: The comparison total now comes from the preview of the Tempo month instead of a CSV export.

**Migration**: See "Post-apply reconciliation against the preview".

### Requirement: Export directory configuration

**Reason**: No directory is scanned any more.

**Migration**: Remove `JIRA_EXPORT_DIR` and `src/import/config.ts`. Jira access is configured with `JIRA_HOST` and `JIRA_PAT`.
