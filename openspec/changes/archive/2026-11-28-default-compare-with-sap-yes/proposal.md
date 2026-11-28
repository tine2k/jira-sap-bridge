# Proposal

## Why

The "Compare with SAP?" question defaults to No, so pressing Enter ends the run with only a preview. Comparing with SAP is the expected next step for the monthly import, and most users have to flip the answer every time.

## What Changes

- Change the "Compare with SAP?" confirmation so that `Yes` is the default and pressing Enter continues to the SAP comparison.
- Keep the existing behaviour for an explicit No or a cancelled prompt: report that nothing was sent to SAP and exit successfully without a SAP request.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `jira-timesheet-import`: The SAP hours comparison requirement states that the comparison confirmation defaults to Yes.

## Impact

- `src/import/main.ts`: the comparison confirmation's `initialValue`.
- `tests/import-main.test.ts`: coverage for the default answer.
- `README.md`: mention that the comparison prompt defaults to Yes.
