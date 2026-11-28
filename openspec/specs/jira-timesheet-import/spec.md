# jira-timesheet-import Specification

## Purpose

Turns a monthly Jira CSV export into a reviewed, per-day picture of worked hours so the user can confirm what will be recorded before anything is sent to SAP.

## Requirements

### Requirement: Reporting month selection

The tool SHALL begin by searching the export directory for matching exports and SHALL offer the matching export files, one option per file, each shown as the name of its calendar month followed by the filename in brackets. Only files that match the export pattern and span one full calendar month SHALL be offered. The tool SHALL propose a default file: the export for the previous month on calendar days 1–10 and the export for the current month on days 11–31, when that file exists; otherwise the most recent export file. The user SHALL be able to choose a different offered file before continuing.

#### Scenario: Only exported months are offered

- **WHEN** exports exist for two months in the export directory
- **THEN** the picker lists exactly those two exports, each as `<Month YYYY> (<filename>)`, and no other months

#### Scenario: Default at the start of a month

- **WHEN** the tool starts on a calendar day between 1 and 10 and the previous month has a matching export
- **THEN** the export file for the previous month is proposed as the default

#### Scenario: Default later in a month

- **WHEN** the tool starts on a calendar day between 11 and 31 and the current month has a matching export
- **THEN** the export file for the current month is proposed as the default

#### Scenario: Date-based default has no export

- **WHEN** the date-based default month has no matching export but other months do
- **THEN** the most recent export file is proposed as the default

#### Scenario: User chooses another month

- **WHEN** the user selects an offered file other than the proposed default
- **THEN** discovery and parsing use the first through last calendar day of the month that file's name covers

### Requirement: Export file discovery

The tool SHALL search the configured export directory for CSV files named `User_ <Name>_<YYYY-MM-DD>_<YYYY-MM-DD>.csv`, where the two dates are the first and last calendar day of the same month. Files that do not match this pattern SHALL be ignored. The tool SHALL derive the offered export files from the matching files before asking the user to choose.

#### Scenario: Exactly one export matches

- **WHEN** exactly one file in the directory matches the pattern
- **THEN** the tool offers that single file and the picker shows its filename

#### Scenario: Several exports match

- **WHEN** more than one file in the directory matches the pattern
- **THEN** the tool lists every candidate filename and requires an explicit selection before continuing

#### Scenario: No export matches

- **WHEN** no file in the export directory matches the pattern
- **THEN** the tool reports the searched directory, asks the user to download the monthly export from Tempo/Jira, and produces no preview

#### Scenario: Non-matching files are ignored

- **WHEN** the directory contains files whose names do not follow the pattern or whose dates do not span one full calendar month
- **THEN** those files are not offered

### Requirement: Person identity from the export

The tool SHALL derive the person's name from the filename segment before the date range, SHALL treat the last whitespace-separated token as the first name, and SHALL address the user by it. The tool SHALL greet the user by that first name on startup, directly after the intro and before the export picker, using the export file proposed as the default; when no export file exists, no greeting SHALL be shown. When the CSV `Full name` value differs from the filename name, the tool SHALL warn.

#### Scenario: Greeting uses the first name

- **WHEN** the filename contains `Muster-Lang Anna` before the date range
- **THEN** the tool addresses the user as `Anna`

#### Scenario: Greeting on startup

- **WHEN** the tool starts and at least one export file is offered
- **THEN** the greeting `Hi <first name>` is shown before the export picker, using the first name from the proposed default export

#### Scenario: No greeting without an export

- **WHEN** the tool starts and no export file is offered
- **THEN** no greeting is shown and the download prompt is reported instead

#### Scenario: Preview does not repeat the identity

- **WHEN** the preview summary is rendered after an export is chosen
- **THEN** the summary header shows neither the `Hi <first name>` greeting nor the person's name

#### Scenario: Filename and CSV name disagree

- **WHEN** the filename name and the CSV `Full name` value differ
- **THEN** the preview includes a warning naming both values

### Requirement: Jira CSV parsing

The tool SHALL parse the export as comma-separated data and SHALL support CRLF line endings, an optional byte-order mark, quoted fields, embedded commas, and doubled quotes. It SHALL ignore rows in which `Issue Key`, `Work date`, and `Hours` are all empty.

#### Scenario: Quoted values are preserved

- **WHEN** a field contains a comma or a doubled quote inside quotes
- **THEN** the parsed value keeps the comma or a single quote character

#### Scenario: Trailing blank rows are ignored

