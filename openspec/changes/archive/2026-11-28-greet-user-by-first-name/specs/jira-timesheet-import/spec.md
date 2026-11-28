# Spec Delta

## ADDED Requirements

### Requirement: Greeting name from the Jira display name

The tool SHALL derive the greeting name from the `displayName` Jira returns for the owner of `JIRA_PAT`. It SHALL trim `displayName` and split it on whitespace; with two or more parts it SHALL use the second part, with exactly one part it SHALL use that part, and when `displayName` is absent or blank it SHALL produce no greeting.

#### Scenario: Display name in last-name-first order

- **WHEN** `displayName` is `Maier-Moessner Martin`
- **THEN** the greeting name is `Martin`

#### Scenario: Display name with more than two parts

- **WHEN** `displayName` is `Jan van der Berg`
- **THEN** the greeting name is `van`, because the rule takes the second whitespace-separated part

#### Scenario: Display name with a single part

- **WHEN** `displayName` is `Martin`
- **THEN** the greeting name is `Martin`

#### Scenario: Surrounding whitespace is ignored

- **WHEN** `displayName` is `  Martin  `
- **THEN** the greeting name is `Martin` and no empty second part is produced

#### Scenario: Display name is missing

- **WHEN** the identity response has no `displayName` or an empty one
- **THEN** no greeting name is produced

### Requirement: Greeting before the month confirmation

The tool SHALL show the greeting after the intro and before the month confirmation, so the token owner's name is visible before the first question. When no greeting name is available the intro SHALL remain the only header shown.

#### Scenario: Greeting precedes the first question

- **WHEN** the identity lookup returns a greeting name
- **THEN** the greeting is shown before the month confirmation and the confirmation is unchanged

#### Scenario: No greeting name

- **WHEN** the identity lookup yields no greeting name
- **THEN** the tool shows the intro without a name and continues to the month confirmation

## MODIFIED Requirements

### Requirement: Confirmation before Jira access

The tool SHALL ask the user to confirm the selected month, showing the month name and the first and last calendar day of its range, before sending the month's worklog search to Jira. A read-only identity lookup MAY precede the confirmation so the tool can greet the token owner. The confirmation SHALL default to proceeding. Declining or cancelling SHALL end the run without a worklog search.

#### Scenario: Month confirmed

- **WHEN** the tool shows the selected month and the user confirms
- **THEN** the tool reads that month from Jira

#### Scenario: Month declined

- **WHEN** the tool shows the selected month and the user declines
- **THEN** the tool exits without sending a worklog search to Jira

#### Scenario: Confirmation cancelled

- **WHEN** the user cancels the confirmation
- **THEN** the tool exits with the cancel status and sends no worklog search

#### Scenario: No request before confirmation

- **WHEN** the tool is waiting for the month confirmation
- **THEN** it has sent no worklog search to Jira and the identity lookup is the only request that preceded the confirmation

#### Scenario: Only the identity lookup precedes the confirmation

- **WHEN** the confirmation is displayed
- **THEN** the only Jira request already sent was the read-only identity lookup

### Requirement: Worklog read failure

The tool SHALL report a rejected token as an authentication failure naming `JIRA_PAT` and Tempo access, report any other non-2xx response with its status and response body, and report a transport failure with its message. This SHALL apply to every Jira request the run sends, including the identity lookup made before the month confirmation. In every case it SHALL exit non-zero, show no preview, and send no write request.

#### Scenario: Token rejected

- **WHEN** Jira answers 401 for a request
- **THEN** the tool reports that the personal access token was rejected and exits non-zero

#### Scenario: Permission missing

- **WHEN** Jira answers 403 for a request
- **THEN** the tool reports that the token lacks access to the worklogs and exits non-zero

#### Scenario: Server error

- **WHEN** Jira answers a non-2xx status other than 401 or 403
- **THEN** the tool reports the status and response body and exits non-zero

#### Scenario: Network failure

- **WHEN** the request fails before a response arrives
- **THEN** the tool reports the failure message and exits non-zero

#### Scenario: No preview after a failed read

- **WHEN** the worklog read fails
- **THEN** the tool shows no preview and sends no request to SAP

#### Scenario: Identity lookup rejected

- **WHEN** the identity lookup fails before the month confirmation
- **THEN** the tool reports the failure, exits non-zero, and never asks for the month confirmation
