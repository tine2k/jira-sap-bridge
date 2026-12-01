import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { ConfigError } from "../src/config.ts";
import { totalHoursOf, type ApplyPlan, type SubmitTarget } from "../src/import/apply.ts";
import { parseImportArgs, runImport, type Ui } from "../src/import/main.ts";
import type { MonthSap } from "../src/import/sap-month.ts";
import {
  SapAssignmentError,
  SapEmployeeError,
  type SapComparison,
} from "../src/import/sap-compare.ts";
import type { Assignment } from "../src/sap/entry.ts";
import type { RawRow, WorklogReadResult } from "../src/jira/types.ts";
import { JiraAuthError, JiraTransportError, type JiraIdentity } from "../src/jira/tempo.ts";
import { BrowserAuthError } from "../src/sap/browser.ts";
import { SapRequestError, SapTransportError } from "../src/sap/client.ts";

const TODAY = { year: 2026, month: 11, day: 27 };
const EXIT_OK = 0;
const EXIT_ERROR = 1;
const EXIT_CANCEL = 130;

type SelectOptions = {
  message?: string;
  options: Array<{ value: string; label: string }>;
  initialValue?: string;
};

const COMPARISON: SapComparison = {
  recordedHours: "4",
  recordedDays: 1,
  recordedDates: [],
};

const RECONCILIATION = {
  sapHours: "16",
  previewHours: "16",
  difference: "0",
  matches: true,
  unsubmittedEntries: 0,
  unsubmittedHours: "0",
};

/** Eight worklogs over two days, sixteen hours in total. */
const WORKLOGS: RawRow[] = [
  { issueKey: "DEMO-1", description: "Daily", workDate: "2026-11-02", minutes: 180 },
  { issueKey: "DEMO-2", description: "Build", workDate: "2026-11-02", minutes: 60 },
  { issueKey: "DEMO-3", description: "Review", workDate: "2026-11-02", minutes: 90 },
  { issueKey: "DEMO-4", description: "Plan", workDate: "2026-11-02", minutes: 90 },
  { issueKey: "DEMO-5", description: "Implement", workDate: "2026-11-03", minutes: 120 },
  { issueKey: "DEMO-1", description: "Daily", workDate: "2026-11-03", minutes: 30 },
  { issueKey: "DEMO-6", description: "Test", workDate: "2026-11-03", minutes: 120 },
  { issueKey: "DEMO-3", description: "Review", workDate: "2026-11-03", minutes: 270 },
];

function readResult(rows: RawRow[] = WORKLOGS): WorklogReadResult {
  return { rows, warnings: [] };
}

function fakeRead(rows: RawRow[] = WORKLOGS) {
  return mock.fn(async (_range: unknown) => readResult(rows));
}

const IDENTITY: JiraIdentity = {
  workerKey: "JIRAUSER28125",
  displayName: "Maier-Moessner Martin",
};

function fakeIdentity(displayName: string = IDENTITY.displayName) {
  return mock.fn(async () => ({ ...IDENTITY, displayName }));
}

/**
 * `confirms` are answered in order: first the month question, then the
 * comparison question. A `symbol` answer cancels that prompt.
 */
function fakeUi(
  confirms: Array<boolean | symbol> = [],
  saveChoice: "save" | "semi-dry-run" | "dry-run" | symbol = Symbol("cancel"),
  taskChoice: string | symbol = "0",
  submitChoice: "saved" | "whole" | "keep" | symbol = "keep",
) {
  const answers = [...confirms];
  /** Spinner stop messages and prompt triggers, in the order they occur. */
  const events: string[] = [];
  const select = mock.fn(async (options: SelectOptions) => {
    if (options.message?.includes("Save all hours")) {
      return saveChoice;
    }
    if (options.message?.includes("Which SAP task")) {
      return taskChoice;
    }
    if (
      options.message?.includes("Submit the") ||
      options.message?.includes("saved before this run")
    ) {
      return submitChoice;
    }
    throw new Error(`Unexpected select: ${options.message ?? ""}`);
  });
  const confirm = mock.fn(async (_options: { message?: string; initialValue?: boolean }) => {
    events.push("confirm");
    return answers.shift() ?? false;
  });
  const log = { error: mock.fn(), info: mock.fn(), message: mock.fn(), warn: mock.fn() };
  const outro = mock.fn();
  const cancel = mock.fn();
  const ui = {
    intro: mock.fn(),
    outro,
    cancel,
    select,
    confirm,
    isCancel: (value: unknown) => typeof value === "symbol",
    spinner: () => ({
      start: mock.fn(),
      stop: mock.fn((message?: string) => {
        if (message !== undefined) {
          events.push(message);
        }
      }),
    }),
    log,
  };
  return { ui: ui as unknown as Ui, select, confirm, outro, cancel, log, events };
}

