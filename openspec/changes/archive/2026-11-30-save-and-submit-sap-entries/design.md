# Design

## Context

The write path today loops one `SapClient.addEntry` POST per preview day: `TimeEntryOperation: "C"` and `ReleaseTimeEntry: " "`. The month read returns entries with `Counter`, `Status`, and `TimeEntryDataFields`, but only hours and dates are kept; status and keys are discarded. `applyPlan` also discards each create response.

CATS distinguishes saved (`Status` `10`), submitted/released (`20`), and approved (`30`). The submit action is an update of an existing entry with its release flag set. See `proposal.md` for why this is needed now.

## Goals / Non-Goals

**Goals:**
- Save the whole month in one atomic OData batch, then optionally submit the selected entries in a second atomic batch.
- Keep the submit target set explicit: only entries the tool saved in this run, or all status-`10` entries in the selected month.
- Warn when status-`10` entries remain.
- Keep dry run, semi-dry run, and the existing read/reconcile flow intact.

**Non-Goals:**
- Approving or rejecting entries.
- Correcting rejected entries.
- Submitting entries outside the selected month, even when they fall in the same calendar week.
- Changing the V2 API service or adding a communication user; the browser session and `HCM_CATS_MANAG_V1` stay.

## Decisions

### Save and submit are two separate batches

The save batch contains one create operation per writable day. The submit batch contains one update operation per selected entry. Both use OData `$batch` with a single changeset, so each step is all-or-nothing. Release-on-create was rejected: a failure halfway through the month would submit the earlier days before the user has seen the complete month. A combined save-and-submit batch was rejected because the user must see the save result and choose the submit set first.

### Batch transport

`SapClient` builds a `multipart/mixed` request with one `changeset` part and one `application/http` part per operation, each with a sequential `Content-ID`. The outer request carries cookies and the CSRF token; a 403 reuses the existing token-fetch-and-retry. The `multipart/mixed` response is split on its boundary, each part's status line and JSON body are read, and results are mapped back by `Content-ID` with document order as a fallback. No new dependency.

### Track saved entries by `Counter`

`addEntries` returns one result per operation. The submit step reads `Counter` from each create result and keeps it with the preview day. Because the changeset is atomic, either every part carries a counter or no day was saved. If a successful batch omits a counter, re-read the written day once and use its single status-`10` entry; if still ambiguous, report the day as saved but not submittable.

Pre-existing entries come from the initial month read, which already returns `Counter`, `Status`, and `TimeEntryDataFields`. The set of status-`10` entries from that read is the `unsubmitted-before` set. No extra full-month read is added before the submit prompt.

### Selection rules

- `just-inserted` = entries created by this run, keyed by `Counter`.
- `whole-month` = `unsubmitted-before` plus `just-inserted`, deduplicated by `Counter`.
- Entries with a status other than `10` are never targets. Rejected entries need correction, not submission.
- If no status-`10` target exists, no submit prompt is shown.

### Submit prompt

`@clack/prompts` `select`, defaulting to not submitting:

- No `unsubmitted-before` and at least one saved entry:
  - `Submit N saved entries for approval?`
  - `Submit N entries · H h`
  - `Keep them saved` (default)
- `unsubmitted-before` non-empty:
  - `N entries (H h) in <month> were saved before this run and are not submitted.`
  - `Submit the whole month: N entries · H h`
  - `Submit only the M entries saved just now · H h`
  - `Keep them saved` (default)
- Nothing saved but `unsubmitted-before` non-empty: only the whole-month and keep-saved choices.

Semi-dry run and dry run never show the submit prompt.

### Submit payload

`buildSubmitPayload` sends a minimal update, not the whole entry: `Counter`, `Pernr`, `DataEntryProfile`, `WorkDate`, `TimeEntryOperation: "U"`, and `ReleaseTimeEntry: "X"`. Missing `Pernr` and `DataEntryProfile` fall back to the session's employee and configured profile; `WorkDate` falls back to the preview day. `TimeEntryDataFields` and read-only fields such as `Status`/`__metadata` are not echoed. SAP documents the same execution function module's update path as requiring only the record key, date, and operation, with the release flag as the changed value.

The exact accepted update payload is the only unknown. It is verified by a manual probe task before the submit path is considered done: submit an existing status-`10` entry, re-read it, and require `Status` to become `20`. If the service rejects the minimal update, the error body drives which additional fields to add.

### Failure handling

- Save batch rejected: the changeset is atomic, so no day is saved. Re-read the month to confirm what SAP actually holds (covering a gateway that does not roll back), send no submit batch, warn about remaining status-`10` entries, exit non-zero.
- Submit batch rejected: none of the selected entries is submitted. Re-read the month to confirm, warn, exit non-zero.
- Successful submit continues to the existing reconciliation.

### Warning

After reconciliation (or after a failed batch, using the re-read month), count the entries in the selected month whose `Status` is `10` and sum their `CATSHOURS`. Render one line, for example `Still saved, not submitted: 2 entries · 8 h`. Do not list every day; the saved/skipped reports already do. The warning is suppressed when the count is zero.

### Wording and action names

User-facing text says **Save** and **Submit**. Internally rename `ImportAction`'s `"apply"` value to `"save"` and the apply renderer verb from `Created` to `Saved`. Keep `applyPlan`/`ApplyPlan` names only if the rename would spread too far; if renamed, use `savePlan`/`SavePlan`. Dry run and semi-dry labels keep their meaning with "save" wording.

## Risks / Trade-offs

- **`HCM_CATS_MANAG_V1` batch support or changeset atomicity is unverified.** → Probe with one status-`10` entry, then a small two-day save; after any failure re-read the month and report the actual state instead of assuming rollback.
- **Multipart batch parsing is error-prone.** → Keep the parser focused on SAP's response shape, map results by `Content-ID`, and add tests for multi-part responses, a failed changeset, and a missing part.
- **The minimal update may be rejected for missing fields.** → Probe with an existing status-`10` entry and add only the fields the SAP error body names; never resend the whole entry unless the service proves it requires it.
- **The month read may not return `Status` or `Counter` for every entry.** → Filter strictly to status `10`; entries without a `Counter` cannot be submit targets and are reported as not submitted.
- **Submitting a whole month also submits manual entries the import never showed.** → The prompt names the count and hours, and the whole-month option is an explicit opt-in.
- **A status-`10` entry inserted before the run may be a rejected correction in disguise.** → Rejected entries are excluded by status; this change does not attempt to repair them.
- **Reconciliation is an extra full-month read after submit.** → It already exists; no additional read is introduced for successful submission, only for a failed batch.
- **A month has at most 31 operations, so batch size is not a concern.** → Keep one changeset per step.

## Migration Plan

No stored data or schema changes. On the first run after the change, earlier unreleased entries appear in the whole-month option and the warning, so the user can clear them without a separate tool. Rolling back is a prompt/output revert; saved entries stay valid.

## Open Questions

None that change the approach; the release payload shape is handled by the probe task.
