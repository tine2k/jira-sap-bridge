# Spec Delta

## MODIFIED Requirements

### Requirement: Add a time entry

The `add` command SHALL create exactly one SAP time entry per invocation from the configured employee, date, hours, data entry profile, note, and accounting assignment, and SHALL report the generated record ID. The tool SHALL NOT update or delete entries. A request rejected for a missing CSRF token MAY be retried once.

#### Scenario: Entry created

- **WHEN** `add` runs with a valid session and complete entry settings
- **THEN** exactly one entry is created and the generated Counter is reported

#### Scenario: SAP rejects the entry

- **WHEN** SAP responds with a non-2xx status
- **THEN** the tool reports the status and SAP error body, exits non-zero, and does not report a Counter

#### Scenario: Missing configuration

- **WHEN** a required setting such as `EMPLOYEE_ID`, `ENTRY_DATE`, or `ENTRY_HOURS` is absent
- **THEN** the tool fails before any network call and names the missing setting

## ADDED Requirements

### Requirement: Create imported daily entries

The monthly import SHALL create at most one SAP time entry per preview day through the same entry data model, using the employee, data entry profile, and accounting assignment configuration. It SHALL create entries only after the user confirms the apply step and SHALL NOT update or delete an existing entry.

#### Scenario: Import creates a daily entry

- **WHEN** the import applies a preview day with 7.5 h and an aggregated note
- **THEN** one SAP entry is created for that day with the day's hours and note

#### Scenario: Import uses the configured entry settings

- **WHEN** the import applies a day and `ENTRY_PROFILE` or `ENTRY_EXTRA_DATA_FIELDS` is set
- **THEN** the created entry uses that profile and those assignment fields

#### Scenario: No import write without confirmation

- **WHEN** the user has not confirmed the apply step or chose a dry run
- **THEN** no create request is sent and no entry is created
