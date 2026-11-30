# Tasks

## 1. Submit payload and batch transport

- [x] 1.1 Add `buildSubmitPayload` for an existing entry: send a minimal update with `Counter`, `Pernr`, `DataEntryProfile`, `WorkDate`, `TimeEntryOperation: "U"`, and `ReleaseTimeEntry: "X"`, without `TimeEntryDataFields` or read-only fields; verify with unit tests in `tests/entry.test.ts`
- [x] 1.2 Add an OData batch builder that wraps one changeset with one `application/http` part per operation and sequential `Content-ID`s; verify with tests that the body contains the batch and changeset boundaries, one part per payload, and the expected URLs and headers
- [x] 1.3 Add a `multipart/mixed` batch response parser that maps each part's status line and JSON body by `Content-ID`, falling back to document order; verify with tests for a successful batch, a failed changeset, a missing part, and a malformed body
- [x] 1.4 Add `SapClient.addEntries` and `SapClient.submitEntries` that POST the batch to `$batch` and reuse the existing CSRF retry; verify with tests in `tests/client.test.ts` covering the batch URL, the outer CSRF retry, a rejected changeset, and an unparseable response
- [x] 1.5 Run `npm test` and `npx tsc --noEmit` and confirm both pass

## 2. Save and submit month state

- [x] 2.1 Replace the per-day create loop with one save batch and collect each created entry's `Counter` from the matching batch result; fall back to re-reading a written day when its counter is missing; verify with `tests/apply.test.ts` for a full batch, a missing counter, and a rejected changeset
- [x] 2.2 Expose the selected month's status-`10` entries from the initial read in `openMonthSap`; verify with tests that entries in status `20`, `30`, and rejected entries are excluded
- [x] 2.3 Add the submit selection and one submit batch: `just-inserted` from the run's counters, `whole-month` from the initial status-`10` entries plus the run's counters, deduplicated by `Counter`; verify with tests for both selections, deduplication, a successful batch, and a rejected batch where nothing is submitted
- [x] 2.4 Re-read the month after a rejected save or submit batch and report what SAP actually holds; verify with tests for a gateway that rolls back and one that does not
- [x] 2.5 Extend reconciliation with the count and hours of status-`10` entries that remain in the month; verify with `tests/apply.test.ts` for zero, some, and all entries submitted
- [x] 2.6 Run `npm test` and `npx tsc --noEmit` and confirm both pass

## 3. Import prompts, reports, and warning

- [x] 3.1 Rename the write action and prompt to Save and update the option labels (`Save`, `Semi-dry run`, `Dry run`, `Cancel`); verify with `tests/import-main.test.ts` that the save prompt and saved wording appear
- [x] 3.2 Add the submit prompt after a successful save: two choices when nothing was unsubmitted before, three choices when earlier status-`10` entries exist, defaulting to keeping entries saved; verify with tests for each choice, the default, and no prompt when there is nothing to submit
- [x] 3.3 Wire the save and submit batches into the run, keep semi-dry and dry runs from submitting, and handle a rejected batch without sending the next batch; verify with `tests/import-main.test.ts` for success, declined submit, rejected save, and rejected submit
- [x] 3.4 Render the unsubmitted warning with entry count and hours after reconciliation and after a rejected batch; verify with tests for warning present, warning absent, dry run, semi-dry run, rejected save, and rejected submit
- [x] 3.5 Update `README.md` for the Save/Submit flow, the two separate batches, the whole-month choice, and the warning; verify the documented commands and prompt examples match the implemented output
- [x] 3.6 Run `npm test`, `npx tsc --noEmit`, and `openspec validate save-and-submit-sap-entries --strict` and confirm all pass

## 4. Tenant verification

- [x] 4.1 On the tenant, save a small two-day range in one batch and confirm both entries exist and remain in status `10`
- [x] 4.2 Submit those entries through the submit batch, re-read the days, and confirm SAP reports status `20`; if SAP rejects the minimal update, add only the fields named in the error body and repeat
- [x] 4.3 Send one save batch containing a deliberately invalid day and confirm no day from that batch is saved; if the gateway is not atomic, record the observed behavior and adjust the failure reporting

## Workflow follow-up

- Archive the change after the tenant verification and review are complete.
- Verify the archived result and sync the updated specs.
