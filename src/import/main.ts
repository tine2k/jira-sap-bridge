import "dotenv/config";
import * as p from "@clack/prompts";
import { pathToFileURL } from "node:url";
import { ConfigError } from "../config.ts";
import { buildPreview, formatMonthLabel } from "../jira/preview.ts";
import { loadJiraConfig, type JiraConfig } from "../jira/config.ts";
import {
  fetchIdentity,
  fetchMonthWorklogs,
  greetingNameOf,
  JiraAuthError,
  JiraRequestError,
  JiraTransportError,
  type JiraIdentity,
} from "../jira/tempo.ts";
import type { WorklogReadResult } from "../jira/types.ts";
import { BrowserAuthError } from "../sap/browser.ts";
import { SapRequestError, SapTransportError } from "../sap/client.ts";
import {
  defaultMonth,
  monthRange,
  type CalendarDay,
  type MonthRange,
} from "./month.ts";
import {
  renderComparison,
  SapAssignmentError,
  SapEmployeeError,
  type InsertTotals,
  type PlannedTotals,
} from "./sap-compare.ts";
import { openMonthSap, type AssignmentCandidate, type MonthSap } from "./sap-month.ts";
import type { Assignment } from "../sap/entry.ts";
import {
  mergeTargets,
  planApply,
  renderApply,
  renderReconciliation,
  renderSubmit,
  renderUnsubmitted,
  savedTargets,
  semiDryPlan,
  totalHoursOf,
  totalTargetHours,
  type ApplyDisplay,
  type Reconciliation,
  type SubmitTarget,
} from "./apply.ts";
import { renderSummary } from "./summary.ts";

const EXIT_OK = 0;
const EXIT_ERROR = 1;
const EXIT_CANCEL = 130;

export function todayFromDate(date: Date): CalendarDay {
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
}

export type Ui = Pick<
  typeof p,
  "intro" | "outro" | "cancel" | "select" | "isCancel" | "spinner" | "log" | "confirm"
>;

export interface ImportDependencies {
  /** Replaces the SAP month phase in tests; defaults to the real browser flow. */
  openSap?: (range: MonthRange, planned: PlannedTotals) => Promise<MonthSap>;
  /** Replaces the Jira identity read in tests; defaults to the configured token owner. */
  fetchIdentity?: () => Promise<JiraIdentity>;
  /** Replaces the Jira read in tests; defaults to the configured Tempo client. */
  fetchWorklogs?: (range: MonthRange) => Promise<WorklogReadResult>;
}

export interface ImportOptions {
  /** Skip the apply prompt and plan the entries without writing. */
  dryRun?: boolean;
  /** Skip the apply prompt and write only the first eligible day. */
  semiDryRun?: boolean;
}

export type ImportAction = "save" | "semi-dry-run" | "dry-run";

/** Accepts `--dry-run` and `--semi-dry-run`; anything else is a usage error. */
export function parseImportArgs(args: string[]): ImportOptions {
  let dryRun = false;
  let semiDryRun = false;

  for (const arg of args) {
    if (arg === "--dry-run") {
      dryRun = true;
      continue;
    }
    if (arg === "--semi-dry-run") {
      semiDryRun = true;
      continue;
    }
    throw new Error(`Unknown option: ${arg}`);
  }

  if (dryRun && semiDryRun) {
    throw new Error("--dry-run and --semi-dry-run cannot be combined");
  }

  return { dryRun, semiDryRun };
}

/** Reports SAP failures in the same wording used for the import UI. */
function reportSapError(error: unknown, ui: Ui): void {
  if (error instanceof ConfigError) {
    ui.log.error(`Configuration error: ${error.message}`);
    return;
  }
  if (error instanceof SapRequestError) {
    ui.log.error(error.message);
    if (error.body.length > 0) {
      ui.log.error(
        /^\s*<html/i.test(error.body) ? "SAP returned a login page; the session expired." : error.body,
      );
    }
    return;
  }
  if (error instanceof SapTransportError || error instanceof BrowserAuthError) {
    ui.log.error(error.message);
    return;
  }
  if (error instanceof SapEmployeeError || error instanceof SapAssignmentError) {
    ui.log.error(error.message);
    return;
  }
  throw error;
}

