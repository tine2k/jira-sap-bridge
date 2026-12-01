# jira-timesheet-import Specification

## Purpose

Reads a month of Tempo worklogs from Jira and turns them into a reviewed, per-day picture of worked hours so the user can confirm what will be recorded before anything is sent to SAP.

## Requirements

### Requirement: Reporting month determination

The tool SHALL determine the month to process from the current calendar day and SHALL NOT offer a list of months or files to choose from. Calendar days 1–10 SHALL select the previous calendar month; days 11–31 SHALL select the current calendar month. When the previous month crosses a year boundary, the tool SHALL select December of the preceding year.

#### Scenario: Default at the start of a month

- **WHEN** the tool starts on a calendar day between 1 and 10
- **THEN** the previous calendar month is selected for processing

#### Scenario: Default later in a month

- **WHEN** the tool starts on a calendar day between 11 and 31
- **THEN** the current calendar month is selected for processing

#### Scenario: Selecting across a year boundary

- **WHEN** the tool starts on 2027-01-05
- **THEN** December 2026 is selected for processing

#### Scenario: No month list is offered

- **WHEN** the tool starts
- **THEN** no list of months or files is shown and the month follows only from the calendar day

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

### Requirement: Jira connection and authentication

The tool SHALL read the Jira base URL from `JIRA_HOST` and a personal access token from `JIRA_PAT`, and SHALL send the token as `Authorization: Bearer` on every Jira request. When either value is missing, the tool SHALL fail before any request, name the missing setting, and exit non-zero.

#### Scenario: Token is sent as a bearer token

- **WHEN** the tool sends a Jira request
- **THEN** the request carries the token from `JIRA_PAT` in the `Authorization: Bearer` header

#### Scenario: Token is missing

- **WHEN** `JIRA_PAT` is absent or blank
- **THEN** the tool names `JIRA_PAT`, exits non-zero, and sends no request

#### Scenario: Host is missing

- **WHEN** `JIRA_HOST` is absent or blank
- **THEN** the tool names `JIRA_HOST`, exits non-zero, and sends no request

#### Scenario: No interactive login

- **WHEN** the tool reads Jira
- **THEN** it never opens a browser or prompts for credentials and relies only on `JIRA_PAT`

### Requirement: Tempo worklog read

The tool SHALL read the confirmed month's worklogs from the Tempo timesheets endpoint for the owner of `JIRA_PAT`, restricted to the first through last day of the month. It SHALL map each worklog to one entry carrying its issue key, description, calendar work date, and duration in minutes, and SHALL derive the authenticated user's identity from Jira.

#### Scenario: Worklogs are returned

- **WHEN** the month holds three worklogs
- **THEN** the preview receives three entries with issue key, description, work date, and minutes

#### Scenario: Empty month

- **WHEN** the month holds no worklogs
- **THEN** the preview receives no entries

#### Scenario: Work date comes from the worklog

- **WHEN** a worklog was entered on one day for work on another day
- **THEN** the entry uses the worklog's own work date

#### Scenario: Duration is converted to minutes

- **WHEN** a worklog records 5400 seconds
- **THEN** the entry carries 90 minutes

#### Scenario: Empty comment

- **WHEN** a worklog has an empty comment
- **THEN** its entry has an empty description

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

### Requirement: Daily aggregation by work date

The tool SHALL group entries by calendar work date, SHALL sum their durations, SHALL group the day's entries by issue key, and SHALL build the note by joining the day's distinct issue keys with `, ` in first-seen order. Descriptions SHALL NOT be part of the note.

#### Scenario: Several entries on one day are summed

- **WHEN** a day has four entries totalling seven hours
- **THEN** the day appears once with seven hours and four entries

#### Scenario: Repeated issue key is merged

- **WHEN** the same issue key appears twice on one day
- **THEN** the key appears once in the note

#### Scenario: Keys are joined with a comma

- **WHEN** a day holds worklogs for `DEMO-9`, `DEMO-2`, and `DEMO-9`
- **THEN** the note is `DEMO-9, DEMO-2`

#### Scenario: Descriptions are left out of the note

- **WHEN** a day's worklogs carry descriptions
- **THEN** the note contains only the issue keys and no description text

#### Scenario: Empty description contributes only the key

- **WHEN** an entry has an empty description
- **THEN** its note segment contains the issue key without a description

### Requirement: Note length limit

The tool SHALL send SAP a day note of 40 characters or fewer, matching the `LTXA1` field. When the joined issue keys exceed the limit, the note sent to SAP SHALL be cut so that it ends with `...` and still fits within 40 characters. The preview table SHALL keep showing the full, uncut note.

#### Scenario: Keys fit the limit

- **WHEN** a day's joined issue keys are at most 40 characters
- **THEN** the note sent to SAP contains every key, separated by `, `

#### Scenario: Keys exceed the limit

- **WHEN** a day's joined issue keys exceed 40 characters
- **THEN** the note sent to SAP is cut and ends with `...`, and its length is at most 40 characters
- **THEN** the preview shows the full note with every issue key

