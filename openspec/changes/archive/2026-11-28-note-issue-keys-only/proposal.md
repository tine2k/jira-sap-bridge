# Proposal

## Why

SAP's note field (`LTXA1`) is limited to 40 characters, so the note built from issue keys plus descriptions is often cut and the descriptions of almost every day are lost. Issue keys alone identify the day's work and fit the limit far more often.

## What Changes

- Build the day note from the day's issue keys only, joined with `, `, instead of `KEY: description; KEY2: description`.
- Show the full note in the preview table, so every issue key stays visible during review.
- Send SAP a capped copy of the note: when the joined keys exceed 40 characters, cut it at the limit and mark the cut with `...`, keeping the total at 40 characters or fewer.
- Stop reporting truncated-note warnings in the preview, since the note now shows the keys and the cut is visible in the text.
- Keep the other preview warnings (weekend, long day, over-24 h day, unreadable row) unchanged.

## Capabilities

### New Capabilities

<!-- None. -->

### Modified Capabilities

- `jira-timesheet-import`: the daily note is built from issue keys only and joined with commas; the preview summary shows the full note; the note sent to SAP is the same list cut to the 40-character limit.

## Impact

- `src/jira/aggregate.ts`: note building uses issue keys only and cuts with `...`.
- `src/jira/preview.ts`: removes the `truncated-note` warning kind and its emission.
- `tests/aggregate.test.ts`, `tests/preview.test.ts`: update note and warning expectations.
- No API, dependency, or configuration changes.