const CANDIDATE = {
  assignment: { SEBELP: "00035", SEBELN: "4500000216", RPROJ: "00026297", POSID: "P1" },
  label: "Customer Projects: Billable \u00B7 System Architect (EAD) \u00B7 Client",
};

function fakeSap(overrides: Partial<MonthSap> = {}) {
  const apply = mock.fn(async (plan: ApplyPlan, _assignment: Assignment) => ({
    created: plan.writes,
    skipped: plan.skipped,
    createdHours: totalHoursOf(plan.writes),
    withoutCounter: [],
    counters: Object.fromEntries(
      plan.writes.map((entry, index) => [entry.date, `C${index + 1}`]),
    ),
  }));
  const submit = mock.fn(async (targets: SubmitTarget[]) => ({ submitted: targets }));
  const reconcile = mock.fn(async () => RECONCILIATION);
  const sap: MonthSap = {
    comparison: COMPARISON,
    employeeId: "4711",
    assignments: [CANDIDATE],
    unsubmittedBefore: [],
    apply,
    submit,
    reconcile,
    ...overrides,
  };
  return { sap, apply, submit, reconcile };
}

test("confirms the derived month before reading Jira", async () => {
  const written: string[] = [];
  const { ui, confirm } = fakeUi([true]);
  const read = fakeRead();

  const code = await runImport(TODAY, ui, (text) => written.push(text), { fetchIdentity: fakeIdentity(), fetchWorklogs: read });

  assert.equal(code, EXIT_OK);
  assert.equal(confirm.mock.callCount(), 2);
  const message = String(confirm.mock.calls[0]?.arguments[0]?.message);
  assert.match(message, /2026-11-01 to 2026-11-30/);
  assert.match(message, /November 2026/);
  assert.deepEqual(read.mock.calls[0]?.arguments[0], {
    year: 2026,
    month: 11,
    from: "2026-11-01",
    to: "2026-11-30",
  });
  assert.match(written[0] ?? "", /November 2026/);
});

test("reads the previous month early in the month", async () => {
  const { ui } = fakeUi([true]);
  const read = fakeRead();

  await runImport({ year: 2026, month: 11, day: 3 }, ui, () => {}, { fetchIdentity: fakeIdentity(), fetchWorklogs: read });

  assert.deepEqual(read.mock.calls[0]?.arguments[0], {
    year: 2026,
    month: 10,
    from: "2026-10-01",
    to: "2026-10-31",
  });
});

test("reads only after the month is confirmed", async () => {
  const { ui, confirm } = fakeUi([true]);
  let confirmsSeenAtRead = -1;
  const read = mock.fn(async () => {
    confirmsSeenAtRead = confirm.mock.callCount();
    return readResult();
  });

  await runImport(TODAY, ui, () => {}, { fetchIdentity: fakeIdentity(), fetchWorklogs: read });

  assert.equal(confirmsSeenAtRead, 1);
});

test("greets the token owner before the first question", async () => {
  const { ui, events } = fakeUi([true]);
  const identity = fakeIdentity("Maier-Moessner Martin");

  await runImport(TODAY, ui, () => {}, {
    fetchIdentity: identity,
    fetchWorklogs: fakeRead(),
  });

  assert.equal(identity.mock.callCount(), 1);
  const greetingAt = events.indexOf("Hello, Martin.");
  const confirmAt = events.indexOf("confirm");
  assert.ok(greetingAt >= 0, "expected a greeting");
  assert.ok(confirmAt >= 0, "expected the month confirmation");
  assert.ok(greetingAt < confirmAt, "expected the greeting before the confirmation");
});

test("reads the identity once and shows the intro without a name when Jira has none", async () => {
  const { ui, events } = fakeUi([true]);
  const identity = fakeIdentity("");

  await runImport(TODAY, ui, () => {}, {
    fetchIdentity: identity,
    fetchWorklogs: fakeRead(),
  });

  assert.equal(identity.mock.callCount(), 1);
  assert.ok(events.includes("Connected to Jira."));
  assert.ok(!events.some((event) => event.startsWith("Hello")));
});

test("reports a failed identity read before prompting", async () => {
  const { ui, confirm, log } = fakeUi([true]);
  const identity = mock.fn(async (): Promise<JiraIdentity> => {
    throw new JiraAuthError(401);
  });
  const read = fakeRead();

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: identity,
    fetchWorklogs: read,
  });

  assert.equal(code, EXIT_ERROR);
  assert.equal(confirm.mock.callCount(), 0);
  assert.equal(read.mock.callCount(), 0);
  assert.match(String(log.error.mock.calls[0]?.arguments[0]), /JIRA_PAT/);
});

