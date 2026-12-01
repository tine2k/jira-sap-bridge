import pc from "picocolors";
import type { DayEntry } from "../jira/aggregate.ts";
import { formatHours } from "../jira/aggregate.ts";
import { formatDayLabel } from "../jira/preview.ts";
import { buildEntryPayload, buildSubmitPayload, type Assignment } from "../sap/entry.ts";
import type { BatchOperationResult, TimeEntry } from "../sap/client.ts";
import type { MonthRange } from "./month.ts";
import {
  comparisonFromEntries,
  readMonthEntries,
  recordedHoursOf,
  type PlannedTotals,
  type SapCompareDependencies,
  type SapMonthSession,
} from "./sap-compare.ts";

export const MAX_DAY_MINUTES = 24 * 60;

export interface ApplyPlan {
  /** Preview days that have no SAP entry and may be written. */
  writes: DayEntry[];
  /** Preview days that already have at least one SAP entry. */
  skipped: DayEntry[];
  /** Preview days that cannot be stored as one SAP entry. */
  invalid: DayEntry[];
}

export interface SemiDryPlan {
  /** The plan limited to the first writable day. */
  plan: ApplyPlan;
  /** Writable days beyond the first, left untouched. */
  remaining: DayEntry[];
}

export class InvalidDayError extends Error {
  readonly days: DayEntry[];

  constructor(days: DayEntry[]) {
    super(`Days above 24 h cannot be stored as one SAP entry: ${days.map((day) => day.date).join(", ")}`);
    this.name = "InvalidDayError";
    this.days = days;
  }
}

export interface ApplyResult {
  created: DayEntry[];
  skipped: DayEntry[];
  createdHours: string;
  /** Saved days that SAP did not return a counter for; they cannot be submitted. */
  withoutCounter: DayEntry[];
  /** Saved entry date -> SAP Counter, for the submit step. */
  counters: Record<string, string>;
  /** Set when the save batch was rejected; no day was saved. */
  error?: unknown;
}

/** One entry the submit step can release. */
export interface SubmitTarget {
  counter: string;
  date: string;
  hours: string;
  minutes: number;
  source: "saved" | "existing";
  /** Present for pre-existing entries read from SAP. */
  profile?: string;
  employeeId?: string;
}

export interface SubmitResult {
  submitted: SubmitTarget[];
  /** Set when the submit batch was rejected; none was submitted. */
  error?: unknown;
}

export interface Reconciliation {
  sapHours: string;
  previewHours: string;
  /** SAP total minus the preview total, rounded to two decimals. */
  difference: string;
  matches: boolean;
  /** Status-10 entries still in the selected month. */
  unsubmittedEntries: number;
  unsubmittedHours: string;
}

export interface ApplyDisplay {
  action: "save" | "semi-dry-run" | "dry-run";
  entries: DayEntry[];
  skipped: DayEntry[];
  /** Eligible days a semi-dry run left unwritten. */
  remaining?: DayEntry[];
  /** Saved days without a counter, which cannot be submitted. */
  withoutCounter?: DayEntry[];
  hours: string;
}

export function statusOf(entry: TimeEntry): string {
  return entry.Status === null || entry.Status === undefined ? "" : String(entry.Status).trim();
}

function counterOf(entry: TimeEntry): string | undefined {
  const raw = entry.Counter;
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined;
}

function counterOfResult(result: BatchOperationResult | undefined): string | undefined {
  const data = result?.data as
    | { d?: { Counter?: unknown; results?: Array<{ Counter?: unknown }> } }
    | undefined;
  const raw = data?.d?.Counter ?? data?.d?.results?.[0]?.Counter;
  return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : undefined;
}