- **WHEN** the export contains comma-only rows after the last entry
- **THEN** those rows produce no day entries and no warnings

#### Scenario: Required columns are missing

- **WHEN** the header lacks `Issue Key`, `Hours`, or `Work date`
- **THEN** the tool reports the missing column and produces no preview

### Requirement: Work date and hours interpretation

The tool SHALL read `Work date` as either a month-first `M/D/YY` date or an ISO `YYYY-MM-DD` date, each with an optional `H:mm` time. For the month-first form it SHALL resolve month/day order against the selected month and the `Period` column. The ISO form is unambiguous and SHALL be used as written. The tool SHALL read `Hours` as a positive decimal number. A row with an unparseable date or non-positive hours SHALL be reported and excluded.

#### Scenario: Month-first date is parsed

- **WHEN** `Work date` is `11/2/26 0:00` for a November 2026 export
- **THEN** the entry is assigned to 2026-11-02

#### Scenario: ISO date is parsed

- **WHEN** `Work date` is `2026-11-26 00:00` for a November 2026 export
- **THEN** the entry is assigned to 2026-11-26 and no warning is produced

#### Scenario: Ambiguous date is resolved by context

- **WHEN** a month-first date could be read as either month-first or day-first
- **THEN** the reading that falls inside the selected month and matches `Period` is used

#### Scenario: Invalid row is excluded

- **WHEN** a row has an unparseable `Work date` or a zero or negative `Hours`
- **THEN** the tool warns about that row and leaves it out of the aggregation

### Requirement: Daily aggregation

The tool SHALL group entries by calendar work date, SHALL sum their `Hours`, SHALL group the day's entries by `Issue Key`, and SHALL build the description as `KEY: description, description; KEY2: description`. When `Work Description` is empty, the tool SHALL use `Issue summary` for that entry.

#### Scenario: Several entries on one day are summed

- **WHEN** a day has four entries totalling seven hours
- **THEN** the day appears once with seven hours and four entries

#### Scenario: Repeated issue key is merged

- **WHEN** the same `Issue Key` appears twice on one day with different descriptions
- **THEN** the key appears once and its descriptions are joined with a comma

#### Scenario: Empty description falls back to summary

- **WHEN** an entry has an empty `Work Description`
- **THEN** the aggregated description uses the row's `Issue summary`

### Requirement: Preview summary

Before any SAP interaction, the tool SHALL display a per-day table containing the date and weekday, summed hours, entry count, and aggregated description, together with the selected month, total hours, and the number of days with entries. The table SHALL start with a blank spanning row containing a left-aligned, colored `Week <ISO week number>` title for the first day and repeat it at each week change. Week titles SHALL draw no horizontal rule and never appear after the last day.

#### Scenario: Summary reflects the export

- **WHEN** a November 2026 export contains eight entries over two days totalling sixteen hours
- **THEN** the preview shows two day rows, sixteen total hours, and eight total entries

#### Scenario: Export has no data rows

- **WHEN** the export parses to zero data rows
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

### Requirement: Preview warnings

The preview SHALL warn about weekend entries, days above twelve hours, days above twenty-four hours, work dates outside the selected month, identity mismatch, period mismatch, and description truncation.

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

#### Scenario: Date outside the selected month

- **WHEN** a parsed work date falls outside the selected month
- **THEN** the preview warns and excludes it from the month total

### Requirement: SAP hours comparison

After the preview, the tool SHALL ask whether to continue to SAP. On confirmation it SHALL authenticate through the existing browser session flow, read the `EMPLOYEE_ID` entries for the first through last day of the selected export month, keep the per-day entries, and print the hours SAP records, the hours the import would insert, and both entry counts. Declining SHALL keep the preview-only exit and send no SAP request.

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

### Requirement: Read-only preview

The tool SHALL NOT modify the export file. It SHALL send no SAP request before the user confirms the comparison. Unless the user confirms the apply step, it SHALL create, update, and delete no SAP entry.

#### Scenario: No SAP traffic

- **WHEN** the preview completes and the user has not confirmed the comparison
- **THEN** no SAP request has been made and no time entry has been created, updated, or deleted

#### Scenario: Export is untouched

- **WHEN** the preview, comparison, apply, and reconciliation complete
- **THEN** the export file content is unchanged

#### Scenario: Preview and comparison only

- **WHEN** the comparison completes and the user declines or cancels the apply step
- **THEN** no time entry has been created, updated, or deleted

### Requirement: Apply preview hours to SAP

