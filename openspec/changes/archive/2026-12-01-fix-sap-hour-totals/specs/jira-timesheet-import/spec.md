# Spec Delta

## MODIFIED Requirements

### Requirement: SAP hours comparison

After the preview, the tool SHALL ask whether to continue to SAP, with Yes as the default answer. On confirmation it SHALL authenticate through the existing browser session flow, read the authenticated employee's entries for the first through last day of the selected month, keep the per-day entries, and print the hours SAP records across the days it holds, plus the hours and days the import would insert after skipping preview days SAP already holds. Declining or cancelling SHALL keep the preview-only exit and send no SAP request.

#### Scenario: User accepts the default answer

- **WHEN** the preview is shown and the user accepts the confirmation's default answer
- **THEN** the tool continues to the SAP comparison

#### Scenario: User declines the comparison

- **WHEN** the preview is shown and the user declines to continue
- **THEN** the tool reports that nothing was sent to SAP and no SAP request is made

#### Scenario: Recorded and planned hours are reported

- **WHEN** SAP holds 7 h across 1 day, the preview totals 159 h across 20 days, and 1 preview day already has a SAP entry
- **THEN** the tool reports 7 h recorded across 1 day and 152 h to insert across 19 days

#### Scenario: SAP holds no entries for the month

- **WHEN** the employee has no SAP entries in the selected month
- **THEN** the tool reports 0 h recorded across 0 days and still reports the hours and days the import would insert

#### Scenario: Every preview day is already recorded

- **WHEN** every preview day has an existing SAP entry
- **THEN** the tool reports that the import would insert 0 h across 0 days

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

After the comparison, the tool SHALL ask whether to save the writable preview hours to SAP. On save confirmation it SHALL save one SAP CATS entry per eligible preview day in one OData batch, using that day's aggregated hours and note, and SHALL report the number of days saved and their total hours. A rejected operation SHALL save no day; the tool SHALL report the failure and exit non-zero. A completed save SHALL leave the entries unsubmitted.

#### Scenario: Apply creates one entry per preview day

- **WHEN** the preview contains three days totalling 16 h, none of them recorded in SAP, and the user confirms the save step
- **THEN** one save batch with three create operations is sent, one per day, the report shows 3 days saved and 16 h, and no submit batch is sent

#### Scenario: The save prompt and report exclude recorded days

- **WHEN** the preview contains three days totalling 16 h and one of those days already has a SAP entry with 4 h
- **THEN** the save question offers the remaining writable hours and the report shows 2 days saved and 12 h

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

### Requirement: Post-save reconciliation against the preview

After Save, Semi-dry run, or Dry run finishes, the tool SHALL re-read the selected month from SAP, sum the recorded hours, and compare that total with the full preview total, not with the writable subset reported by the comparison. It SHALL report both totals and their difference, and SHALL report whether the totals match.

#### Scenario: Applied total matches the preview

- **WHEN** the save created every missing day and SAP now records the preview total
- **THEN** the reconciliation reports both totals as equal

#### Scenario: Skipped days leave a shortfall

- **WHEN** days were skipped because SAP already held entries with different hours
- **THEN** the reconciliation reports the SAP total, the preview total, and the difference

#### Scenario: Writable total is lower than the preview total

- **WHEN** the comparison reports 152 h to insert and the preview totals 159 h because 7 h are already recorded in SAP
- **THEN** the reconciliation compares the post-save SAP total with 159 h and does not treat the 7 h as a missing write

#### Scenario: Semi-dry run reports the shortfall

- **WHEN** the semi-dry run saved only the first eligible day
- **THEN** the reconciliation reports the SAP total including that day and the unchanged preview total

#### Scenario: Dry run reports the unchanged SAP total

- **WHEN** the dry run completes
- **THEN** the reconciliation reports the current SAP total and the preview total without claiming that SAP changed

#### Scenario: Reconciliation read rejected