/** Turns the initial month read into submit targets for status-10 entries. */
export function unsubmittedTargets(
  byDate: ReadonlyMap<string, ReadonlyArray<TimeEntry>>,
): SubmitTarget[] {
  const targets: SubmitTarget[] = [];
  for (const [date, entries] of byDate) {
    for (const entry of entries) {
      if (statusOf(entry) !== "10") {
        continue;
      }
      const counter = counterOf(entry);
      if (counter === undefined) {
        continue;
      }
      const minutes = Math.round(recordedHoursOf(entry) * 60);
      const profile = typeof entry.DataEntryProfile === "string" && entry.DataEntryProfile.trim() !== ""
        ? entry.DataEntryProfile.trim()
        : undefined;
      const employeeId = typeof entry.Pernr === "string" && entry.Pernr.trim() !== ""
        ? entry.Pernr.trim()
        : undefined;
      targets.push({
        counter,
        date,
        hours: formatHours(minutes),
        minutes,
        source: "existing",
        ...(profile !== undefined ? { profile } : {}),
        ...(employeeId !== undefined ? { employeeId } : {}),
      });
    }
  }
  return targets;
}

/** Turns the entries saved by this run into submit targets. */
export function savedTargets(
  created: ReadonlyArray<DayEntry>,
  counters: Readonly<Record<string, string>>,
): SubmitTarget[] {
  const targets: SubmitTarget[] = [];
  for (const day of created) {
    const counter = counters[day.date];
    if (counter !== undefined) {
      targets.push({
        counter,
        date: day.date,
        hours: day.hours,
        minutes: day.minutes,
        source: "saved",
      });
    }
  }
  return targets;
}

/** Merges target lists in order, keeping the first entry per SAP Counter. */
export function mergeTargets(
  first: ReadonlyArray<SubmitTarget>,
  second: ReadonlyArray<SubmitTarget>,
): SubmitTarget[] {
  const seen = new Set<string>();
  const merged: SubmitTarget[] = [];
  for (const target of [...first, ...second]) {
    if (seen.has(target.counter)) {
      continue;
    }
    seen.add(target.counter);
    merged.push(target);
  }
  return merged;
}

export function totalTargetHours(targets: ReadonlyArray<SubmitTarget>): string {
  return formatHours(targets.reduce((sum, target) => sum + target.minutes, 0));
}


function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Sums a day list into the display form, e.g. "16" or "1.5". */
export function totalHoursOf(days: ReadonlyArray<DayEntry>): string {
  return formatHours(days.reduce((sum, day) => sum + day.minutes, 0));
}

/**
 * Splits the preview days into writable, already-recorded, and over-limit
 * days. The caller aborts before writing when `invalid` is not empty.
 */
export function planApply(
  days: ReadonlyArray<DayEntry>,
  recordedDates: Iterable<string>,
): ApplyPlan {
  const recorded = new Set(recordedDates);
  const plan: ApplyPlan = { writes: [], skipped: [], invalid: [] };

  for (const day of days) {
    if (day.minutes > MAX_DAY_MINUTES) {
      plan.invalid.push(day);
    } else if (recorded.has(day.date)) {
      plan.skipped.push(day);
    } else {
      plan.writes.push(day);
    }
  }

  return plan;
}

/**
 * Limits an apply plan to its first writable day so a semi-dry run creates one
 * entry. Skipped and invalid days are preserved, and the writable days beyond
 * the first are returned for the report.
 */
export function semiDryPlan(plan: ApplyPlan): SemiDryPlan {
  return {
    plan: { ...plan, writes: plan.writes.slice(0, 1) },
    remaining: plan.writes.slice(1),
  };
}

/**
 * Creates one entry per writable day in date order and stops at the first
 * rejection. Never updates or deletes an entry.
 */
