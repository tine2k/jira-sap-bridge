# Tasks

## 1. Default the comparison prompt to Yes

- [x] 1.1 Change the "Compare with SAP?" confirmation in `src/import/main.ts` to start with Yes selected; verify by reading the call and checking that an accepted default continues to the SAP comparison.
- [x] 1.2 Add a test in `tests/import-main.test.ts` asserting the comparison confirmation receives `initialValue: true`, while the existing decline and cancel cases still exit preview-only; verify with `npm test`.
- [x] 1.3 Update the comparison bullet in `README.md` to say the prompt defaults to Yes; verify the documented behaviour matches the code.

## 2. Verification

- [x] 2.1 Run `npm test`, `npm run typecheck`, and `openspec validate default-compare-with-sap-yes --type change --strict`; verify all pass.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
