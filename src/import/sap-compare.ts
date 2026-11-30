import pc from "picocolors";
import {
  loadConnectionConfig,
  loadImportEntryConfig,
  type ConnectionConfig,
  type Env,
} from "../config.ts";
import { enumerateDates } from "../date.ts";
import { obtainSessionCookie } from "../sap/browser.ts";
import { SapClient, SapRequestError, type TimeEntry, type WorkListItem } from "../sap/client.ts";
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

/** One authenticated SAP session before the employee is known. */
export interface SapSession {
  client: SapClient;
  profile: string;
}

/** One authenticated SAP session with the discovered employee. */
export interface SapMonthSession extends SapSession {
  employeeId: string;
}

export interface SapCompareDependencies {
  obtainSessionCookie?: (config: ConnectionConfig) => Promise<string>;
  createClient?: (config: ConnectionConfig) => SapClient;
  readEntries?: (client: SapClient, date: string) => Promise<TimeEntry[]>;
  readEntriesSince?: (client: SapClient, date: string) => Promise<TimeEntry[]>;
  discoverEmployee?: (client: SapClient, range: MonthRange) => Promise<string | undefined>;
  readWorkList?: (client: SapClient, employeeId: string) => Promise<WorkListItem[]>;
}

export class SapEmployeeError extends Error {
  constructor() {
    super(
      "Could not determine the SAP personnel number: SAP holds no time entry for this login. " +
        "Record one entry in SAP once, then retry.",
    );
    this.name = "SapEmployeeError";
  }
}

export class SapAssignmentError extends Error {
  constructor() {
    super("SAP returned no task assignment for this employee. Nothing was saved.");
    this.name = "SapAssignmentError";
  }
}

/** Months of history searched when the selected month has no SAP entry. */
export const EMPLOYEE_LOOKBACK_MONTHS = 60;

export function recordedHoursOf(entry: TimeEntry): number {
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

function pernrFrom(entries: ReadonlyArray<TimeEntry>): string | undefined {
  for (const entry of entries) {
    const raw = entry.Pernr;
    if (typeof raw === "string" && raw.trim() !== "") {
      return raw.trim();
    }
  }
  return undefined;
}

function monthBefore(from: string, offset: number): { year: number; month: number } {
  const [yearText = "", monthText = ""] = from.split("-");
  const total = Number(yearText) * 12 + (Number(monthText) - 1) - offset;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

function monthStart({ year, month }: { year: number; month: number }): string {
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

function monthEnd({ year, month }: { year: number; month: number }): string {
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Finds the authenticated employee's personnel number when the selected month
 * has no entries. Two ranges are used because the service requires a WorkDate
 * filter; the day scan is the fallback when the range form is rejected.
 */
export async function discoverEmployee(
  client: SapClient,
  range: MonthRange,
): Promise<string | undefined> {
  let rangeRejected = false;
  try {
    const rows = await client.readEntriesSince(monthStart(monthBefore(range.from, EMPLOYEE_LOOKBACK_MONTHS)));
    const found = pernrFrom(rows);
    if (found !== undefined) {
      return found;
    }
  } catch (error) {
    if (!(error instanceof SapRequestError)) {
      throw error;
    }
    rangeRejected = true;
  }

  if (!rangeRejected) {
    return undefined;
  }

  for (let offset = 1; offset <= EMPLOYEE_LOOKBACK_MONTHS; offset += 1) {
    const rows = await client.readEntries(monthEnd(monthBefore(range.from, offset)));
    const found = pernrFrom(rows);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

export interface MonthEntries {
  byDate: Map<string, TimeEntry[]>;
  /** Empty when the month and the lookback hold no entry. */
  employeeId: string;
}

/**
 * Loads the connection and entry configuration and obtains the browser session
 * once. The returned session is reused for every SAP step of one import run.
 */
export async function openMonthSession(
  env: Env = process.env,
  deps: SapCompareDependencies = {},
): Promise<SapSession> {
  const connection = loadConnectionConfig(env);
  const entry = loadImportEntryConfig(env);

  const cookie = await (deps.obtainSessionCookie ?? obtainSessionCookie)(connection);
  const createClient =
    deps.createClient ?? ((config: ConnectionConfig) => new SapClient(config));
  const client = createClient({ ...connection, sessionCookie: cookie });

  return { client, profile: entry.profile };
}

/** Reads every day of the month and discovers the employee from the result. */
export async function readMonthEntries(
  session: SapSession,
  range: MonthRange,
  deps: SapCompareDependencies = {},
): Promise<MonthEntries> {
  const read =
    deps.readEntries ?? ((client: SapClient, date: string) => client.readEntries(date));

  const byDate = new Map<string, TimeEntry[]>();
  let employeeId = "";

  for (const date of enumerateDates(range.from, range.to)) {
    const day = await read(session.client, date);
    byDate.set(date, day);
    if (employeeId === "") {
      employeeId = pernrFrom(day) ?? "";
    }
  }

  if (employeeId === "") {
    const discover = deps.discoverEmployee ?? discoverEmployee;
    employeeId = (await discover(session.client, range)) ?? "";
  }

  return { byDate, employeeId };
}

/** Authenticates once, then reads every day of the selected month. Read-only. */
export async function compareMonth(
  range: MonthRange,
  planned: PlannedTotals,
  env: Env = process.env,
  deps: SapCompareDependencies = {},
): Promise<SapComparison> {
  const session = await openMonthSession(env, deps);
  const { byDate } = await readMonthEntries(session, range, deps);
  return comparisonFromEntries(byDate, planned);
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
