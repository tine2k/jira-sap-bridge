# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Apply preview hours to SAP`
- TO: `### Requirement: Save preview hours to SAP`
- FROM: `### Requirement: Post-apply reconciliation against the preview`
- TO: `### Requirement: Post-save reconciliation against the preview`

## MODIFIED Requirements

### Requirement: Read-only behaviour

The tool SHALL send no SAP request before the user confirms the comparison. It SHALL send only read requests to Jira and SHALL never create, update, or delete a Tempo worklog. It SHALL save no SAP entry unless the user chooses Save or Semi-dry run, SHALL submit no entry unless the user confirms the submit step, and SHALL create, update, or delete at most the entries those choices allow.

#### Scenario: No SAP traffic

- **WHEN** the preview completes and the user has not confirmed the comparison
- **THEN** no SAP request has been made and no time entry has been created, updated, or deleted

#### Scenario: Jira is only read

- **WHEN** the preview, comparison, save, submit, semi-dry run, and reconciliation complete
- **THEN** every request sent to Jira was a read and no worklog was created, updated, or deleted

#### Scenario: Preview and comparison only

- **WHEN** the comparison completes and the user declines or cancels the save step
- **THEN** no time entry has been created, updated, or deleted

#### Scenario: Dry run writes nothing

- **WHEN** the user chooses dry run
- **THEN** no time entry has been created, updated, or deleted

#### Scenario: No submit without confirmation

- **WHEN** the save step completes and the user declines the submit step
- **THEN** only the save batch was sent to SAP and no submit batch was sent

### Requirement: SAP hours comparison

After the preview, the tool SHALL ask whether to continue to SAP, with Yes as the default answer. On confirmation it SHALL authenticate through the existing browser session flow, read the authenticated employee's entries for the first through last day of the selected month, keep the per-day entries, and print the hours SAP records, the hours the import would insert, and both entry counts. Declining or cancelling SHALL keep the preview-only exit and send no SAP request.

#### Scenario: User accepts the default answer

- **WHEN** the preview is shown and the user accepts the confirmation's default answer
- **THEN** the tool continues to the SAP comparison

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

- **WHEN** the `S4_*` connection settings are absent
- **THEN** the tool fails before the SAP request, names the missing settings, and exits non-zero

#### Scenario: No employee setting is required

- **WHEN** `EMPLOYEE_ID` is absent from the environment
- **THEN** the comparison reads the authenticated employee's entries and needs no employee setting

#### Scenario: SAP rejects the read

- **WHEN** SAP responds to the month read with a non-2xx status
- **THEN** the tool reports the status and SAP error body and exits non-zero

#### Scenario: Nothing is written

- **WHEN** the comparison completes and the user has not confirmed the save step
- **THEN** no time entry has been created, updated, or deleted

### Requirement: Save preview hours to SAP

After the comparison, the tool SHALL ask whether to save all preview hours to SAP. On save confirmation it SHALL save one SAP CATS entry per eligible preview day in one OData batch, using that day's aggregated hours and note, and SHALL report the number of entries saved and their total hours. A rejected operation SHALL save no day; the tool SHALL report the failure and exit non-zero. A completed save SHALL leave the entries unsubmitted.

#### Scenario: Apply creates one entry per preview day

- **WHEN** the preview contains three days totalling 16 h and the user confirms the save step
- **THEN** one save batch with three create operations is sent, one per day, the report shows the saved entry count and their total hours, and no submit batch is sent

#### Scenario: No preview days

- **WHEN** the preview contains no hours and the user confirms the save step
- **THEN** no batch is sent and the tool reports that there was nothing to save

#### Scenario: Entry rejected during the run

- **WHEN** SAP rejects one create operation in the save batch
- **THEN** no day is saved, the tool reports the status and error body, re-reads the month, submits nothing, and exits non-zero

#### Scenario: Never updates or deletes

- **WHEN** the save step runs
- **THEN** every operation in the save batch creates a new entry and none updates or deletes an existing entry

#### Scenario: Save leaves entries unsubmitted

- **WHEN** the save step completes
- **THEN** no submit batch was sent and the saved entries remain in status `10`

### Requirement: Refuse over-limit days

When any preview day totals more than 24 hours, the tool SHALL abort before sending any save batch, name the offending day, and exit non-zero.

#### Scenario: Day above 24 h blocks the apply

- **WHEN** one preview day totals 25 h and the user confirms the save step
- **THEN** no batch is sent, the day is named, and the tool exits non-zero

#### Scenario: Exactly 24 h is accepted

- **WHEN** a preview day totals exactly 24 h and every other day is within the limit
- **THEN** the save step sends a batch containing that day's create operation

### Requirement: Dry-run option

The save question SHALL offer Save, Semi-dry run, Dry run, and Cancel, with Dry run preselected. The tool SHALL accept a `--dry-run` option for `npm run import`. In a dry run it SHALL report each entry it would save and each day it would skip, SHALL send no save or submit batch, and SHALL change nothing in SAP.

#### Scenario: Dry run from the prompt

- **WHEN** the user chooses dry run at the save question
- **THEN** the planned entries and skipped days are reported and no batch is sent

#### Scenario: Dry run from the command line

- **WHEN** `npm run import -- --dry-run` runs and reaches the save step
- **THEN** it behaves as a dry run without asking whether to save and sends no batch

#### Scenario: Dry run touches nothing

- **WHEN** the dry run completes
- **THEN** every SAP request made during the run was a read and no entry was created, updated, or deleted

### Requirement: Semi-dry run option

The save question SHALL offer a semi-dry run choice, and `npm run import` SHALL accept a `--semi-dry-run` option that selects it without asking whether to save. A semi-dry run SHALL save at most one SAP entry, for the earliest preview day that is eligible to be saved, and SHALL NOT submit it.

