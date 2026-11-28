# sap-timesheet Specification

## Purpose

Create the monthly import's daily SAP CATS time entries for a single employee through the tenant's OData service, authenticating interactively through a browser.

## Requirements

### Requirement: Interactive authentication

The tool SHALL open a real browser for the user to complete the tenant's SSO/MFA login, verify the resulting session against the service, and reuse it for the requested SAP work in the monthly import. It SHALL NOT require a manually copied cookie.

#### Scenario: First login succeeds

- **WHEN** the import reads or writes SAP and the user completes the SSO/MFA login
- **THEN** the tool verifies the session against the service metadata and continues with the requested SAP work

#### Scenario: Existing session is reused

- **WHEN** the persistent browser profile still holds a valid session
- **THEN** the tool proceeds without prompting for credentials

#### Scenario: Login is not completed

- **WHEN** the login is not completed within `SAP_BROWSER_LOGIN_TIMEOUT_MS` (default five minutes)
- **THEN** the tool reports the timeout, exits non-zero, and performs no SAP read or write

#### Scenario: Browser is unavailable

- **WHEN** Chromium cannot be launched
- **THEN** the tool reports that Chromium must be installed with `npx playwright install chromium` and performs no SAP read or write

### Requirement: Browser session handling

The tool SHALL use the authenticated session only in memory for the run and SHALL NOT write the session cookie to `.env` or any other project file. The only persisted login state SHALL be the browser profile, stored in `.sap-browser-profile` by default and overridable with `SAP_BROWSER_PROFILE`.

#### Scenario: No cookie is written to the project

- **WHEN** browser login completes
- **THEN** no session cookie is written to a project file and the browser profile directory is gitignored

#### Scenario: Custom profile location

- **WHEN** `SAP_BROWSER_PROFILE` is set
- **THEN** the tool stores and reuses the login state in that directory

### Requirement: Create imported daily entries

The monthly import SHALL create at most one SAP time entry per preview day through the same entry data model, using the authenticated employee, the configured data entry profile, and the resolved task assignment. It SHALL create entries only after the user confirms the apply step or chooses the semi-dry run, which allows at most one entry, and SHALL NOT update or delete an existing entry.

#### Scenario: Import creates a daily entry

- **WHEN** the import applies a preview day with 7.5 h and an aggregated note
- **THEN** one SAP entry is created for that day with the day's hours and note

#### Scenario: Import uses the configured entry settings

- **WHEN** the import applies a day and `ENTRY_PROFILE` is set
- **THEN** the created entry uses that profile

#### Scenario: Import uses the resolved task assignment

- **WHEN** the import applies a day and the resolved task carries accounting fields
- **THEN** the created entry uses that task's purchase order, purchase order item, work package, and WBS element

#### Scenario: No import write without confirmation

- **WHEN** the user has not confirmed the apply step, chosen the semi-dry run, or chose a dry run
- **THEN** no create request is sent and no entry is created

#### Scenario: Semi-dry run creates one entry

- **WHEN** the user chooses the semi-dry run
- **THEN** only the earliest eligible preview day produces a create request

### Requirement: Discover the authenticated employee

The tool SHALL read the selected month without a `Pernr` filter because the service scopes reads to the signed-in employee, and SHALL take the personnel number from a returned entry. When the month has no entries, it SHALL probe earlier days for any entry. When SAP holds no entry at all, it SHALL fail before any write and SHALL NOT fall back to configuration.

#### Scenario: Personnel number comes from the month

- **WHEN** the selected month holds at least one SAP entry
- **THEN** the tool uses that entry's personnel number for the write requests

#### Scenario: Empty month uses earlier history

- **WHEN** the selected month holds no SAP entries but an earlier day does
- **THEN** the tool uses that earlier entry's personnel number and still reports 0 h recorded for the month

#### Scenario: No history exists

- **WHEN** SAP holds no entry the tool can read
- **THEN** the tool reports that the personnel number cannot be determined, exits non-zero, and writes nothing

#### Scenario: No employee setting is required

- **WHEN** `EMPLOYEE_ID` is absent from the environment
- **THEN** the read and the write proceed from the authenticated session and the discovered personnel number

### Requirement: Resolve the accounting assignment

The tool SHALL read the authenticated employee's work list and use the returned task's accounting assignment for the created entries. A single task SHALL be used without asking and shown before writing. With no task the tool SHALL fail before writing. With several tasks it SHALL ask after the apply choice and never for a dry run.

#### Scenario: Single task is used silently

- **WHEN** the work list holds one task and the user chooses Apply or Semi-dry run
- **THEN** the created entries use that task's `SEBELP`, `SEBELN`, `RPROJ`, and `POSID`, and the tool shows the task before writing

#### Scenario: Several tasks ask for a choice

- **WHEN** the work list holds several tasks and the user chooses Apply or Semi-dry run
- **THEN** the tool asks which task to use and the created entries use the chosen task's accounting fields

#### Scenario: Several tasks do not interrupt a dry run

- **WHEN** the work list holds several tasks and the user chooses Dry run
- **THEN** the tool asks nothing and sends no create request

#### Scenario: No task blocks the write

- **WHEN** the work list holds no task and the user chooses Apply or Semi-dry run
- **THEN** the tool reports that no assignment was found, exits non-zero, and sends no create request