#### Scenario: Cut does not end with a separator

- **WHEN** the cut falls on the `, ` between two keys
- **THEN** the note sent to SAP does not end with a dangling comma before the `...`

### Requirement: Monthly preview summary

Before any SAP interaction, the tool SHALL display a per-day table containing the date and weekday, summed hours, entry count, and day note, together with the selected month, total hours, and the number of days with entries. The table SHALL start with a blank spanning row containing a left-aligned, colored `Week <ISO week number>` title for the first day and repeat it at each week change. Week titles SHALL draw no horizontal rule and never appear after the last day.

#### Scenario: Summary reflects the worklogs

- **WHEN** November 2026 holds eight worklogs over two days totalling sixteen hours
- **THEN** the preview shows two day rows, sixteen total hours, and eight total entries

#### Scenario: The month has no worklogs

- **WHEN** the month read returns zero worklogs
- **THEN** the tool reports that no hours were found and shows no day table

#### Scenario: Note column shows the day's issue keys

- **WHEN** a day holds worklogs for `DEMO-9` and `DEMO-2`
- **THEN** that day's table row shows the note `DEMO-9, DEMO-2`

#### Scenario: Note column shows every key when the SAP note is capped

- **WHEN** a day's joined issue keys exceed the 40-character SAP note limit
- **THEN** that day's table row shows the full note with every issue key

#### Scenario: A new calendar week starts

- **WHEN** consecutive displayed day rows are Friday 2026-11-06 and Monday 2026-11-09
- **THEN** `Week 45` appears before the Friday row and `Week 46` appears immediately before the Monday row, each as a left-aligned title in a blank separator row without a horizontal rule

#### Scenario: The first displayed day of a week is not Monday

- **WHEN** consecutive displayed day rows are Friday 2026-11-06 and Tuesday 2026-11-10
- **THEN** `Week 45` appears before the Friday row and `Week 46` appears immediately before the Tuesday row without adding rows for missing dates

#### Scenario: Days belong to the same calendar week

- **WHEN** the preview contains only day rows within one Monday-based ISO week
- **THEN** one week title appears before the first day and no other week title appears between those days or between the final day and the total row

#### Scenario: Marker color follows output color settings

- **WHEN** color output is enabled and a week separator is rendered
- **THEN** its left-aligned `Week <number>` title is colored independently of the day-row status colors and no horizontal rule is drawn

#### Scenario: ISO week numbering crosses a year boundary

- **WHEN** consecutive displayed day rows are Friday 2027-01-01 and Monday 2027-01-04
- **THEN** the title before the Friday row is `Week 53` and the title before the Monday row is `Week 1`

### Requirement: Monthly preview warnings

The preview SHALL warn about weekend entries, days above twelve hours, and days above twenty-four hours. It SHALL NOT warn about note truncation.

#### Scenario: Weekend entry

- **WHEN** an entry falls on a Saturday or Sunday
- **THEN** the preview flags that day as a weekend entry

#### Scenario: Long day

- **WHEN** a day totals more than twelve hours
- **THEN** the preview flags that day as longer than a normal working day

#### Scenario: Day above twenty-four hours

- **WHEN** a day totals more than twenty-four hours
- **THEN** the preview flags the day as invalid for a single SAP entry

#### Scenario: Description is truncated

- **WHEN** an aggregated note exceeds the SAP note length limit
- **THEN** the preview shows the full note, marks the SAP note with `...`, and adds no truncation warning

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

### Requirement: Skip days already recorded in SAP

The tool SHALL NOT create an entry for a preview day that already has at least one SAP entry in the selected month. It SHALL report each skipped day with its hours.

#### Scenario: A recorded day is skipped

- **WHEN** 2026-11-03 already has a SAP entry and the preview has hours for that day
- **THEN** no entry is created for 2026-11-03 and the day is reported as skipped

#### Scenario: Every day is already recorded

- **WHEN** every preview day has an existing SAP entry
- **THEN** no create request is sent and the tool reports all days as skipped

#### Scenario: Only missing days are written

- **WHEN** the preview has five days and two already have SAP entries
- **THEN** entries are created for the three remaining days and the two existing days are reported as skipped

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

### Requirement: Report saved days without a submit counter

When a saved day cannot be linked to an SAP entry counter, the tool SHALL keep reporting that day as saved and SHALL report that it cannot be submitted, with its hours. It SHALL NOT silently omit the day from the reported save or submit totals.

#### Scenario: A saved day has no counter

- **WHEN** SAP saves a day but neither the save response nor a follow-up read supplies its counter
- **THEN** the save report still counts that day and its hours, and a separate line states that the day cannot be submitted

#### Scenario: Missing counter does not shrink the submit totals

- **WHEN** 19 days totalling 152 h were saved and one of them has no counter
- **THEN** the submit options report the 18 submittable days and 143 h together with the 1 day and 9 h that cannot be submitted, not a silent 18-day total
