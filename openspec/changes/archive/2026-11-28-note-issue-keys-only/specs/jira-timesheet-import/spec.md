# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
