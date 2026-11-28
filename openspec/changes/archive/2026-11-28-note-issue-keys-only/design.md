# Design

## Context

See proposal.md - Why. The day note is produced by `buildNote` in `src/jira/aggregate.ts`, stored on `DayEntry.note`, and shown in the preview table's Description column; the apply step builds the SAP `LTXA1` payload from it. `DayEntry.truncatedKeys` existed only so `buildPreview` could emit the `truncated-note` warning.

## Goals / Non-Goals

**Goals:**

- Put only issue keys in the note, comma-separated, so SAP receives a compact note.
- Guarantee the note stays within 40 characters and makes a cut visible with `...`.
- Remove the truncation warning while keeping the other preview warnings.

**Non-Goals:**

- Changing the SAP entry payload shape, dates, hours, or the create flow.
- Changing how preview days are aggregated, planned, skipped, or reconciled.
- Replacing the 40-character limit with a configurable setting.

## Decisions

### Note is the joined issue keys

`buildNote` builds the note from `items.map((item) => item.issueKey).join(", ")`. Descriptions are dropped from the note only; `DayItem.descriptions` is still collected by `aggregateDays`, since the aggregation data model is unchanged and only the rendered note matters. Alternative: removing description collection entirely — rejected as unrelated churn that would touch the data model and fixtures without changing behavior.

### Full note for the preview, capped copy for SAP

`DayEntry` carries two notes: `note` is the full `items.map((item) => item.issueKey).join(", ")` shown in the preview table, and `sapNote` is the capped copy passed to the SAP payload. Alternative: keeping one capped field and rebuilding the full text in the summary — rejected because the summary would then need aggregation knowledge and the apply step could not reuse the same value.

### Cap only the SAP note, trimming the separator

When the full note exceeds `NOTE_MAX_LENGTH` (40), `sapNote` takes the first `40 - 3 = 37` characters, strips any trailing `, `, `,`, or whitespace, then appends `...`. Trimming only shortens the prefix, so the result never exceeds 40, and `note` stays untouched. Alternative: dropping whole trailing keys — rejected because it can discard a long trailing key that would fit partially and because the user asked for a `...` cut.

### Remove `truncatedKeys` and the truncation warning

With a visible `...` cut the "omitted issue keys" message no longer describes anything useful, so `DayEntry.truncatedKeys`, `buildNote`'s second return value, the `truncated-note` warning kind, and its emission in `buildPreview` are deleted. Warning rendering in `src/import/summary.ts` stays as-is for the remaining kinds.

## Risks / Trade-offs

- [A cut can land mid-key, producing a partial key such as `WBISBIT-1945...`] → Accepted; the trailing separator is trimmed and the `...` signals the cut. The preview still lists every key, so the omitted text stays reviewable.
- [Descriptions disappear from the preview] → Intended: the preview shows exactly the keys sent to SAP, without worklog descriptions. Worklog descriptions are still read from Tempo and available on `DayItem` if needed later.
- [Removing `truncatedKeys` breaks fixtures] → Update `tests/apply.test.ts` and `tests/sap-month.test.ts` fixtures as part of the change.