/**
 * Resolves the task for a write. A single task is used without asking; several
 * ask; none fails. A cancelled prompt returns null and the caller writes nothing.
 */
async function chooseAssignment(
  candidates: ReadonlyArray<AssignmentCandidate>,
  ui: Ui,
): Promise<AssignmentCandidate | null> {
  const first = candidates[0];
  if (first === undefined) {
    throw new SapAssignmentError();
  }

  if (candidates.length === 1) {
    ui.log.info(`SAP task: ${first.label}`);
    return first;
  }

  const selected = await ui.select({
    message: "Which SAP task should receive the hours?",
    options: candidates.map((candidate, index) => ({
      value: String(index),
      label: candidate.label,
    })),
    initialValue: "0",
  });

  if (ui.isCancel(selected)) {
    return null;
  }

  const index = Number(selected);
  return candidates[Number.isInteger(index) ? index : 0] ?? first;
}

/** Reports a failed Jira read without letting the failure end the process. */
function reportJiraError(error: unknown, ui: Ui): void {
  if (error instanceof ConfigError) {
    ui.log.error(`Configuration error: ${error.message}`);
    return;
  }
  if (error instanceof JiraAuthError || error instanceof JiraTransportError) {
    ui.log.error(error.message);
    return;
  }
  if (error instanceof JiraRequestError) {
    ui.log.error(error.message);
    if (error.body.length > 0) {
      ui.log.error(error.body.slice(0, 2000));
    }
    return;
  }
  throw error;
}

interface SubmitChoice {
  targets: SubmitTarget[];
  choice: "saved" | "whole" | "keep";
}

/**
 * Asks what to submit. The prompt defaults to keeping entries saved; the
 * whole-month choice appears only when status-10 entries predate this run.
 */
async function chooseSubmit(
  sap: MonthSap,
  saved: ReadonlyArray<SubmitTarget>,
  monthLabel: string,
  ui: Ui,
): Promise<SubmitChoice> {
  const existing = sap.unsubmittedBefore ?? [];
  if (saved.length === 0 && existing.length === 0) {
    return { targets: [], choice: "keep" };
  }

  if (existing.length === 0) {
    const word = saved.length === 1 ? "day" : "days";
    const selected = await ui.select({
      message: `Submit the ${saved.length} saved ${word} for approval?`,
      options: [
        {
          value: "saved",
          label: `Submit ${saved.length} ${word} · ${totalTargetHours(saved)} h`,
        },
        { value: "keep", label: "Keep them saved" },
      ],
      initialValue: "keep",
    });

    if (ui.isCancel(selected) || selected === "keep") {
      return { targets: [], choice: "keep" };
    }
    return { targets: [...saved], choice: "saved" };
  }

  const whole = mergeTargets(saved, existing);
  const options: Array<{ value: string; label: string }> = [
    {
      value: "whole",
      label:
        `Submit the whole month: ${whole.length} ${whole.length === 1 ? "day" : "days"}` +
        ` · ${totalTargetHours(whole)} h`,
    },
  ];
  if (saved.length > 0) {
    options.push({
      value: "saved",
      label:
        `Submit only the ${saved.length} ${saved.length === 1 ? "day" : "days"}` +
        ` saved just now · ${totalTargetHours(saved)} h`,
    });
  }
  options.push({ value: "keep", label: "Keep them saved" });

  const selected = await ui.select({
    message:
      `${existing.length} ${existing.length === 1 ? "day" : "days"}` +
      ` (${totalTargetHours(existing)} h) in ${monthLabel}` +
      ` ${existing.length === 1 ? "was" : "were"} saved before this run` +
      ` and ${existing.length === 1 ? "is" : "are"} not submitted.`,
    options,
    initialValue: "keep",
  });

  if (ui.isCancel(selected) || selected === "keep") {
    return { targets: [], choice: "keep" };
  }
  return selected === "whole"
    ? { targets: whole, choice: "whole" }
    : { targets: [...saved], choice: "saved" };
}

