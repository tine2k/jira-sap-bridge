# Design

## Context

See `proposal.md` for the motivation. The current flow is: `openMonthSession` loads the connection and entry configuration (employee, profile, extra fields), logs in, and creates `SapClient`; `readMonthEntries` loops the month's days with a `Pernr` filter; `applyPlan` builds the payload from the session's configured values.

A read-only probe of the tenant established the service behavior this design relies on:

- `TimeEntryCollection` is scoped to the signed-in employee. A `WorkDate` filter alone returns that employee's entries, and every row carries the real `Pernr`; the `Pernr` condition does not restrict the result.
- `InitialInfoSet` returns a session row with `Pernr` `00000000`; it is a placeholder (a follow-up read with `00000000` is rejected or empty), so it cannot supply the employee.
- `WorkListCollection?$filter=Pernr eq '<pernr>'` returns the employee's tasks. Each task's `TimeEntryDataFields` carries a complete accounting assignment (`SEBELP`, `SEBELN`, `RPROJ`, `POSID`).
- `ValueHelpList` has values and texts per field but no complete assignment; the `RPROJ` value help lists work packages rather than the payload's `RPROJ` value. It is not a usable default source.
- `ENTRY_PROFILE` stays a setting; `InitialInfo` also exposes it, but removing it is out of scope.

## Goals / Non-Goals

**Goals:**

- Remove `EMPLOYEE_ID` and `ENTRY_EXTRA_DATA_FIELDS` from configuration.
- Resolve the employee and the accounting assignment from the authenticated session.
- Keep the run read-only until the user chooses Apply or Semi-dry run.
- Keep behavior identical when SAP returns a single task.

**Non-Goals:**

- Removing `ENTRY_PROFILE`.
- Choosing an assignment per day or per Jira issue; one task applies to the whole run.
- Using `ValueHelpList` as the selection source.
- Changing authentication or the browser profile handling.

## Decisions

### 1. Read without a `Pernr` filter

Change `SapClient.readEntries(date)` to drop the `Pernr` condition and keep only the `WorkDate` filter. The probe showed the service already scopes the result to the session employee, so the filter is redundant and blocks removal of the setting.

Alternative: keep the filter and pass a discovered employee. Rejected because the employee is only known after the first read.

### 2. Discover the employee from the month read, with one history lookup

`readMonthEntries` returns the per-day map plus the employee number found in the first non-empty day. This is free: the comparison already reads the month.

When the month is empty, `discoverEmployee` sends one request with a bounded `WorkDate ge` range and takes the `Pernr` from the first row. If SAP returns no row, fail with a message that names the reason; there is no environment fallback.

The range form was verified against the tenant: `WorkDate ge` returns 200. The service ignores `$top`, so the response can hold every entry in the window; discovery takes the first `Pernr` and does not assume a single row. The bounded month scan remains as a fallback for a tenant that rejects `ge`.

Alternative: a raw number from `InitialInfo`. Rejected: `00000000` is a placeholder, not the employee.

### 3. Resolve the assignment from the work list

Add `SapClient.readWorkList(employeeId)`. Treat each row as a candidate and carry a normalized assignment of the four accounting fields found in `TimeEntryDataFields`.

Selection lives in `runImport` after the apply choice, because a dry run never writes:

- `0` candidates: report "no assignment", exit non-zero, no create request.
- `1` candidate: use it without asking and print the task before the write.
- `>1`: ask with `@clack/prompts` `select`, labelled by `TaskGroupTitle`, `Attribute1`, and `Attribute2`; cancel exits without writing.

Alternative: use the `RPROJ` value help. Rejected: its values do not map onto the payload's `RPROJ` and it lacks the other three fields.

### 4. Session carries candidates, apply takes the chosen assignment

`MonthSap` gains `assignments: AssignmentCandidate[]` and `apply(plan, assignment)`. The work-list read happens in `openMonthSap` after the month read, so the comparison and dry run work even when no task exists. `SapMonthSession` no longer holds an employee or extra fields from configuration; the payload builder takes the chosen assignment instead.

### 5. Configuration shrinks

`loadImportEntryConfig` keeps only `profile`. `loadEmployeeConfig`, `ImportEntryConfig.employeeId`, `ImportEntryConfig.extraDataFields`, and the `EMPLOYEE_ID` and `ENTRY_EXTRA_DATA_FIELDS` entries in `.env.example` and the README disappear. Existing values in a user's `.env` are simply unread.

## Risks / Trade-offs

- **Range responses can be large** because the service ignores `$top` → discovery takes the first `Pernr`, the window is bounded to 60 months, and the request runs only when the selected month is empty.
- **A user with no SAP history cannot import** → deliberate: the employee cannot be determined, and the error says so. A one-time entry in SAP resolves it.
- **The work list can change between tenants or profiles** → the assignment is data, so no code change is needed; an empty result fails before writing rather than guessing.
- **The `00000000` behavior suggests masking for external workers** → the design never uses `InitialInfo` for identity, so masking does not matter.
- **Losing the `Pernr` filter could widen a read if SAP ever stops scoping by session** → the tool has no employee to filter by; the session scope is the service contract the tenant demonstrates.

## Migration Plan

1. Deploy the code change.
2. Remove `EMPLOYEE_ID` and `ENTRY_EXTRA_DATA_FIELDS` from local `.env` files; leaving them is harmless.
3. Roll back by restoring the previous code and the two values.

## Open Questions

_None. `ENTRY_PROFILE` removal is a separate change._
