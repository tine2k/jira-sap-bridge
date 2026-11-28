# Spec Delta

## MODIFIED Requirements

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

- **WHEN** the comparison completes and the user has not confirmed the apply step
- **THEN** no time entry has been created, updated, or deleted
