# Tasks

## 1. Plan and report primitives

- [x] 1.1 Add `semiDryPlan` to `src/import/apply.ts` so it returns a plan whose `writes` holds only the first eligible day plus the remaining eligible days as `remaining`, preserving `skipped` and `invalid`. Verify with unit tests in `tests/apply.test.ts`: one write is kept, later days appear in `remaining` in date order, skipped days stay skipped, and invalid days stay invalid.
- [x] 1.2 Extend `ApplyDisplay` with the `semi-dry-run` action and an optional `remaining` day list, and render the semi-dry heading plus a `Not written` block in `renderApply`. Verify with new `renderApply` tests in `tests/apply.test.ts` covering the created day, the not-written days, and an all-skipped semi-dry run.

## 2. CLI and run flow

- [x] 2.1 Extend `parseImportArgs` in `src/import/main.ts` to accept `--semi-dry-run` and to reject combining it with `--dry-run`. Verify with `parseImportArgs` tests in `tests/import-main.test.ts` for the default, each flag alone, and the combined-flag usage error.
- [x] 2.2 Offer the semi-dry choice in the apply select, map it to a `semi-dry-run` action, limit the plan with `semiDryPlan`, call `sap.apply` with that limited plan, and build the display with the created day and the remaining days. Verify with `tests/import-main.test.ts` covering the prompt choice (one create request for the earliest eligible day), a recorded first day, no writable day, an over-24 h day aborting before any write, a rejected write, `--semi-dry-run` bypassing the prompt, and the reconciliation running with the full preview total.
- [x] 2.3 Update `README.md` for the new select choice, the `--semi-dry-run` command, and the partial-month report and reconciliation. Verify the documented commands and option names match the implemented CLI.

## 3. Integration verification

- [x] 3.1 Run `npm test` and `npx tsc --noEmit`, and verify both pass with the new tests included.
- [x] 3.2 Run `openspec validate add-semi-dry-run --strict` and verify the change reports no errors.

## Workflow follow-up

- Archive the change after review, then commit the implementation and the archived change directory.