After the comparison, the tool SHALL ask whether to apply all preview hours to SAP. On apply confirmation it SHALL create one SAP CATS entry per eligible preview day, using that day's aggregated hours and note, and SHALL report the number of entries created and their total hours. It SHALL stop at the first rejected entry, report the failure and the entries already created, and exit non-zero.

#### Scenario: Apply creates one entry per preview day

- **WHEN** the preview contains three days totalling 16 h and the user confirms the apply step
- **THEN** exactly three create requests are sent, one per day, and the report shows the created entry count and their total hours

#### Scenario: No preview days

- **WHEN** the preview contains no hours and the user confirms the apply step
- **THEN** no create request is sent and the tool reports that there was nothing to apply

#### Scenario: Entry rejected during the run

- **WHEN** SAP rejects one create request after earlier entries were created
- **THEN** the tool reports the status, error body, and created entries, sends no further create requests, and exits non-zero

#### Scenario: Never updates or deletes

- **WHEN** the apply step runs
- **THEN** every SAP request it sends for writing creates a new entry and none updates or deletes an existing entry

### Requirement: Skip days already recorded in SAP

The tool SHALL NOT create an entry for a preview day that already has at least one SAP entry in the selected month. It SHALL report each skipped day with its hours.

#### Scenario: A recorded day is skipped

- **WHEN** 2026-11-03 already has a SAP entry and the preview has hours for that day
- **THEN** no entry is created for 2026-11-03 and the day is reported as skipped

#### Scenario: Every day is already recorded

- **WHEN** every preview day has an existing SAP entry
- **THEN** no create request is sent and the tool reports all days as skipped

#### Scenario: Only missing days are written

- **WHEN** the preview has five days and two already have SAP entries
- **THEN** entries are created for the three remaining days and the two existing days are reported as skipped

### Requirement: Refuse over-limit days

When any preview day totals more than 24 hours, the tool SHALL abort before sending any create request, name the offending day, and exit non-zero.

#### Scenario: Day above 24 h blocks the apply

- **WHEN** one preview day totals 25 h and the user confirms the apply step
- **THEN** no create request is sent, the day is named, and the tool exits non-zero

#### Scenario: Exactly 24 h is accepted

- **WHEN** a preview day totals exactly 24 h and every other day is within the limit
- **THEN** the apply step sends that day's create request

### Requirement: Dry-run option

The tool SHALL accept a `--dry-run` option for `npm run import` and SHALL offer a dry-run choice in the apply question. In a dry run it SHALL report each entry it would create and each day it would skip, SHALL send no create request, and SHALL change nothing in SAP.

#### Scenario: Dry run from the prompt

- **WHEN** the user chooses dry run at the apply question
- **THEN** the planned entries and skipped days are reported and no create request is sent

#### Scenario: Dry run from the command line

- **WHEN** `npm run import -- --dry-run` runs and reaches the apply step
- **THEN** it behaves as a dry run without asking whether to write and sends no create request

#### Scenario: Dry run touches nothing

- **WHEN** the dry run completes
- **THEN** every SAP request made during the run was a read and no entry was created, updated, or deleted

### Requirement: Post-apply reconciliation

After the apply or dry run finishes, the tool SHALL re-read the selected month from SAP, sum the recorded hours, and compare that total with the CSV total hours. It SHALL report both totals and their difference, and SHALL report whether the totals match.

#### Scenario: Applied total matches the CSV

- **WHEN** the apply created every missing day and SAP now records the CSV total
- **THEN** the reconciliation reports both totals as equal

#### Scenario: Skipped days leave a shortfall

- **WHEN** days were skipped because SAP already held entries with different hours
- **THEN** the reconciliation reports the SAP total, the CSV total, and the difference

#### Scenario: Dry run reports the unchanged SAP total

- **WHEN** the dry run completes
- **THEN** the reconciliation reports the current SAP total and the CSV total without claiming that SAP changed

#### Scenario: Reconciliation read rejected

- **WHEN** SAP rejects the reconciliation read with a non-2xx status
- **THEN** the tool reports the status and SAP error body and exits non-zero

### Requirement: Export directory configuration

The tool SHALL read the export directory from `JIRA_EXPORT_DIR`, SHALL default to the user's Downloads folder, and SHALL expand a leading `~`. Discovery SHALL run against this directory before any file is offered.

#### Scenario: Default directory

- **WHEN** `JIRA_EXPORT_DIR` is unset
- **THEN** the tool searches the user's Downloads folder first

#### Scenario: Configured directory

- **WHEN** `JIRA_EXPORT_DIR` is set to another directory
- **THEN** the tool searches only that directory
