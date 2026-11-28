# Design

## Context

See `proposal.md` for motivation and `specs/jira-timesheet-import/spec.md` for the required behavior. Current state that shapes the approach:

- `src/jira/tempo.ts` performs both Jira reads. `fetchMonthWorklogs` calls `GET /rest/api/2/myself` first (`workerKeyOf`, keeps only `key`/`name`), then `POST /rest/tempo-timesheets/4/worklogs/search`.
- `runImport` (`src/import/main.ts`) prints the intro, asks the month confirmation, and only then calls `fetchWorklogs`. That order is why the name is currently unreachable at greeting time.
- `runImport` loads `loadJiraConfig` only when `deps.fetchWorklogs` is not injected, so every existing test runs without `JIRA_*` environment variables.
- `tests/import-main.test.ts` builds `Ui` from mocks; `intro` is a mock that is never asserted, and `spinner()` returns no-op `start`/`stop` mocks.

## Goals / Non-Goals

**Goals:**

- Show the greeting before the month confirmation, while the worklog search still happens only after it.
- Keep a single `/myself` request per run.
- Keep `runImport` testable without Jira configuration when Jira behavior is injected.

**Non-Goals:**

- Using the name anywhere else (SAP payload, notes, logs).
- Looking up given/family names from any other source; Jira's `displayName` is the only input.
- Changing the greeting for the no-name case beyond showing the existing intro.

## Decisions

**1. Identity is read after the intro, in a spinner, before the confirm.**
The intro prints immediately; a `Reading Jira identity` spinner then produces the greeting line, and the existing confirmation follows.

- Why not before the intro: the first output would wait on a network round trip, so a slow tenant looks like a hung process.
- Why not after the worklog read (the earlier option B): rejected by the user; the name would arrive too late to act as a greeting.
- Trade-off accepted: one extra network round trip before the first question.

**2. Split `fetchIdentity` out of `fetchMonthWorklogs`.**
`tempo.ts` gains `fetchIdentity(config, fetchImpl?)` returning `{ workerKey, displayName }`, keeping the existing "no user key" rejection. `fetchMonthWorklogs(range, config, identity, fetchImpl?)` no longer calls `/myself` and uses `identity.workerKey` for the search.

- Why not return `displayName` from `WorklogReadResult`: the greeting must exist before the read, so the name cannot travel through the read result.
- Why not call `/myself` twice: an avoidable duplicate request and a second failure path.
- The name derivation is a pure exported function (`greetingNameOf(displayName): string | null`) so the trimming/splitting rule is unit-testable without HTTP. It lives in `tempo.ts` with the identity read rather than a new module.

**3. Identity failure fails fast, before any prompt.**
`runImport` reports it through the existing `reportJiraError` and returns `EXIT_ERROR`.

- Why not fall back to an ungreeted run: a rejected token would then surface only after the user answers a question that cannot be honoured, and the failure would look like a worklog problem.
- Consequence: `JiraAuthError`, `JiraRequestError`, and `JiraTransportError` are now reachable before the confirmation; no new error types or messages are needed.

**4. `ImportDependencies` gains `fetchIdentity`.**
`runImport` resolves config once when either Jira dependency is absent, then uses `deps.fetchIdentity ?? (() => fetchIdentity(config))`. The resolved identity is passed into the default `fetchWorklogs`.

- Because config resolution is no longer conditional on `fetchWorklogs` alone, tests that inject the worklog read must also inject the identity, or they would need `JIRA_*`. A shared helper in `tests/import-main.test.ts` keeps that a one-line change per test.
- Alternative considered: moving config loading to the CLI entry point and passing a built dependency object. That is a larger refactor of `runImport`'s public shape than this change justifies.

**5. Greeting line is the spinner's stop message.**
`spinner.stop(name === null ? "Connected to Jira." : \`Hello, ${name}.\`)`. No additional prompt component, and the no-name case still produces a complete intro.

## Risks / Trade-offs

- **`displayName` format is instance-configurable** -> the second-token rule yields a surname on first-last instances and a particle (`van`) on multi-part names. Mitigation: the rule lives in one pure function, the spec pins the behavior with scenarios, and the function documents that it is not a given-name lookup.
- **Greeting accuracy depends on the identity call** -> a failed call now aborts before the user can do anything. Mitigation: the existing Jira error messages already name `JIRA_PAT` and Tempo access.
- **One request before a prompt that promises no Jira access** -> the amended "Confirmation before Jira access" requirement narrows the promise to the worklog search and states that only the identity lookup precedes the prompt.
- **Mechanical test churn** -> roughly twenty `runImport` call sites need the identity dependency. Mitigation: the shared helper, and the existing `fakeRead`/`fakeUi` factories.

## Migration Plan

None. No configuration, environment, or persisted state changes. Rollback is reverting the code change; the greeting is cosmetic and nothing depends on it.
