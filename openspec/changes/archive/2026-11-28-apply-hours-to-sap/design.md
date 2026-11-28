# Design

## Context

`runImport` (`src/import/main.ts`) renders the preview, optionally reads the month through `compareMonth` (`src/import/sap-compare.ts`), and exits. That module already loads the connection and employee configuration, obtains one browser session, and reads each day from `SapClient.readEntries`. For this change it must also retain which days already have entries, let the same session create entries, and re-read the month afterwards. See `proposal.md` for motivation and the spec deltas for required behavior.

## Goals / Non-Goals

**Goals:**

- Apply one SAP entry per eligible preview day through the existing client and payload shape.
- Use one authenticated SAP session for comparison, apply, and reconciliation.
- Keep the write decision in a pure, testable plan.
- Make dry run and the final reconciliation first-class outputs.

**Non-Goals:**

- Updating, deleting, or correcting existing SAP entries.
- Splitting a day into multiple entries.
- Parallel writes or partial rollback.
- Handling multiple employees or exports in one run.

## Decisions

### 1. One session for compare, apply, and reconcile

Introduce a small month-session object that loads the connection and employee configuration, obtains the browser session once, and owns a `SapClient`. `runImport` creates it after the user confirms the comparison and passes it to the month read, the apply step, and the reconciliation.

Alternative: call `obtainSessionCookie` separately in each step. Rejected because it would open the login browser up to three times per run and could pick up a different session between steps.

### 2. Return per-day recorded data from the month read

Extend the comparison result with a sorted `recordedDates` list derived while reading each day, in addition to the existing recorded and planned totals. `compareTotals` keeps its current pure signature; the orchestration adds the dates.

Alternative: re-read every day inside the apply step. Rejected for extra SAP traffic and the chance that the two reads disagree.

### 3. Plan writes with a pure function

`planApply(days, recordedDates)` returns three lists: `writes` (preview days without any SAP entry), `skipped` (days that already have an entry), and `invalid` (days above 24 h). If `invalid` is non-empty the flow reports the offending days and exits before any POST. Otherwise eligible days are written in date order.

Alternative: decide while iterating and posting. Rejected because the over-24 h abort must be provable before the first request, and a pure plan is easy to test.

### 4. Ask Apply / Dry run / Cancel after the comparison

Reuse `ui.select` with three choices and default to **Dry run**, the safe option. `--dry-run` on `npm run import` bypasses the prompt and selects dry run. Cancelling prints a no-write outro and exits successfully. The existing `Ui` type already exposes `select` and `isCancel`.

Alternative: a yes/no confirm. Rejected because the request needs three outcomes and a safe default.

### 5. Reuse the entry payload and entry configuration

Split the configuration needed for a batch entry from the `add` configuration: employee ID plus optional `ENTRY_PROFILE` and `ENTRY_EXTRA_DATA_FIELDS`, without requiring `ENTRY_DATE` or `ENTRY_HOURS`. Refactor `buildEntryPayload` so it accepts the fields shared by `add` and the import, then call it per day with the day's date, aggregated hours, and aggregated note. The `add` command keeps its current behavior.

Alternative: build a separate payload in the import. Rejected because two payload builders would drift.

### 6. Sequential writes, stop on first failure

POST one entry at a time and stop at the first rejection, reporting the entries already created. The client's existing CSRF retry stays the only retry. Because the next run skips days that now have SAP entries, a retry is safe even after a partial write.

Alternative: continue past failures. Rejected because later entries are likely to fail for the same session or configuration reason and the report would be harder to reconcile.

### 7. Reconcile by reading the month again

After a completed apply or dry run, read the month through the same session, sum `CATSHOURS`, and compare with `preview.totalHours`. Report the SAP total, the CSV total, the rounded difference, and whether they match. A dry run reports the current SAP total unchanged. A failed write stops before reconciliation and exits non-zero.

Alternative: trust the created-entry sum. Rejected because the request asks for what SAP actually saved, including any skipped days.

### 8. Render apply and reconciliation as plain blocks

Keep the summary and comparison rendering, and add compact lines for planned/created entries, skipped days, and the final totals using the existing TTY color switch. No second table is needed.

## Risks / Trade-offs

- [A write fails after some entries were created] → Report the created entries and exit non-zero; the next run skips those days, so re-running does not duplicate them.
- [SAP already holds partial-day entries, so skipping undercounts] → The reconciliation shows the difference; the user resolves it manually because the tool never updates or deletes.
- [Session expires between compare and apply] → The first rejected POST surfaces the status and body, later writes stop, and nothing is retried automatically.
- [Two imports run at the same time] → No locking exists; the skip check is read-then-write, so concurrent runs can race. Accept for a single-user CLI.
- [Reconciliation doubles the month read] → Bounded to 31 GETs and only runs after an explicit apply or dry run.
- [Day above 24 h blocks the whole apply] → Intended: the preview already flags the day, and splitting is out of scope.

## Migration Plan

No data or configuration migration. The apply step is opt-in per run and `--dry-run` keeps the current no-write behavior. Rolling back removes the prompt and apply module; any entries already created remain in SAP and must be removed there, since the tool does not delete.