export async function applyPlan(
  session: SapMonthSession,
  plan: ApplyPlan,
  assignment: Assignment,
): Promise<ApplyResult> {
  if (plan.invalid.length > 0) {
    throw new InvalidDayError(plan.invalid);
  }

  if (plan.writes.length === 0) {
    return { created: [], skipped: plan.skipped, createdHours: "0", withoutCounter: [], counters: {} };
  }

  const payloads = plan.writes.map((day) =>
    buildEntryPayload({
      employeeId: session.employeeId,
      entryDate: day.date,
      entryHours: day.hours,
      profile: session.profile,
      note: day.sapNote,
      assignment,
    }),
  );

  let results: BatchOperationResult[];
  try {
    results = await session.client.addEntries(payloads);
  } catch (error) {
    return {
      created: [],
      skipped: plan.skipped,
      createdHours: "0",
      withoutCounter: [],
      counters: {},
      error,
    };
  }

  const counters: Record<string, string> = {};
  const byContentId = new Map(
    results.flatMap((result) =>
      result.contentId === undefined ? [] : [[result.contentId, result] as const],
    ),
  );
  plan.writes.forEach((day, index) => {
    const result = byContentId.get(String(index + 1)) ?? results[index];
    const counter = counterOfResult(result);
    if (counter !== undefined) {
      counters[day.date] = counter;
    }
  });

  // A successful changeset normally returns every key. Re-read only the days
  // whose key is missing, so those days can still be submitted later.
  for (const day of plan.writes) {
    if (counters[day.date] !== undefined) {
      continue;
    }
    try {
      const entries = await session.client.readEntries(day.date);
      const match = entries.find(
        (entry) => statusOf(entry) === "10" && counterOf(entry) !== undefined,
      );
      const counter = match === undefined ? undefined : counterOf(match);
      if (counter !== undefined) {
        counters[day.date] = counter;
      }
    } catch {
      // The day stays saved; without a counter it cannot be submitted.
    }
  }

  return {
    created: [...plan.writes],
    skipped: plan.skipped,
    createdHours: totalHoursOf(plan.writes),
    withoutCounter: plan.writes.filter((day) => counters[day.date] === undefined),
    counters,
  };
}

/** Releases the selected entries in one atomic batch. */
export async function submitTargets(
  session: SapMonthSession,
  targets: ReadonlyArray<SubmitTarget>,
): Promise<SubmitResult> {
  if (targets.length === 0) {
    return { submitted: [] };
  }

  const payloads = targets.map((target) =>
    buildSubmitPayload({
      counter: target.counter,
      employeeId: target.employeeId ?? session.employeeId,
      entryDate: target.date,
      profile: target.profile ?? session.profile,
    }),
  );

  try {
    await session.client.submitEntries(payloads);
    return { submitted: [...targets] };
  } catch (error) {
    return { submitted: [], error };
  }
}

/** Re-reads the month and compares the recorded total with the preview total. */
export async function reconcileMonth(
  session: SapMonthSession,
  range: MonthRange,
  planned: PlannedTotals,
  deps: SapCompareDependencies = {},
): Promise<Reconciliation> {
  const { byDate } = await readMonthEntries(session, range, deps);
  const comparison = comparisonFromEntries(byDate);
  const difference = round2(Number(comparison.recordedHours) - Number(planned.hours));
  const unsubmitted = [...byDate.values()].flat().filter((entry) => statusOf(entry) === "10");
  const unsubmittedMinutes = unsubmitted.reduce(
    (sum, entry) => sum + Math.round(recordedHoursOf(entry) * 60),
    0,
  );

  return {
    sapHours: comparison.recordedHours,
    previewHours: planned.hours,
    difference: String(difference),
    matches: difference === 0,
    unsubmittedEntries: unsubmitted.length,
    unsubmittedHours: formatHours(unsubmittedMinutes),
  };
}

