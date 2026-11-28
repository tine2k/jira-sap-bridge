# Tasks

## 1. Note-length fix

- [x] 1.1 Change `NOTE_MAX_LENGTH` in `src/jira/aggregate.ts` from 255 to 40 so notes match the SAP `LTXA1` limit. Verify with `tests/aggregate.test.ts`: the existing truncation tests pass and a new regression test asserting the reported multi-key note is capped at 40 characters with the omitted keys reported. Also adjust the summary terminal-width test, which used a long note to widen the table, to a 70-column terminal so it still proves the width is read from `stdout.columns`.
- [x] 1.2 Run `npm test` and `npx tsc --noEmit`, and verify both pass.

## Workflow follow-up

- Archive the change after review, then commit the implementation and the archived change directory.
