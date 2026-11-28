# Spec Delta

## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: Add a time entry

**Reason**: The standalone `add` command is being removed; the only supported workflow is the monthly import, which creates daily entries from previewed worklogs.

**Migration**: Use `npm run import` and choose Apply after reviewing the preview and SAP comparison. There is no replacement for creating an arbitrary single entry from `ENTRY_*` settings.

### Requirement: Read existing entries

**Reason**: The standalone `read` command is being removed; the import reads SAP only to compare and reconcile its own month.

**Migration**: Use `npm run import`; it reads the selected month from SAP and reports recorded hours as part of the comparison and reconciliation.
