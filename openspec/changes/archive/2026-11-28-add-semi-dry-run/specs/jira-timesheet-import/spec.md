# Spec Delta

## ADDED Requirements

### Requirement: Semi-dry run option

The apply question SHALL offer a semi-dry run choice, and `npm run import` SHALL accept a `--semi-dry-run` option that selects it without asking whether to write. A semi-dry run SHALL create at most one SAP entry, for the earliest preview day that is eligible to be written.

#### Scenario: Semi-dry run from the prompt

- **WHEN** the user chooses semi-dry run at the apply question
- **THEN** exactly one create request is sent for the earliest eligible day, and the report shows that day plus the days left unwritten

#### Scenario: Semi-dry run from the command line

- **WHEN** `npm run import -- --semi-dry-run` runs and reaches the apply step
- **THEN** it behaves as a semi-dry run without asking whether to write and sends one create request at most

#### Scenario: Earliest eligible day is chosen

- **WHEN** the preview has days on 2026-11-02 and 2026-11-03 and 2026-11-02 already has a SAP entry
- **THEN** the semi-dry run creates an entry only for 2026-11-03

#### Scenario: No writable day

- **WHEN** every preview day already has a SAP entry
- **THEN** the semi-dry run sends no create request and reports that the days were skipped

#### Scenario: Later days stay untouched

- **WHEN** the semi-dry run completes and the preview holds three eligible days
- **THEN** the remaining two days are reported as not written and no create request is sent for them

#### Scenario: Over-limit day blocks the write

- **WHEN** any preview day totals more than 24 hours and the user chooses semi-dry run
- **THEN** no create request is sent, the offending day is named, and the tool exits non-zero

#### Scenario: Conflicting options

- **WHEN** `npm run import` receives both `--dry-run` and `--semi-dry-run`
- **THEN** the tool reports a usage error and runs no Jira or SAP request

## MODIFIED Requirements

### Requirement: Read-only behaviour

The tool SHALL send no SAP request before the user confirms the comparison. It SHALL send only read requests to Jira and SHALL never create, update, or delete a Tempo worklog. It SHALL create no SAP entry unless the user chooses Apply or Semi-dry run, and SHALL create at most the days those choices allow.

#### Scenario: No SAP traffic

- **WHEN** the preview completes and the user has not confirmed the comparison
- **THEN** no SAP request has been made and no time entry has been created, updated, or deleted

#### Scenario: Jira is only read

- **WHEN** the preview, comparison, apply, semi-dry run, and reconciliation complete
- **THEN** every request sent to Jira was a read and no worklog was created, updated, or deleted

#### Scenario: Preview and comparison only

- **WHEN** the comparison completes and the user declines or cancels the apply step
- **THEN** no time entry has been created, updated, or deleted

#### Scenario: Dry run writes nothing

- **WHEN** the user chooses dry run
- **THEN** no time entry has been created, updated, or deleted

### Requirement: Dry-run option

The apply question SHALL offer Apply, Semi-dry run, Dry run, and Cancel, with Dry run preselected. The tool SHALL accept a `--dry-run` option for `npm run import`. In a dry run it SHALL report each entry it would create and each day it would skip, SHALL send no create request, and SHALL change nothing in SAP.

#### Scenario: Dry run from the prompt

- **WHEN** the user chooses dry run at the apply question
- **THEN** the planned entries and skipped days are reported and no create request is sent

#### Scenario: Dry run from the command line

- **WHEN** `npm run import -- --dry-run` runs and reaches the apply step
- **THEN** it behaves as a dry run without asking whether to write and sends no create request

#### Scenario: Dry run touches nothing

- **WHEN** the dry run completes
- **THEN** every SAP request made during the run was a read and no entry was created, updated, or deleted

### Requirement: Post-apply reconciliation against the preview

After Apply, Semi-dry run, or Dry run finishes, the tool SHALL re-read the selected month from SAP, sum the recorded hours, and compare that total with the import's total hours. It SHALL report both totals and their difference, and SHALL report whether the totals match.

#### Scenario: Applied total matches the preview

- **WHEN** the apply created every missing day and SAP now records the preview total
- **THEN** the reconciliation reports both totals as equal

#### Scenario: Skipped days leave a shortfall

- **WHEN** days were skipped because SAP already held entries with different hours
- **THEN** the reconciliation reports the SAP total, the preview total, and the difference

#### Scenario: Semi-dry run reports the shortfall

- **WHEN** the semi-dry run created only the first eligible day
- **THEN** the reconciliation reports the SAP total including that day and the unchanged preview total

#### Scenario: Dry run reports the unchanged SAP total

- **WHEN** the dry run completes
- **THEN** the reconciliation reports the current SAP total and the preview total without claiming that SAP changed

#### Scenario: Reconciliation read rejected

- **WHEN** SAP rejects the reconciliation read with a non-2xx status
- **THEN** the tool reports the status and SAP error body and exits non-zero