test("sends nothing when the month is declined", async () => {
  const { ui, outro } = fakeUi([false]);
  const read = fakeRead();

  const code = await runImport(TODAY, ui, () => {}, { fetchIdentity: fakeIdentity(), fetchWorklogs: read });

  assert.equal(code, EXIT_OK);
  assert.equal(read.mock.callCount(), 0);
  assert.deepEqual(outro.mock.calls[0]?.arguments, [
    "Nothing was read. Nothing was sent to SAP.",
  ]);
});

test("cancelling the month exits without reading", async () => {
  const { ui, cancel } = fakeUi([Symbol("cancel")]);
  const read = fakeRead();

  const code = await runImport(TODAY, ui, () => {}, { fetchIdentity: fakeIdentity(), fetchWorklogs: read });

  assert.equal(code, EXIT_CANCEL);
  assert.equal(read.mock.callCount(), 0);
  assert.equal(cancel.mock.callCount(), 1);
});

test("reports a failed read and shows no preview", async () => {
  const written: string[] = [];
  const { ui, log } = fakeUi([true]);
  const read = mock.fn(async () => {
    throw new JiraAuthError(401);
  });

  const code = await runImport(TODAY, ui, (text) => written.push(text), { fetchIdentity: fakeIdentity(), fetchWorklogs: read });

  assert.equal(code, EXIT_ERROR);
  assert.deepEqual(written, []);
  assert.match(String(log.error.mock.calls[0]?.arguments[0]), /JIRA_PAT/);
});

test("fails on missing Jira settings before prompting", async () => {
  const host = process.env.JIRA_HOST;
  const pat = process.env.JIRA_PAT;
  delete process.env.JIRA_HOST;
  delete process.env.JIRA_PAT;

  try {
    const { ui, confirm, log } = fakeUi([true]);
    const code = await runImport(TODAY, ui, () => {}, {});

    assert.equal(code, EXIT_ERROR);
    assert.equal(confirm.mock.callCount(), 0);
    assert.match(String(log.error.mock.calls[0]?.arguments[0]), /Configuration error/);
    assert.match(String(log.error.mock.calls[0]?.arguments[0]), /JIRA_HOST/);
  } finally {
    if (host !== undefined) process.env.JIRA_HOST = host;
    if (pat !== undefined) process.env.JIRA_PAT = pat;
  }
});

test("defaults the comparison prompt to Yes", async () => {
  let opened = 0;
  const { ui, confirm } = fakeUi([true, false]);

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => {
      opened += 1;
      return fakeSap().sap;
    },
  });

  assert.equal(code, EXIT_OK);
  assert.equal(confirm.mock.callCount(), 2);
  assert.equal(confirm.mock.calls[1]?.arguments[0]?.initialValue, true);
  assert.equal(opened, 0);
});

test("declining the comparison exits after the preview", async () => {
  const written: string[] = [];
  let opened = 0;
  const { ui, outro } = fakeUi([true, false]);

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => {
      opened += 1;
      return fakeSap().sap;
    },
  });

  assert.equal(code, EXIT_OK);
  assert.equal(opened, 0);
  assert.equal(written.length, 1);
  assert.deepEqual(outro.mock.calls.at(-1)?.arguments, ["Preview only. Nothing was sent to SAP."]);
});

test("a cancelled comparison keeps the preview-only exit", async () => {
  const written: string[] = [];
  let opened = 0;
  const { ui, outro } = fakeUi([true, Symbol("cancel")]);

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => {
      opened += 1;
      return fakeSap().sap;
    },
  });

  assert.equal(code, EXIT_OK);
  assert.equal(opened, 0);
  assert.deepEqual(outro.mock.calls.at(-1)?.arguments, ["Preview only. Nothing was sent to SAP."]);
});

test("a confirmed comparison prints recorded and planned hours, then cancelling writes nothing", async () => {
  const written: string[] = [];
  const { ui, outro } = fakeUi([true, true], Symbol("cancel"));

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => fakeSap().sap,
  });

  assert.equal(code, EXIT_OK);
  assert.equal(written.length, 2);
  assert.match(written[1] ?? "", /SAP recorded: 4 h across 1 day/);
  assert.match(written[1] ?? "", /Import would insert: 16 h across 2 days/);
  assert.deepEqual(outro.mock.calls.at(-1)?.arguments, ["Nothing was saved to SAP."]);
});

