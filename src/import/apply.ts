import pc from "picocolors";
import type { DayEntry } from "../jira/aggregate.ts";
import { formatHours } from "../jira/aggregate.ts";
import { formatDayLabel } from "../jira/preview.ts";
import { buildEntryPayload, type Assignment } from "../sap/entry.ts";
import type { MonthRange } from "./month.ts";
import {
  comparisonFromEntries,
  readMonthEntries,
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
  /** Set when a create request failed; later entries were not attempted. */
  error?: unknown;
}

export interface Reconciliation {
  sapHours: string;
  previewHours: string;
  /** SAP total minus the preview total, rounded to two decimals. */
  difference: string;
  matches: boolean;
}

export interface ApplyDisplay {
  action: "apply" | "semi-dry-run" | "dry-run";
  entries: DayEntry[];
  skipped: DayEntry[];
  /** Eligible days a semi-dry run left unwritten. */
  remaining?: DayEntry[];
  hours: string;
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

  const created: DayEntry[] = [];
  let minutes = 0;

  for (const day of plan.writes) {
    const payload = buildEntryPayload({
      employeeId: session.employeeId,
      entryDate: day.date,
      entryHours: day.hours,
      profile: session.profile,
      note: day.sapNote,
      assignment,
    });

    try {
      await session.client.addEntry(payload);
    } catch (error) {
      return {
        created,
        skipped: plan.skipped,
        createdHours: formatHours(minutes),
        error,
      };
    }

    created.push(day);
    minutes += day.minutes;
  }

  return { created, skipped: plan.skipped, createdHours: formatHours(minutes) };
}

/** Re-reads the month and compares the recorded total with the preview total. */
export async function reconcileMonth(
  session: SapMonthSession,
  range: MonthRange,
  planned: PlannedTotals,
  deps: SapCompareDependencies = {},
): Promise<Reconciliation> {
  const { byDate } = await readMonthEntries(session, range, deps);
  const comparison = comparisonFromEntries(byDate, planned);
  const difference = round2(Number(comparison.recordedHours) - Number(planned.hours));

  return {
    sapHours: comparison.recordedHours,
    previewHours: planned.hours,
    difference: String(difference),
    matches: difference === 0,
  };
}

/** Compact apply/dry-run block with the written or planned days. */
export function renderApply(
  display: ApplyDisplay,
  options: { color?: boolean } = {},
): string {
  const colors = pc.createColors(options.color ?? Boolean(process.stdout.isTTY));
  const lines: string[] = [];
  const entryWord = display.entries.length === 1 ? "entry" : "entries";

  if (display.action === "dry-run") {
    lines.push(colors.yellow("Dry run: nothing was written to SAP."));
  } else if (display.action === "semi-dry-run") {
    lines.push(
      colors.yellow(
        display.entries.length > 0
          ? "Semi-dry run: only the first day was written."
          : "Semi-dry run: nothing was written to SAP.",
      ),
    );
  }

  if (display.entries.length === 0) {
    lines.push(colors.dim("No entries to create."));
  } else {
    const heading = display.action === "dry-run" ? "Would create" : "Created";
    lines.push(
      `${colors.bold(`${heading} ${display.entries.length} ${entryWord}`)} \u00B7 ` +
        `${colors.bold(`${display.hours} h`)}`,
    );
    for (const day of display.entries) {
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
      `${colors.bold(`Not written ${display.remaining.length} ${dayWord}`)} \u00B7 ` +
        `${colors.bold(`${totalHoursOf(display.remaining)} h`)}`,
    );
    for (const day of display.remaining) {
      lines.push(`  ${formatDayLabel(day.date)} \u00B7 ${day.hours} h`);
    }
  }

  return lines.join("\n");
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
