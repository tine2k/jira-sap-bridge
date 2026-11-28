import { parseCalendarDate } from "../date.ts";
import { aggregateDays, type DayEntry } from "./aggregate.ts";
import type { RawRow, RowWarning } from "./types.ts";
import type { MonthRange } from "../import/month.ts";

export type PreviewWarningKind =
  | "row"
  | "weekend"
  | "long-day"
  | "invalid-day"
  | "truncated-note";

export interface PreviewWarning {
  kind: PreviewWarningKind;
  message: string;
  /** Calendar day the warning belongs to, when applicable. */
  date?: string;
}

export interface Preview {
  range: MonthRange;
  days: DayEntry[];
  totalMinutes: number;
  totalHours: string;
  entryCount: number;
  warnings: PreviewWarning[];
}

export interface PreviewInput {
  range: MonthRange;
  rows: RawRow[];
  rowWarnings?: RowWarning[];
}

export const LONG_DAY_MINUTES = 12 * 60;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function weekdayIndex(date: string): number | null {
  const parsed = parseCalendarDate(date);
  if (parsed === null) {
    return null;
  }
  return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.day)).getUTCDay();
}

export function isWeekend(date: string): boolean {
  const day = weekdayIndex(date);
  return day === 0 || day === 6;
}

/** `2026-11-02` -> `Mon 02 Nov`. */
export function formatDayLabel(date: string): string {
  const parsed = parseCalendarDate(date);
  if (parsed === null) {
    return date;
  }
  const weekday = WEEKDAYS[weekdayIndex(date) ?? 0] ?? "";
  const month = MONTHS[parsed.month - 1] ?? "";
  return `${weekday} ${String(parsed.day).padStart(2, "0")} ${month.slice(0, 3)}`;
}

/** `{ year: 2026, month: 11 }` -> `November 2026`. */
export function formatMonthLabel(range: { year: number; month: number }): string {
  return `${MONTHS[range.month - 1] ?? "Month"} ${range.year}`;
}

function formatHoursFromMinutes(minutes: number): string {
  return String(Math.round((minutes / 60) * 100) / 100);
}

/**
 * Builds the reviewable preview. Everything that looks unusual is surfaced
 * instead of silently corrected.
 */
export function buildPreview(input: PreviewInput): Preview {
  const { range, rows, rowWarnings = [] } = input;
  const warnings: PreviewWarning[] = rowWarnings.map((warning) => ({
    kind: "row",
    message: `${warning.reference}: ${warning.message}`,
  }));

  const days = aggregateDays(rows);
  let totalMinutes = 0;
  for (const row of rows) {
    totalMinutes += row.minutes;
  }

  for (const day of days) {
    if (isWeekend(day.date)) {
      warnings.push({
        kind: "weekend",
        date: day.date,
        message: `${formatDayLabel(day.date)} (${day.date}) is a weekend entry.`,
      });
    }
    if (day.minutes > 24 * 60) {
      warnings.push({
        kind: "invalid-day",
        date: day.date,
        message: `${day.date} totals ${day.hours} h, which exceeds 24 h and cannot be a single SAP entry.`,
      });
    } else if (day.minutes > LONG_DAY_MINUTES) {
      warnings.push({
        kind: "long-day",
        date: day.date,
        message: `${day.date} totals ${day.hours} h, above a normal ${formatHoursFromMinutes(LONG_DAY_MINUTES)} h day.`,
      });
    }
    if (day.truncatedKeys.length > 0) {
      warnings.push({
        kind: "truncated-note",
        date: day.date,
        message: `${day.date} note was truncated; omitted issue keys: ${day.truncatedKeys.join(", ")}.`,
      });
    }
  }

  return {
    range,
    days,
    totalMinutes,
    totalHours: formatHoursFromMinutes(totalMinutes),
    entryCount: rows.length,
    warnings,
  };
}