test("the comparison and save prompt exclude days already recorded in SAP", async () => {
  const written: string[] = [];
  const { ui, select } = fakeUi([true, true], "dry-run");
  const { sap } = fakeSap({
    comparison: { ...COMPARISON, recordedDates: ["2026-11-02"] },
  });

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  assert.match(written[1] ?? "", /SAP recorded: 4 h across 1 day/);
  assert.match(written[1] ?? "", /Import would insert: 9 h across 1 day/);
  const options = select.mock.calls[0]?.arguments[0]?.options ?? [];
  assert.ok(options.some((option) => option.label === "Save 9 h to SAP"));
});

test("a month without SAP entries reports zero recorded hours", async () => {
  const written: string[] = [];
  const { ui } = fakeUi([true, true], Symbol("cancel"));

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () =>
      fakeSap({
        comparison: {
          recordedHours: "0",
          recordedDays: 0,
          recordedDates: [],
        },
      }).sap,
  });

  assert.equal(code, EXIT_OK);
  assert.match(written[1] ?? "", /SAP recorded: 0 h across 0 days/);
  assert.match(written[1] ?? "", /Import would insert: 16 h across 2 days/);
});

test("applying writes every missing day and reconciles the total", async () => {
  const written: string[] = [];
  const { ui, outro } = fakeUi([true, true], "save");
  const { sap, apply, reconcile } = fakeSap();

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  assert.equal(apply.mock.callCount(), 1);
  const plan = apply.mock.calls[0]?.arguments[0] as ApplyPlan;
  assert.deepEqual(plan.writes.map((day) => day.date), ["2026-11-02", "2026-11-03"]);
  assert.equal(reconcile.mock.callCount(), 1);
  assert.match(written[2] ?? "", /Saved 2 days \u00B7 16 h/);
  assert.match(written[3] ?? "", /SAP total: 16 h/);
  assert.match(written[3] ?? "", /Preview total: 16 h/);
  assert.match(written[3] ?? "", /Totals match/);
  assert.deepEqual(outro.mock.calls.at(-1)?.arguments, ["Saved the hours to SAP."]);
});

test("skips days that SAP already records", async () => {
  const { ui } = fakeUi([true, true], "save");
  const { sap, apply } = fakeSap({
    comparison: { ...COMPARISON, recordedDates: ["2026-11-02"] },
  });

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  const plan = apply.mock.calls[0]?.arguments[0] as ApplyPlan;
  assert.deepEqual(plan.writes.map((day) => day.date), ["2026-11-03"]);
  assert.deepEqual(plan.skipped.map((day) => day.date), ["2026-11-02"]);
});

test("dry run from the prompt plans entries without writing", async () => {
  const written: string[] = [];
  const { ui, outro } = fakeUi([true, true], "dry-run");
  const { sap, apply, reconcile } = fakeSap();

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  assert.equal(apply.mock.callCount(), 0);
  assert.match(written[2] ?? "", /Dry run: nothing was saved to SAP/);
  assert.match(written[2] ?? "", /Would save 2 days \u00B7 16 h/);
  assert.equal(reconcile.mock.callCount(), 1);
  assert.deepEqual(outro.mock.calls.at(-1)?.arguments, [
    "Dry run complete. Nothing was saved to SAP.",
  ]);
});

test("--dry-run bypasses the apply prompt and writes nothing", async () => {
  const { ui, select } = fakeUi([true, true], "save");
  const { sap, apply } = fakeSap();

  const code = await runImport(
    TODAY,
    ui,
    () => {},
    { fetchIdentity: fakeIdentity(), fetchWorklogs: fakeRead(), openSap: async () => sap },
    { dryRun: true },
  );

  assert.equal(code, EXIT_OK);
  assert.equal(select.mock.callCount(), 0);
  assert.equal(apply.mock.callCount(), 0);
});

test("semi-dry run from the prompt writes only the first eligible day", async () => {
  const written: string[] = [];
  const { ui, outro } = fakeUi([true, true], "semi-dry-run");
  const { sap, apply, reconcile } = fakeSap();
  let plannedHours = "";

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async (_range, planned) => {
      plannedHours = planned.hours;
      return sap;
    },
  });

  assert.equal(code, EXIT_OK);
  assert.equal(apply.mock.callCount(), 1);
  const plan = apply.mock.calls[0]?.arguments[0] as ApplyPlan;
  assert.deepEqual(plan.writes.map((day) => day.date), ["2026-11-02"]);
  assert.deepEqual(plan.skipped, []);
  assert.match(written[2] ?? "", /Semi-dry run: only the first day was saved/);
  assert.match(written[2] ?? "", /Saved 1 day \u00B7 7 h/);
  assert.match(written[2] ?? "", /Not saved 1 day \u00B7 9 h/);
  assert.equal(reconcile.mock.callCount(), 1);
  assert.equal(plannedHours, "16");
  assert.deepEqual(outro.mock.calls.at(-1)?.arguments, [
    "Semi-dry run complete. Only the first day was saved to SAP.",
  ]);
});

