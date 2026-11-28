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
  type PlannedTotals,
} from "./sap-compare.ts";
import { openMonthSap, type AssignmentCandidate, type MonthSap } from "./sap-month.ts";
import type { Assignment } from "../sap/entry.ts";
import {
  planApply,
  renderApply,
  renderReconciliation,
  semiDryPlan,
  totalHoursOf,
  type ApplyDisplay,
  type Reconciliation,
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

export type ImportAction = "apply" | "semi-dry-run" | "dry-run";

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
    entries: preview.entryCount,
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
  sapSpinner.stop(`Read ${sap.comparison.recordedEntries} SAP entries.`);

  write(`${renderComparison(sap.comparison, { color: Boolean(process.stdout.isTTY) })}\n\n`);

  let action: ImportAction;
  if (options.dryRun === true) {
    action = "dry-run";
  } else if (options.semiDryRun === true) {
    action = "semi-dry-run";
  } else {
    const selected = await ui.select({
      message: "Apply all hours to SAP?",
      options: [
        { value: "apply", label: `Apply ${preview.totalHours} h to SAP` },
        { value: "semi-dry-run", label: "Semi-dry run (insert only the first day)" },
        { value: "dry-run", label: "Dry run (change nothing)" },
        { value: "cancel", label: "Cancel" },
      ],
      initialValue: "dry-run",
    });

    if (ui.isCancel(selected) || selected === "cancel") {
      ui.outro("Nothing was written to SAP.");
      return EXIT_OK;
    }
    action =
      selected === "apply"
        ? "apply"
        : selected === "semi-dry-run"
          ? "semi-dry-run"
          : "dry-run";
  }

  const plan = planApply(preview.days, sap.comparison.recordedDates);
  if (plan.invalid.length > 0) {
    for (const day of plan.invalid) {
      ui.log.error(
        `${day.date} totals ${day.hours} h, above the 24 h limit. Nothing was written to SAP.`,
      );
    }
    return EXIT_ERROR;
  }

  let display: ApplyDisplay;
  if (action === "apply" || action === "semi-dry-run") {
    if (sap.employeeId === undefined) {
      reportSapError(new SapEmployeeError(), ui);
      return EXIT_ERROR;
    }
    ui.log.info(`SAP employee: ${sap.employeeId}`);

    let assignment: Assignment;
    try {
      const chosen = await chooseAssignment(sap.assignments, ui);
      if (chosen === null) {
        ui.outro("Nothing was written to SAP.");
        return EXIT_OK;
      }
      assignment = chosen.assignment;
    } catch (error) {
      reportSapError(error, ui);
      return EXIT_ERROR;
    }

    const writePlan = action === "semi-dry-run" ? semiDryPlan(plan).plan : plan;
    const applySpinner = ui.spinner();
    applySpinner.start("Writing to SAP");
    const applyResult = await sap.apply(writePlan, assignment);
    // Report every eligible day the write did not create. For a semi-dry run
    // this is the rest of the month on success and the whole month when the
    // single request fails.
    const createdDates = new Set(applyResult.created.map((day) => day.date));
    const remaining =
      action === "semi-dry-run"
        ? plan.writes.filter((day) => !createdDates.has(day.date))
        : undefined;

    if (applyResult.error !== undefined) {
      applySpinner.stop("SAP write failed.");
      write(
        `${renderApply(
          {
            action,
            entries: applyResult.created,
            skipped: applyResult.skipped,
            remaining,
            hours: applyResult.createdHours,
          },
          { color: Boolean(process.stdout.isTTY) },
        )}\n\n`,
      );
      reportSapError(applyResult.error, ui);
      return EXIT_ERROR;
    }

    applySpinner.stop(`Created ${applyResult.created.length} entries.`);
    display = {
      action,
      entries: applyResult.created,
      skipped: applyResult.skipped,
      remaining,
      hours: applyResult.createdHours,
    };
  } else {
    display = {
      action,
      entries: plan.writes,
      skipped: plan.skipped,
      hours: totalHoursOf(plan.writes),
    };
  }

  write(`${renderApply(display, { color: Boolean(process.stdout.isTTY) })}\n\n`);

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

  ui.outro(
    action === "apply"
      ? "Applied the hours to SAP."
      : action === "semi-dry-run"
        ? display.entries.length > 0
          ? "Semi-dry run complete. Only the first day was written to SAP."
          : "Semi-dry run complete. Nothing was written to SAP."
        : "Dry run complete. Nothing was written to SAP.",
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