/** Re-reads the month after a failed batch and prints the remaining warning. */
async function refreshUnsubmitted(
  sap: MonthSap,
  ui: Ui,
  write: (text: string) => void,
): Promise<void> {
  try {
    const reconciliation = await sap.reconcile();
    const warning = renderUnsubmitted(reconciliation, {
      color: Boolean(process.stdout.isTTY),
    });
    if (warning !== null) {
      write(`${warning}\n\n`);
    }
  } catch (error) {
    reportSapError(error, ui);
  }
}

export async function runImport(
  today: CalendarDay,
  ui: Ui = p,
  write: (text: string) => void = (text) => process.stdout.write(text),
  deps: ImportDependencies = {},
  options: ImportOptions = {},
): Promise<number> {
  ui.intro("Jira hours -> SAP preview");

  // Missing Jira settings must fail before the user is asked anything.
  let config: JiraConfig | undefined;
  function loadConfig(): JiraConfig | null {
    if (config !== undefined) {
      return config;
    }
    try {
      config = loadJiraConfig(process.env);
      return config;
    } catch (error) {
      reportJiraError(error, ui);
      return null;
    }
  }

  let fetchIdentityFn = deps.fetchIdentity;
  if (fetchIdentityFn === undefined) {
    const loaded = loadConfig();
    if (loaded === null) {
      return EXIT_ERROR;
    }
    const resolved = loaded;
    fetchIdentityFn = () => fetchIdentity(resolved);
  }

  // The greeting needs the token owner before the first question, so the
  // identity lookup happens here and its result is reused for the read.
  const identitySpinner = ui.spinner();
  identitySpinner.start("Reading Jira identity");
  let identity: JiraIdentity;
  try {
    identity = await fetchIdentityFn();
  } catch (error) {
    identitySpinner.stop("Jira identity read failed.");
    reportJiraError(error, ui);
    return EXIT_ERROR;
  }
  const greeting = greetingNameOf(identity.displayName);
  identitySpinner.stop(greeting === null ? "Connected to Jira." : `Hello, ${greeting}.`);

  let fetchWorklogs = deps.fetchWorklogs;
  if (fetchWorklogs === undefined) {
    const loaded = loadConfig();
    if (loaded === null) {
      return EXIT_ERROR;
    }
    const resolved = loaded;
    const worker = identity;
    fetchWorklogs = (range: MonthRange) => fetchMonthWorklogs(range, resolved, worker);
  }

  const month = defaultMonth(today);
  const range = monthRange(month.year, month.month);

  const confirmed = await ui.confirm({
    message: `Read ${range.from} to ${range.to} (${formatMonthLabel(month)}) from Jira?`,
    initialValue: true,
  });

  if (ui.isCancel(confirmed)) {
    ui.cancel("Import cancelled.");
    return EXIT_CANCEL;
  }
  if (confirmed !== true) {
    ui.outro("Nothing was read. Nothing was sent to SAP.");
    return EXIT_OK;
  }

  const spinner = ui.spinner();
  spinner.start(`Reading ${formatMonthLabel(month)} from Jira`);
  let result: WorklogReadResult;
  try {
    result = await fetchWorklogs(range);
  } catch (error) {
    spinner.stop("Jira read failed.");
    reportJiraError(error, ui);
    return EXIT_ERROR;
  }
  spinner.stop(`Read ${result.rows.length} worklogs.`);

  const preview = buildPreview({
    range,
    rows: result.rows,
    rowWarnings: result.warnings,
  });

  write(`\n${renderSummary(preview, { color: Boolean(process.stdout.isTTY) })}\n\n`);

  const proceed = await ui.confirm({
    message: "Compare with SAP?",
    initialValue: true,
  });

  if (ui.isCancel(proceed) || proceed !== true) {
    ui.outro("Preview only. Nothing was sent to SAP.");
    return EXIT_OK;
  }

  const planned: PlannedTotals = {
    hours: preview.totalHours,
  };
  const openSap =
    deps.openSap ?? ((target: MonthRange, totals: PlannedTotals) => openMonthSap(target, totals, process.env));
  const sapSpinner = ui.spinner();
  sapSpinner.start("Reading SAP");
  let sap: MonthSap;
  try {
    sap = await openSap(range, planned);
  } catch (error) {
    sapSpinner.stop("SAP read failed.");
    reportSapError(error, ui);
    return EXIT_ERROR;
  }
  const plan = planApply(preview.days, sap.comparison.recordedDates);
  const insert: InsertTotals = {
    hours: totalHoursOf(plan.writes),
    days: plan.writes.length,
  };

  sapSpinner.stop(
    `Read ${sap.comparison.recordedDays} SAP ${sap.comparison.recordedDays === 1 ? "day" : "days"}.`,
  );

  write(`${renderComparison(sap.comparison, insert, { color: Boolean(process.stdout.isTTY) })}\n\n`);

  let action: ImportAction;
  if (options.dryRun === true) {
    action = "dry-run";
  } else if (options.semiDryRun === true) {
    action = "semi-dry-run";
  } else {
    const selected = await ui.select({
      message: "Save all hours to SAP?",
      options: [
        { value: "save", label: `Save ${insert.hours} h to SAP` },
        { value: "semi-dry-run", label: "Semi-dry run (save only the first day)" },
        { value: "dry-run", label: "Dry run (change nothing)" },
        { value: "cancel", label: "Cancel" },
      ],
      initialValue: "dry-run",
    });

    if (ui.isCancel(selected) || selected === "cancel") {
      ui.outro("Nothing was saved to SAP.");
      return EXIT_OK;
    }
    action =
      selected === "save"
        ? "save"
        : selected === "semi-dry-run"
          ? "semi-dry-run"
          : "dry-run";
  }

  if (plan.invalid.length > 0) {
    for (const day of plan.invalid) {
      ui.log.error(
        `${day.date} totals ${day.hours} h, above the 24 h limit. Nothing was saved to SAP.`,
      );
    }
    return EXIT_ERROR;
  }

  let display: ApplyDisplay;
  let saved: SubmitTarget[] = [];
  let submitted: SubmitTarget[] = [];

  if (action === "save" || action === "semi-dry-run") {
    if (sap.employeeId === undefined) {
      reportSapError(new SapEmployeeError(), ui);
      return EXIT_ERROR;
    }
    ui.log.info(`SAP employee: ${sap.employeeId}`);

    let assignment: Assignment;
    try {
      const chosen = await chooseAssignment(sap.assignments, ui);
      if (chosen === null) {
        ui.outro("Nothing was saved to SAP.");
        return EXIT_OK;
      }
      assignment = chosen.assignment;
    } catch (error) {
      reportSapError(error, ui);
      return EXIT_ERROR;
    }

    const writePlan = action === "semi-dry-run" ? semiDryPlan(plan).plan : plan;
    const saveSpinner = ui.spinner();
    saveSpinner.start("Saving to SAP");
    const saveResult = await sap.apply(writePlan, assignment);
    const savedDates = new Set(saveResult.created.map((day) => day.date));
    const remaining =
      action === "semi-dry-run"
        ? plan.writes.filter((day) => !savedDates.has(day.date))
        : undefined;

    if (saveResult.error !== undefined) {
      saveSpinner.stop("SAP save failed.");
      write(
        `${renderApply(
          {
            action,
            entries: saveResult.created,
            skipped: saveResult.skipped,
            remaining,
            withoutCounter: saveResult.withoutCounter,
            hours: saveResult.createdHours,
          },
          { color: Boolean(process.stdout.isTTY) },
        )}\n\n`,
      );
      reportSapError(saveResult.error, ui);
      await refreshUnsubmitted(sap, ui, write);
      return EXIT_ERROR;
    }

    saveSpinner.stop(
      `Saved ${saveResult.created.length} ${saveResult.created.length === 1 ? "day" : "days"}.`,
    );
    display = {
      action,
      entries: saveResult.created,
      skipped: saveResult.skipped,
      remaining,
      withoutCounter: saveResult.withoutCounter,
      hours: saveResult.createdHours,
    };
    saved = savedTargets(saveResult.created, saveResult.counters);
  } else {
    display = {
      action,
      entries: plan.writes,
      skipped: plan.skipped,
      hours: totalHoursOf(plan.writes),
    };
  }

  write(`${renderApply(display, { color: Boolean(process.stdout.isTTY) })}\n\n`);

  // Submission is offered only after a real save, never for dry or semi-dry runs.
  if (action === "save") {
    const choice = await chooseSubmit(sap, saved, formatMonthLabel(month), ui);
    if (choice.targets.length > 0) {
      const submitSpinner = ui.spinner();
      submitSpinner.start("Submitting to SAP");
      const submitResult = await sap.submit(choice.targets);
      if (submitResult.error !== undefined) {
        submitSpinner.stop("SAP submit failed.");
        reportSapError(submitResult.error, ui);
        await refreshUnsubmitted(sap, ui, write);
        return EXIT_ERROR;
      }
      submitSpinner.stop(`Submitted ${submitResult.submitted.length} ${submitResult.submitted.length === 1 ? "day" : "days"}.`);
      submitted = submitResult.submitted;
      const submittedLine = renderSubmit(submitResult, {
        color: Boolean(process.stdout.isTTY),
      });
      if (submittedLine !== null) {
        write(`${submittedLine}\n\n`);
      }
    }
  }

  const reconcileSpinner = ui.spinner();
  reconcileSpinner.start("Checking SAP totals");
  let reconciliation: Reconciliation;
  try {
    reconciliation = await sap.reconcile();
  } catch (error) {
    reconcileSpinner.stop("SAP total check failed.");
    reportSapError(error, ui);
    return EXIT_ERROR;
  }
  reconcileSpinner.stop("Checked SAP totals.");
  write(`${renderReconciliation(reconciliation, { color: Boolean(process.stdout.isTTY) })}\n\n`);

  const warning = renderUnsubmitted(reconciliation, { color: Boolean(process.stdout.isTTY) });
  if (warning !== null) {
    write(`${warning}\n\n`);
  }

  ui.outro(
    action === "save"
      ? submitted.length > 0
        ? "Saved and submitted the hours to SAP."
        : "Saved the hours to SAP."
      : action === "semi-dry-run"
        ? display.entries.length > 0
          ? "Semi-dry run complete. Only the first day was saved to SAP."
          : "Semi-dry run complete. Nothing was saved to SAP."
        : "Dry run complete. Nothing was saved to SAP.",
  );
  return EXIT_OK;
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<number> {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write(
      "npm run import needs an interactive terminal. Run it directly in a terminal, not through a pipe.\n",
    );
    return EXIT_ERROR;
  }

  let options: ImportOptions;
  try {
    options = parseImportArgs(argv);
  } catch (error) {
    p.log.error((error as Error).message);
    return EXIT_ERROR;
  }

  try {
    return await runImport(
      todayFromDate(new Date()),
      p,
      (text) => process.stdout.write(text),
      {},
      options,
    );
  } catch (error) {
    p.log.error(`Unexpected error: ${(error as Error).message}`);
    return EXIT_ERROR;
  }
}

const entry = process.argv[1];
const isMain = entry !== undefined && import.meta.url === pathToFileURL(entry).href;

if (isMain) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      process.stderr.write(`Import failed: ${(error as Error).message}\n`);
      process.exitCode = EXIT_ERROR;
    });
}