test("semi-dry run writes the earliest day not recorded in SAP", async () => {
  const { ui } = fakeUi([true, true], "semi-dry-run");
  const { sap, apply } = fakeSap({
    comparison: { ...COMPARISON, recordedDates: ["2026-11-02"] },
  });

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  const plan = apply.mock.calls[0]?.arguments[0] as ApplyPlan;
  assert.deepEqual(plan.writes.map((day) => day.date), ["2026-11-03"]);
  assert.deepEqual(plan.skipped.map((day) => day.date), ["2026-11-02"]);
});

test("semi-dry run writes nothing when every day is recorded", async () => {
  const written: string[] = [];
  const { ui, outro } = fakeUi([true, true], "semi-dry-run");
  const { sap, apply } = fakeSap({
    comparison: { ...COMPARISON, recordedDates: ["2026-11-02", "2026-11-03"] },
  });

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  const plan = apply.mock.calls[0]?.arguments[0] as ApplyPlan;
  assert.deepEqual(plan.writes, []);
  assert.match(written[2] ?? "", /Semi-dry run: nothing was saved to SAP/);
  assert.match(written[2] ?? "", /No days to save/);
  assert.match(written[2] ?? "", /Skipped 2 days already recorded in SAP/);
  assert.deepEqual(outro.mock.calls.at(-1)?.arguments, [
    "Semi-dry run complete. Nothing was saved to SAP.",
  ]);
});

test("a day above 24 h aborts a semi-dry run before any write", async () => {
  const { ui, log } = fakeUi([true, true], "semi-dry-run");
  const { sap, apply } = fakeSap();
  const rows: RawRow[] = [
    { issueKey: "T-1", description: "Too long", workDate: "2026-11-02", minutes: 25 * 60 },
  ];

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(rows),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_ERROR);
  assert.equal(apply.mock.callCount(), 0);
  assert.match(String(log.error.mock.calls.at(-1)?.arguments[0]), /24 h/);
});

test("a rejected semi-dry write reports every day as unwritten", async () => {
  const written: string[] = [];
  const { ui, log } = fakeUi([true, true], "semi-dry-run");
  const { sap, reconcile } = fakeSap({
    apply: mock.fn(async () => ({
      created: [],
      skipped: [],
      createdHours: "0",
      withoutCounter: [],
      counters: {},
      error: new SapRequestError(500, "boom"),
    })),
  });

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_ERROR);
  assert.equal(reconcile.mock.callCount(), 1);
  assert.match(written[2] ?? "", /Semi-dry run: nothing was saved to SAP/);
  assert.match(written[2] ?? "", /Not saved 2 days \u00B7 16 h/);
  assert.ok(log.error.mock.calls.some((call) => /HTTP 500/.test(String(call.arguments[0]))));
});

test("--semi-dry-run bypasses the apply prompt and writes one day", async () => {
  const { ui, select } = fakeUi([true, true], "save");
  const { sap, apply } = fakeSap();

  const code = await runImport(
    TODAY,
    ui,
    () => {},
    { fetchIdentity: fakeIdentity(), fetchWorklogs: fakeRead(), openSap: async () => sap },
    { semiDryRun: true },
  );

  assert.equal(code, EXIT_OK);
  assert.equal(select.mock.callCount(), 0);
  assert.equal(apply.mock.callCount(), 1);
  const plan = apply.mock.calls[0]?.arguments[0] as ApplyPlan;
  assert.deepEqual(plan.writes.map((day) => day.date), ["2026-11-02"]);
});

test("a day above 24 h aborts before any write", async () => {
  const { ui, log } = fakeUi([true, true], "save");
  const { sap, apply } = fakeSap();
  const rows: RawRow[] = [
    { issueKey: "T-1", description: "Too long", workDate: "2026-11-02", minutes: 25 * 60 },
  ];

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(rows),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_ERROR);
  assert.equal(apply.mock.callCount(), 0);
  assert.match(String(log.error.mock.calls.at(-1)?.arguments[0]), /24 h/);
});

