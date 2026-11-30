# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Create imported daily entries`
- TO: `### Requirement: Save imported daily entries`

## MODIFIED Requirements

### Requirement: Save imported daily entries

The monthly import SHALL save at most one SAP time entry per preview day in one OData batch, using the authenticated employee, the configured data entry profile, and the resolved task assignment. It SHALL save each entry unreleased so it stays in status `10`, SHALL save only after the user confirms the save step or chooses the semi-dry run, which allows at most one entry, and SHALL save no day when any operation in the batch is rejected.

#### Scenario: Import creates a daily entry

- **WHEN** the import saves a preview day with 7.5 h and an aggregated note
- **THEN** one create operation for that day is sent in the batch, the entry is created with the day's hours and note, and the entry is not submitted

#### Scenario: Import uses the configured entry settings

- **WHEN** the import saves a day and `ENTRY_PROFILE` is set
- **THEN** the created entry uses that profile

#### Scenario: Import uses the resolved task assignment

- **WHEN** the import saves a day and the resolved task carries accounting fields
- **THEN** the created entry uses that task's purchase order, purchase order item, work package, and WBS element

#### Scenario: No import write without confirmation

- **WHEN** the user has not confirmed the save step, chosen the semi-dry run, or chose a dry run
- **THEN** no batch is sent and no entry is created

#### Scenario: Semi-dry run creates one entry

- **WHEN** the user chooses the semi-dry run
- **THEN** the batch holds one create operation for the earliest eligible preview day and no submit batch is sent

#### Scenario: Saved entry stays unsubmitted

- **WHEN** a preview day has been saved
- **THEN** its SAP entry keeps the release flag blank and remains in status `10`

#### Scenario: Saving never updates or deletes

- **WHEN** the save step runs
- **THEN** every operation in the batch creates a new entry and none updates or deletes an existing entry

#### Scenario: Bulk save is atomic

- **WHEN** one create operation in the save batch is rejected
- **THEN** no preview day is saved, the failure is reported, and the tool exits non-zero

## ADDED Requirements

### Requirement: Submit saved import entries for approval

The tool SHALL submit the selected status-`10` entries in one OData batch by updating each with its release flag set. The selection SHALL be the entries saved by the current run or every status-`10` entry in the selected month. It SHALL NOT update status `20`/`30` or rejected entries, and a rejected operation SHALL submit none of the selected entries.

#### Scenario: Submit entries saved by the run

- **WHEN** the run saved three entries and the user chooses to submit only those entries
- **THEN** one batch with three update operations is sent, all three are reported as submitted, and the month's other entries are left untouched

#### Scenario: Submit the whole month

- **WHEN** the month held two status-`10` entries before the run, the run saved three entries, and the user chooses the whole month
- **THEN** one batch with five update operations is sent and all five entries are reported as submitted

#### Scenario: Already submitted entries are left alone

- **WHEN** the month holds an entry in status `20` or `30`
- **THEN** no release update is sent for that entry

#### Scenario: Rejected entries are left alone

- **WHEN** the month holds a rejected entry
- **THEN** it is not submitted and no release update is sent for it

#### Scenario: Submit failure leaves nothing submitted

- **WHEN** one update operation in the submit batch is rejected
- **THEN** none of the selected entries is submitted, the failure is reported, and the tool exits non-zero

#### Scenario: No status-10 entry is selected

- **WHEN** no entry was saved and the month holds no status-`10` entry
- **THEN** no submit batch is sent