#### Scenario: Semi-dry run from the prompt

- **WHEN** the user chooses semi-dry run at the save question
- **THEN** one save batch with one create operation is sent for the earliest eligible day, no submit batch is sent, and the report shows that day plus the days left unsaved

#### Scenario: Semi-dry run from the command line

- **WHEN** `npm run import -- --semi-dry-run` runs and reaches the save step
- **THEN** it behaves as a semi-dry run without asking whether to save, sends one create operation at most in one save batch, and sends no submit batch

#### Scenario: Earliest eligible day is chosen

- **WHEN** the preview has days on 2026-11-02 and 2026-11-03 and 2026-11-02 already has a SAP entry
- **THEN** the semi-dry run saves an entry only for 2026-11-03

#### Scenario: No writable day

- **WHEN** every preview day already has a SAP entry
- **THEN** the semi-dry run sends no batch and reports that the days were skipped

#### Scenario: Later days stay untouched

- **WHEN** the semi-dry run completes and the preview holds three eligible days
- **THEN** the remaining two days are reported as not saved and no create operation is sent for them

#### Scenario: Over-limit day blocks the write

- **WHEN** any preview day totals more than 24 hours and the user chooses semi-dry run
- **THEN** no batch is sent, the offending day is named, and the tool exits non-zero

#### Scenario: Conflicting options

- **WHEN** `npm run import` receives both `--dry-run` and `--semi-dry-run`
- **THEN** the tool reports a usage error and runs no Jira or SAP request

### Requirement: Post-save reconciliation against the preview

After Save, Semi-dry run, or Dry run finishes, the tool SHALL re-read the selected month from SAP, sum the recorded hours, and compare that total with the import's total hours. It SHALL report both totals and their difference, and SHALL report whether the totals match.

#### Scenario: Applied total matches the preview

- **WHEN** the save created every missing day and SAP now records the preview total
- **THEN** the reconciliation reports both totals as equal

#### Scenario: Skipped days leave a shortfall

- **WHEN** days were skipped because SAP already held entries with different hours
- **THEN** the reconciliation reports the SAP total, the preview total, and the difference

#### Scenario: Semi-dry run reports the shortfall

- **WHEN** the semi-dry run saved only the first eligible day
- **THEN** the reconciliation reports the SAP total including that day and the unchanged preview total

#### Scenario: Dry run reports the unchanged SAP total

- **WHEN** the dry run completes
- **THEN** the reconciliation reports the current SAP total and the preview total without claiming that SAP changed

#### Scenario: Reconciliation read rejected

- **WHEN** SAP rejects the reconciliation read with a non-2xx status
- **THEN** the tool reports the status and SAP error body and exits non-zero

## ADDED Requirements

### Requirement: Submit saved entries after saving

After a successful save, the tool SHALL ask whether to submit, defaulting to not submitting. With status-`10` entries from before the run, it SHALL offer the whole month, only this run's entries, or neither. It SHALL submit only status-`10` entries in one OData batch and report the count and hours. A rejected operation SHALL submit none; the tool SHALL report, re-read the month, and exit non-zero.

#### Scenario: Submit prompt after saving

- **WHEN** three entries were saved and the month held no status-`10` entry before the run
- **THEN** the tool asks whether to submit the three saved entries and preselects not submitting

#### Scenario: Only the entries saved by the run

- **WHEN** two status-`10` entries existed before the run, the run saved three entries, and the user chooses only the saved entries
- **THEN** one submit batch with three update operations is sent and the two earlier entries remain saved and unsubmitted

#### Scenario: Submit the whole month

- **WHEN** two status-`10` entries existed before the run, the run saved three entries, and the user chooses the whole month
- **THEN** one submit batch with five update operations is sent and all five entries are reported as submitted

#### Scenario: Keep the entries saved

- **WHEN** the user declines the submit step
- **THEN** no submit batch is sent and the saved entries stay in status `10`

#### Scenario: Nothing saved but earlier entries exist

- **WHEN** the run saved no entries and the month holds status-`10` entries from before the run
- **THEN** the tool offers to submit the whole month

#### Scenario: No status-10 entry to submit

- **WHEN** the run saved no entries and the month holds no status-`10` entry
- **THEN** no submit question is shown and no submit batch is sent

#### Scenario: Submit failure leaves nothing submitted

- **WHEN** one update operation in the submit batch is rejected
- **THEN** none of the selected entries is submitted, the tool reports the failure, re-reads the month, and exits non-zero

### Requirement: Warn about unsubmitted entries in the month

After the SAP phase, the tool SHALL report the entries in the selected month that remain in status `10`, with their count and total hours. The warning SHALL appear after a dry run, a semi-dry run, a declined submit, a failed save, or a failed submit. It SHALL NOT appear when no status-`10` entry remains.

#### Scenario: Warning after declining submit

- **WHEN** entries were saved and the user declines the submit step
- **THEN** the tool reports how many entries and hours in the month remain saved and not submitted

#### Scenario: Warning after a dry run

- **WHEN** a dry run completes and the month already holds status-`10` entries
- **THEN** the tool reports those entries and their hours without writing anything

#### Scenario: Warning after a semi-dry run

- **WHEN** a semi-dry run saved one entry and left it unsubmitted
- **THEN** the warning includes that entry

#### Scenario: Warning after a failed save

- **WHEN** the save batch is rejected
- **THEN** the warning reports the entries in the month that remain saved and not submitted

#### Scenario: Warning after a failed submit

- **WHEN** the submit batch is rejected
- **THEN** the warning reports the entries that remain saved and not submitted

#### Scenario: No warning when everything is submitted

- **WHEN** the month holds no status-`10` entry after the submit step
- **THEN** the tool reports no unsubmitted-entry warning