test("a rejected write reports what was created and skips reconciliation", async () => {
  const { ui, log } = fakeUi([true, true], "save");
  const { sap, reconcile } = fakeSap({
    apply: mock.fn(async () => ({
      created: [],
      skipped: [],
      createdHours: "0",
      withoutCounter: [],
      counters: {},
      error: new SapRequestError(500, "boom"),
    })),
  });

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_ERROR);
  assert.equal(reconcile.mock.callCount(), 1);
  assert.ok(log.error.mock.calls.some((call) => /HTTP 500/.test(String(call.arguments[0]))));
});

test("a rejected reconciliation exits non-zero", async () => {
  const { ui, log } = fakeUi([true, true], "dry-run");
  const { sap } = fakeSap({
    reconcile: mock.fn(async () => {
      throw new SapTransportError("SAP GET failed: fetch failed");
    }),
  });

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_ERROR);
  assert.ok(log.error.mock.calls.some((call) => /SAP GET failed/.test(String(call.arguments[0]))));
});

test("reports a transport failure from the read", async () => {
  const { ui, log } = fakeUi([true]);
  const read = mock.fn(async () => {
    throw new JiraTransportError("Could not reach https://jira.example: fetch failed");
  });

  const code = await runImport(TODAY, ui, () => {}, { fetchIdentity: fakeIdentity(), fetchWorklogs: read });

  assert.equal(code, EXIT_ERROR);
  assert.match(String(log.error.mock.calls[0]?.arguments[0]), /Could not reach/);
});

test("parses import options and rejects unknown or conflicting options", () => {
  assert.deepEqual(parseImportArgs([]), { dryRun: false, semiDryRun: false });
  assert.deepEqual(parseImportArgs(["--dry-run"]), { dryRun: true, semiDryRun: false });
  assert.deepEqual(parseImportArgs(["--semi-dry-run"]), { dryRun: false, semiDryRun: true });
  assert.throws(
    () => parseImportArgs(["--dry-run", "--semi-dry-run"]),
    /--dry-run and --semi-dry-run cannot be combined/,
  );
  assert.throws(() => parseImportArgs(["--verbose"]), /Unknown option: --verbose/);
});

test("uses a single task without asking and prints it", async () => {
  const { ui, select, log } = fakeUi([true, true], "save");
  const { sap, apply } = fakeSap();

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  assert.equal(select.mock.callCount(), 2);
  assert.deepEqual(apply.mock.calls[0]?.arguments[1], CANDIDATE.assignment);
  assert.ok(
    log.info.mock.calls.some((call) =>
      /SAP employee: 4711/.test(String(call.arguments[0])),
    ),
  );
  assert.ok(
    log.info.mock.calls.some((call) =>
      /SAP task: Customer Projects/.test(String(call.arguments[0])),
    ),
  );
});

test("asks for a task when several exist", async () => {
  const second = { assignment: { RPROJ: "00024223" }, label: "Second project" };
  const { ui, select } = fakeUi([true, true], "save", "1");
  const { sap, apply } = fakeSap({ assignments: [CANDIDATE, second] });

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  assert.equal(select.mock.callCount(), 3);
  const options = select.mock.calls[1]?.arguments[0]?.options ?? [];
  assert.deepEqual(
    options.map((option) => option.label),
    [CANDIDATE.label, "Second project"],
  );
  assert.deepEqual(apply.mock.calls[0]?.arguments[1], { RPROJ: "00024223" });
});

test("cancelling the task choice writes nothing", async () => {
  const { ui, outro } = fakeUi([true, true], "save", Symbol("cancel"));
  const { sap, apply, reconcile } = fakeSap({
    assignments: [CANDIDATE, { assignment: {}, label: "Second" }],
  });

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  assert.equal(apply.mock.callCount(), 0);
  assert.equal(reconcile.mock.callCount(), 0);
  assert.deepEqual(outro.mock.calls.at(-1)?.arguments, ["Nothing was saved to SAP."]);
});

test("no task fails before writing", async () => {
  const { ui, log } = fakeUi([true, true], "save");
  const { sap, apply } = fakeSap({ assignments: [] });

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_ERROR);
  assert.equal(apply.mock.callCount(), 0);
  assert.ok(
    log.error.mock.calls.some((call) =>
      /no task assignment/i.test(String(call.arguments[0])),
    ),
  );
});

test("a missing employee fails before writing", async () => {
  const { ui, log } = fakeUi([true, true], "save");
  const { sap, apply } = fakeSap({ employeeId: undefined, assignments: [] });

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_ERROR);
  assert.equal(apply.mock.callCount(), 0);
  assert.ok(
    log.error.mock.calls.some((call) =>
      /Could not determine the SAP personnel number/.test(String(call.arguments[0])),
    ),
  );
});