/** Compact save/dry-run block with the saved or planned days. */
export function renderApply(
  display: ApplyDisplay,
  options: { color?: boolean } = {},
): string {
  const colors = pc.createColors(options.color ?? Boolean(process.stdout.isTTY));
  const lines: string[] = [];
  const dayWord = display.entries.length === 1 ? "day" : "days";

  if (display.action === "dry-run") {
    lines.push(colors.yellow("Dry run: nothing was saved to SAP."));
  } else if (display.action === "semi-dry-run") {
    lines.push(
      colors.yellow(
        display.entries.length > 0
          ? "Semi-dry run: only the first day was saved."
          : "Semi-dry run: nothing was saved to SAP.",
      ),
    );
  }

  if (display.entries.length === 0) {
    lines.push(colors.dim("No days to save."));
  } else {
    const heading = display.action === "dry-run" ? "Would save" : "Saved";
    lines.push(
      `${colors.bold(`${heading} ${display.entries.length} ${dayWord}`)} \u00B7 ` +
        `${colors.bold(`${display.hours} h`)}`,
    );
    for (const day of display.entries) {
      lines.push(`  ${formatDayLabel(day.date)} \u00B7 ${day.hours} h`);
    }
  }

  if (display.withoutCounter !== undefined && display.withoutCounter.length > 0) {
    const missingWord = display.withoutCounter.length === 1 ? "day" : "days";
    lines.push(
      `${colors.yellow(
        `Cannot submit ${display.withoutCounter.length} ${missingWord} without an SAP counter`,
      )} \u00B7 ` +
        `${colors.bold(`${totalHoursOf(display.withoutCounter)} h`)}`,
    );
    for (const day of display.withoutCounter) {
      lines.push(`  ${formatDayLabel(day.date)} \u00B7 ${day.hours} h`);
    }
  }

  if (display.skipped.length > 0) {
    const dayWord = display.skipped.length === 1 ? "day" : "days";
    lines.push(
      `${colors.bold(`Skipped ${display.skipped.length} ${dayWord} already recorded in SAP`)} \u00B7 ` +
        `${colors.bold(`${totalHoursOf(display.skipped)} h`)}`,
    );
    for (const day of display.skipped) {
      lines.push(`  ${formatDayLabel(day.date)} \u00B7 ${day.hours} h`);
    }
  }

  if (display.remaining !== undefined && display.remaining.length > 0) {
    const dayWord = display.remaining.length === 1 ? "day" : "days";
    lines.push(
      `${colors.bold(`Not saved ${display.remaining.length} ${dayWord}`)} \u00B7 ` +
        `${colors.bold(`${totalHoursOf(display.remaining)} h`)}`,
    );
    for (const day of display.remaining) {
      lines.push(`  ${formatDayLabel(day.date)} \u00B7 ${day.hours} h`);
    }
  }

  return lines.join("\n");
}

/** One line for a completed submit batch. */
export function renderSubmit(
  result: SubmitResult,
  options: { color?: boolean } = {},
): string | null {
  if (result.submitted.length === 0) {
    return null;
  }

  const colors = pc.createColors(options.color ?? Boolean(process.stdout.isTTY));
  const dayWord = result.submitted.length === 1 ? "day" : "days";
  return `${colors.green("Submitted")} ${colors.bold(`${result.submitted.length} ${dayWord}`)} \u00B7 ` +
    `${colors.bold(`${totalTargetHours(result.submitted)} h`)}`;
}

/** Warning shown when status-10 entries remain in the selected month. */
export function renderUnsubmitted(
  reconciliation: Pick<Reconciliation, "unsubmittedEntries" | "unsubmittedHours">,
  options: { color?: boolean } = {},
): string | null {
  if (reconciliation.unsubmittedEntries === 0) {
    return null;
  }

  const colors = pc.createColors(options.color ?? Boolean(process.stdout.isTTY));
  const dayWord = reconciliation.unsubmittedEntries === 1 ? "day" : "days";
  return `${colors.yellow("Still saved, not submitted:")} ` +
    `${colors.bold(`${reconciliation.unsubmittedEntries} ${dayWord} · ${reconciliation.unsubmittedHours} h`)}`;
}

/** SAP total versus preview total, with the match state. */
export function renderReconciliation(
  reconciliation: Reconciliation,
  options: { color?: boolean } = {},
): string {
  const colors = pc.createColors(options.color ?? Boolean(process.stdout.isTTY));
  const lines = [
    `${colors.cyan("SAP total:")} ${colors.bold(`${reconciliation.sapHours} h`)}`,
    `${colors.cyan("Preview total:")} ${colors.bold(`${reconciliation.previewHours} h`)}`,
  ];

  if (reconciliation.matches) {
    lines.push(colors.green("Totals match."));
  } else {
    const difference = Math.abs(Number(reconciliation.difference));
    lines.push(
      `${colors.yellow("Difference:")} ${colors.yellow(`${reconciliation.difference} h`)}`,
    );
    lines.push(colors.yellow(`Totals differ by ${difference} h.`));
  }

  return lines.join("\n");
}
