# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