test("a dry run never asks for a task", async () => {
  const { ui, select } = fakeUi([true, true], "dry-run");
  const { sap, apply } = fakeSap({
    assignments: [CANDIDATE, { assignment: {}, label: "Second" }],
  });

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  assert.equal(select.mock.callCount(), 1);
  assert.equal(apply.mock.callCount(), 0);
});

test("submits the entries saved by the run when the user chooses submit", async () => {
  const written: string[] = [];
  const { ui, outro } = fakeUi([true, true], "save", "0", "saved");
  const { sap, submit, reconcile } = fakeSap();

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  assert.equal(submit.mock.callCount(), 1);
  const targets = submit.mock.calls[0]?.arguments[0] as SubmitTarget[];
  assert.deepEqual(targets.map((target) => target.counter), ["C1", "C2"]);
  assert.ok(written.some((text) => /Submitted 2 days \u00B7 16 h/.test(text)));
  assert.equal(reconcile.mock.callCount(), 1);
  assert.deepEqual(outro.mock.calls.at(-1)?.arguments, [
    "Saved and submitted the hours to SAP.",
  ]);
});

test("reports a saved day without a counter instead of shrinking the submit total", async () => {
  const written: string[] = [];
  const { ui, select } = fakeUi([true, true], "save", "0", "keep");
  const { sap } = fakeSap({
    apply: mock.fn(async (plan: ApplyPlan) => ({
      created: plan.writes,
      skipped: plan.skipped,
      createdHours: totalHoursOf(plan.writes),
      withoutCounter: plan.writes.filter((day) => day.date === "2026-11-03"),
      counters: Object.fromEntries(
        plan.writes
          .filter((day) => day.date !== "2026-11-03")
          .map((day) => [day.date, "C1"]),
      ),
    })),
  });

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  assert.match(written[2] ?? "", /Saved 2 days \u00B7 16 h/);
  assert.match(written[2] ?? "", /Cannot submit 1 day without an SAP counter \u00B7 9 h/);
  const options = select.mock.calls[1]?.arguments[0]?.options ?? [];
  assert.ok(options.some((option) => option.label === "Submit 1 day \u00B7 7 h"));
});

test("offers the whole month when earlier entries are still saved", async () => {
  const written: string[] = [];
  const { ui, select, outro } = fakeUi([true, true], "save", "0", "whole");
  const { sap, submit } = fakeSap({
    unsubmittedBefore: [
      {
        counter: "C0",
        date: "2026-11-01",
        hours: "8",
        minutes: 480,
        source: "existing",
      },
    ],
  });

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  const submitOptions = select.mock.calls[1]?.arguments[0]?.options ?? [];
  assert.deepEqual(
    submitOptions.map((option) => option.label),
    [
      "Submit the whole month: 3 days \u00B7 24 h",
      "Submit only the 2 days saved just now \u00B7 16 h",
      "Keep them saved",
    ],
  );
  assert.match(
    String(select.mock.calls[1]?.arguments[0]?.message),
    /1 day \(8 h\) in November 2026 was saved before this run and is not submitted\./,
  );
  const targets = submit.mock.calls[0]?.arguments[0] as SubmitTarget[];
  assert.deepEqual(targets.map((target) => target.counter), ["C1", "C2", "C0"]);
  assert.deepEqual(outro.mock.calls.at(-1)?.arguments, [
    "Saved and submitted the hours to SAP.",
  ]);
});

test("uses the plural form for several days saved before the run", async () => {
  const { ui, select } = fakeUi([true, true], "save", "0", "keep");
  const { sap } = fakeSap({
    unsubmittedBefore: [
      { counter: "C0", date: "2026-11-01", hours: "8", minutes: 480, source: "existing" },
      { counter: "C9", date: "2026-11-04", hours: "4", minutes: 240, source: "existing" },
    ],
  });

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  assert.match(
    String(select.mock.calls[1]?.arguments[0]?.message),
    /2 days \(12 h\) in November 2026 were saved before this run and are not submitted\./,
  );
});

test("keeps entries saved and warns about remaining status-10 entries", async () => {
  const written: string[] = [];
  const { ui, outro } = fakeUi([true, true], "save", "0", "keep");
  const { sap, submit } = fakeSap({
    reconcile: mock.fn(async () => ({
      ...RECONCILIATION,
      unsubmittedEntries: 2,
      unsubmittedHours: "16",
    })),
  });

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  assert.equal(submit.mock.callCount(), 0);
  assert.ok(
    written.some((text) => /Still saved, not submitted: 2 days \u00B7 16 h/.test(text)),
  );
  assert.deepEqual(outro.mock.calls.at(-1)?.arguments, ["Saved the hours to SAP."]);
});

