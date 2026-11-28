# Spec Delta

## MODIFIED Requirements

### Requirement: Create imported daily entries

The monthly import SHALL create at most one SAP time entry per preview day through the same entry data model, using the employee, data entry profile, and accounting assignment configuration. It SHALL create entries only after the user confirms the apply step or chooses the semi-dry run, which allows at most one entry, and SHALL NOT update or delete an existing entry.

#### Scenario: Import creates a daily entry

- **WHEN** the import applies a preview day with 7.5 h and an aggregated note
- **THEN** one SAP entry is created for that day with the day's hours and note

#### Scenario: Import uses the configured entry settings

- **WHEN** the import applies a day and `ENTRY_PROFILE` or `ENTRY_EXTRA_DATA_FIELDS` is set
- **THEN** the created entry uses that profile and those assignment fields

#### Scenario: No import write without confirmation

- **WHEN** the user has not confirmed the apply step, chosen the semi-dry run, or chose a dry run
- **THEN** no create request is sent and no entry is created

#### Scenario: Semi-dry run creates one entry

- **WHEN** the user chooses the semi-dry run
- **THEN** only the earliest eligible preview day produces a create request