- **WHEN** SAP rejects the reconciliation read with a non-2xx status
- **THEN** the tool reports the status and SAP error body and exits non-zero

### Requirement: Submit saved entries after saving

After a successful save, the tool SHALL ask whether to submit, defaulting to not submitting. With status-`10` entries from before the run, it SHALL offer the whole month, only this run's saved days, or neither. It SHALL submit only status-`10` entries in one OData batch and report the count of days and their hours. A rejected operation SHALL submit none; the tool SHALL report, re-read the month, and exit non-zero.

#### Scenario: Submit prompt after saving

- **WHEN** three days were saved and the month held no status-`10` entry before the run
- **THEN** the tool asks whether to submit the three saved days and preselects not submitting

#### Scenario: Only the entries saved by the run

- **WHEN** two status-`10` days existed before the run, the run saved three days, and the user chooses only the saved days
- **THEN** one submit batch with three update operations is sent and the two earlier days remain saved and unsubmitted

#### Scenario: Submit the whole month

- **WHEN** two status-`10` days existed before the run, the run saved three days, and the user chooses the whole month
- **THEN** one submit batch with five update operations is sent and all five days are reported as submitted

#### Scenario: Keep the entries saved

- **WHEN** the user declines the submit step
- **THEN** no submit batch is sent and the saved entries stay in status `10`

#### Scenario: Nothing saved but earlier entries exist

- **WHEN** the run saved no days and the month holds status-`10` entries from before the run
- **THEN** the tool offers to submit the whole month

#### Scenario: No status-10 entry to submit

- **WHEN** the run saved no days and the month holds no status-`10` entry
- **THEN** no submit question is shown and no submit batch is sent

#### Scenario: Submit failure leaves nothing submitted

- **WHEN** one update operation in the submit batch is rejected
- **THEN** none of the selected entries is submitted, the tool reports the failure, re-reads the month, and exits non-zero

### Requirement: Warn about unsubmitted entries in the month

After the SAP phase, the tool SHALL report the days in the selected month whose entries remain in status `10`, with their count of days and total hours. The warning SHALL appear after a dry run, a semi-dry run, a declined submit, a failed save, or a failed submit. It SHALL NOT appear when no status-`10` entry remains.

#### Scenario: Warning after declining submit

- **WHEN** entries were saved and the user declines the submit step
- **THEN** the tool reports how many days and hours in the month remain saved and not submitted

#### Scenario: Warning after a dry run

- **WHEN** a dry run completes and the month already holds status-`10` entries
- **THEN** the tool reports those days and their hours without writing anything

#### Scenario: Warning after a semi-dry run

- **WHEN** a semi-dry run saved one day and left it unsubmitted
- **THEN** the warning includes that day

#### Scenario: Warning after a failed save

- **WHEN** the save batch is rejected
- **THEN** the warning reports the days in the month that remain saved and not submitted

#### Scenario: Warning after a failed submit

- **WHEN** the submit batch is rejected
- **THEN** the warning reports the days that remain saved and not submitted

#### Scenario: No warning when everything is submitted

- **WHEN** the month holds no status-`10` entry after the submit step
- **THEN** the tool reports no unsubmitted-entry warning

## ADDED Requirements

### Requirement: Report saved days without a submit counter

When a saved day cannot be linked to an SAP entry counter, the tool SHALL keep reporting that day as saved and SHALL report that it cannot be submitted, with its hours. It SHALL NOT silently omit the day from the reported save or submit totals.

#### Scenario: A saved day has no counter

- **WHEN** SAP saves a day but neither the save response nor a follow-up read supplies its counter
- **THEN** the save report still counts that day and its hours, and a separate line states that the day cannot be submitted

#### Scenario: Missing counter does not shrink the submit totals

- **WHEN** 19 days totalling 152 h were saved and one of them has no counter
- **THEN** the submit options report the 18 submittable days and 143 h together with the 1 day and 9 h that cannot be submitted, not a silent 18-day total
