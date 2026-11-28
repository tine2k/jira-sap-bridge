# Design

## Context

See `proposal.md` for motivation and the delta specs for observable behavior. The import already has a single `action` value (`apply` or `dry-run`) that drives both the write and the report. `planApply` splits preview days into `writes`, `skipped`, and `invalid`, and `renderApply` prints one `ApplyDisplay` built either from the plan (dry run) or from the create result (apply). See `src/import/main.ts`, `src/import/apply.ts`, and `src/import/sap-month.ts`.

## Goals / Non-Goals

**Goals:**

- Add a third action without duplicating the apply path or changing the SAP client.
- Keep the semi-dry run a strict subset of Apply: same eligibility rules, same payload, same reconciliation.
- Make the partial write obvious in the report so a semi-dry month is not mistaken for a fully applied one.

**Non-Goals:**

- Choosing a different day than the earliest eligible one.
- A configurable write limit other than one entry.
- Any update, delete, or rollback of entries created by an earlier run.

## Decisions

### Action is a third union member

`ImportOptions` gains `semiDryRun` and `ImportAction` becomes `"apply" | "semi-dry-run" | "dry-run"`. The select prompt returns that value; `--semi-dry-run` sets it directly. Parsing both flags together throws a usage error rather than letting one win, because the two outcomes differ in whether SAP is written.

Alternative: a single `--mode` flag. Rejected because `--dry-run` already exists and a second boolean keeps the current parse shape and tests.

### Limit the plan, do not fork the write path

Add `semiDryPlan(plan: ApplyPlan): { plan: ApplyPlan; remaining: DayEntry[] }` in `apply.ts`. It keeps `skipped` and `invalid`, slices `writes` to its first element, and returns the rest as `remaining`. `applyPlan` stays untouched, so the semi-dry write uses exactly the apply logic for one day.

The "first eligible day" is therefore the first element of `plan.writes`, which `aggregateDays` already sorts by date and `planApply` filters against recorded dates and the 24-hour limit. This also means an invalid day anywhere in the month still aborts before the write, consistent with Apply.

Alternative: limit inside `applyPlan`. Rejected because `applyPlan` should keep its signature and because the report needs `remaining` regardless of whether the write ran.

### Report distinguishes the limited write

`ApplyDisplay.action` gains `"semi-dry-run"` and an optional `remaining: DayEntry[]`. `renderApply` prints a `Semi-dry run: only the first day was written.` line, then the created day under `Created`, the recorded days under `Skipped`, and the other eligible days under `Not written`. The dry-run path passes no `remaining`, so its output is unchanged.

For the dry-run action the display is still built from the plan; for semi-dry it is built from `applyResult`, with `remaining` taken from `semiDryPlan` and adjusted when the write fails, so the report always matches what SAP actually received.

### Reconciliation keeps comparing against the full preview

`openMonthSap` already captures the preview totals; the semi-dry run reuses `reconcile()` unchanged. A semi-dry month is expected to leave a difference, and the existing shortfall output already reports it.

## Risks / Trade-offs

- **A semi-dry run leaves the month partly applied** → The report names the created day and lists the remaining days as not written; the reconciliation shows the shortfall. Running Apply afterwards completes the month.
- **The first eligible day may not be the day the user wants to test** → Accepted for simplicity; the report names the written day so a wrong choice is visible.
- **A failed semi-dry write creates no entry and exits non-zero** → Same error report as Apply; `applyPlan` stops at the first rejection and nothing later is attempted.

## Migration Plan

No data or configuration migration. Existing `--dry-run` runs and the default Apply/Dry run/Cancel selections keep their current behavior; only the new choice and flag are added.