test("does not ask to submit when nothing was saved and nothing is unsubmitted", async () => {
  const { ui, select } = fakeUi([true, true], "save", "0", "saved");
  const { sap } = fakeSap({
    comparison: { ...COMPARISON, recordedDates: ["2026-11-02", "2026-11-03"] },
  });

  const code = await runImport(TODAY, ui, () => {}, {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  assert.equal(select.mock.callCount(), 1);
});

test("reports a rejected submit batch and warns about the unsent entries", async () => {
  const written: string[] = [];
  const { ui, log } = fakeUi([true, true], "save", "0", "saved");
  const submitMock = mock.fn(async () => ({
    submitted: [],
    error: new SapRequestError(500, "boom"),
  }));
  const reconcileMock = mock.fn(async () => ({
    ...RECONCILIATION,
    unsubmittedEntries: 2,
    unsubmittedHours: "16",
  }));
  const { sap } = fakeSap({ submit: submitMock, reconcile: reconcileMock });

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_ERROR);
  assert.equal(submitMock.mock.callCount(), 1);
  assert.equal(reconcileMock.mock.callCount(), 1);
  assert.ok(log.error.mock.calls.some((call) => /HTTP 500/.test(String(call.arguments[0]))));
  assert.ok(
    written.some((text) => /Still saved, not submitted: 2 days \u00B7 16 h/.test(text)),
  );
});

test("warns about earlier unsubmitted entries during a dry run", async () => {
  const written: string[] = [];
  const { ui } = fakeUi([true, true], "dry-run");
  const { sap } = fakeSap({
    reconcile: mock.fn(async () => ({
      ...RECONCILIATION,
      unsubmittedEntries: 1,
      unsubmittedHours: "8",
    })),
  });

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_OK);
  assert.ok(
    written.some((text) => /Still saved, not submitted: 1 day \u00B7 8 h/.test(text)),
  );
});

test("warns after a rejected save when the gateway kept entries", async () => {
  const written: string[] = [];
  const { ui } = fakeUi([true, true], "save");
  const applyMock = mock.fn(async () => ({
    created: [],
    skipped: [],
    createdHours: "0",
    withoutCounter: [],
    counters: {},
    error: new SapRequestError(500, "boom"),
  }));
  const reconcileMock = mock.fn(async () => ({
    ...RECONCILIATION,
    unsubmittedEntries: 1,
    unsubmittedHours: "7",
  }));
  const { sap } = fakeSap({ apply: applyMock, reconcile: reconcileMock });

  const code = await runImport(TODAY, ui, (text) => written.push(text), {
    fetchIdentity: fakeIdentity(),
    fetchWorklogs: fakeRead(),
    openSap: async () => sap,
  });

  assert.equal(code, EXIT_ERROR);
  assert.equal(reconcileMock.mock.callCount(), 1);
  assert.ok(
    written.some((text) => /Still saved, not submitted: 1 day \u00B7 7 h/.test(text)),
  );
});

const SAP_ERRORS: Array<[Error, RegExp]> = [
  [
    new ConfigError("Missing required configuration: S4_HOST", ["S4_HOST"]),
    /^Configuration error: Missing required configuration: S4_HOST$/,
  ],
  [new SapEmployeeError(), /^Could not determine the SAP personnel number/],
  [new SapAssignmentError(), /^SAP returned no task assignment/],
  [new BrowserAuthError("Login was not completed within 300 seconds."), /^Login was not completed/],
  [new SapTransportError("SAP GET failed: fetch failed"), /^SAP GET failed/],
  [new SapRequestError(500, "boom"), /^SAP request failed with HTTP 500$/],
  [new SapRequestError(401, "<html>login</html>"), /SAP returned a login page; the session expired/],
];

for (const [error, pattern] of SAP_ERRORS) {
  test(`reports ${error.name} from the SAP comparison`, async () => {
    const { ui, log } = fakeUi([true, true]);

    const code = await runImport(TODAY, ui, () => {}, {
      fetchIdentity: fakeIdentity(),
      fetchWorklogs: fakeRead(),
      openSap: async () => {
        throw error;
      },
    });

    assert.equal(code, EXIT_ERROR);
    const messages = log.error.mock.calls.map((call) => String(call.arguments[0]));
    assert.ok(
      messages.some((message) => pattern.test(message)),
      `expected ${JSON.stringify(messages)} to match ${pattern}`,
    );
  });
}
