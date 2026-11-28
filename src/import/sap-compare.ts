import pc from "picocolors";
import {
  loadConnectionConfig,
  loadImportEntryConfig,
  type ConnectionConfig,
  type Env,
} from "../config.ts";
import { enumerateDates } from "../date.ts";
import { obtainSessionCookie } from "../sap/browser.ts";
import { SapClient, type TimeEntry } from "../sap/client.ts";
import type { MonthRange } from "./month.ts";

export interface PlannedTotals {
  /** Hours the import would insert, as shown by the preview. */
  hours: string;
  entries: number;
}

export interface ComparisonTotals {
  recordedHours: string;
  recordedEntries: number;
  plannedHours: string;
  plannedEntries: number;
}

export interface SapComparison extends ComparisonTotals {
  /** Sorted calendar days, YYYY-MM-DD, that hold at least one SAP entry. */
  recordedDates: string[];
}

/** One authenticated SAP session shared by compare, apply, and reconcile. */
export interface SapMonthSession {
  client: SapClient;
  employeeId: string;
  profile: string;
  extraDataFields: Record<string, unknown>;
}

export interface SapCompareDependencies {
  obtainSessionCookie?: (config: ConnectionConfig) => Promise<string>;
  createClient?: (config: ConnectionConfig) => SapClient;
  readEntries?: (client: SapClient, employeeId: string, date: string) => Promise<TimeEntry[]>;
}

function recordedHoursOf(entry: TimeEntry): number {
  const raw = entry.TimeEntryDataFields?.CATSHOURS;
  const value =
    typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : Number.NaN;
  return Number.isFinite(value) ? value : 0;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Pairs SAP's recorded month with the hours the preview would insert. */
export function compareTotals(
  entries: ReadonlyArray<TimeEntry>,
  planned: PlannedTotals,
): ComparisonTotals {
  const recorded = entries.reduce((sum, entry) => sum + recordedHoursOf(entry), 0);
  return {
    recordedHours: String(round2(recorded)),
    recordedEntries: entries.length,
    plannedHours: planned.hours,
    plannedEntries: planned.entries,
  };
}

/** Adds the days that hold entries to the pure totals. */
export function comparisonFromEntries(
  byDate: ReadonlyMap<string, TimeEntry[]>,
  planned: PlannedTotals,
): SapComparison {
  const entries = [...byDate.values()].flat();
  const recordedDates = [...byDate.entries()]
    .filter(([, dayEntries]) => dayEntries.length > 0)
    .map(([date]) => date)
    .sort();

  return { ...compareTotals(entries, planned), recordedDates };
}

/**
 * Loads the connection and entry configuration and obtains the browser session
 * once. The returned session is reused for every SAP step of one import run.
 */
export async function openMonthSession(
  env: Env = process.env,
  deps: SapCompareDependencies = {},
): Promise<SapMonthSession> {
  const connection = loadConnectionConfig(env);
  const entry = loadImportEntryConfig(env);

  const cookie = await (deps.obtainSessionCookie ?? obtainSessionCookie)(connection);
  const createClient =
    deps.createClient ?? ((config: ConnectionConfig) => new SapClient(config));
  const client = createClient({ ...connection, sessionCookie: cookie });

  return {
    client,
    employeeId: entry.employeeId,
    profile: entry.profile,
    extraDataFields: entry.extraDataFields,
  };
}

/** Reads every day of the month and groups the entries by calendar day. */
export async function readMonthEntries(
  session: SapMonthSession,
  range: MonthRange,
  deps: SapCompareDependencies = {},
): Promise<Map<string, TimeEntry[]>> {
  const read =
    deps.readEntries ??
    ((target: SapClient, pernr: string, date: string) => target.readEntries(pernr, date));

  const byDate = new Map<string, TimeEntry[]>();
  for (const date of enumerateDates(range.from, range.to)) {
    byDate.set(date, await read(session.client, session.employeeId, date));
  }
  return byDate;
}

/** Authenticates once, then reads every day of the selected month. Read-only. */
export async function compareMonth(
  range: MonthRange,
  planned: PlannedTotals,
  env: Env = process.env,
  deps: SapCompareDependencies = {},
): Promise<SapComparison> {
  const session = await openMonthSession(env, deps);
  return comparisonFromEntries(await readMonthEntries(session, range, deps), planned);
}

/** Two plain lines; colors follow the same switch as the summary. */
export function renderComparison(
  comparison: SapComparison,
  options: { color?: boolean } = {},
): string {
  const colors = pc.createColors(options.color ?? Boolean(process.stdout.isTTY));
  const recordedWord = comparison.recordedEntries === 1 ? "entry" : "entries";
  const plannedWord = comparison.plannedEntries === 1 ? "entry" : "entries";

  return [
    `${colors.cyan("SAP recorded:")} ${colors.bold(`${comparison.recordedHours} h`)} across ` +
      `${comparison.recordedEntries} ${recordedWord}`,
    `${colors.bold("Import would insert:")} ${colors.bold(`${comparison.plannedHours} h`)} across ` +
      `${comparison.plannedEntries} ${plannedWord}`,
  ].join("\n");
}
