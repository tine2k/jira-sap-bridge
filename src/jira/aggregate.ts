import type { RawRow } from "./types.ts";

export const NOTE_MAX_LENGTH = 40;
const ELLIPSIS = "...";

export interface DayItem {
  issueKey: string;
  descriptions: string[];
}

export interface DayEntry {
  /** Calendar day, YYYY-MM-DD. */
  date: string;
  minutes: number;
  /** Decimal hours formatted for display and SAP, e.g. "7" or "1.5". */
  hours: string;
  entryCount: number;
  items: DayItem[];
  /** Full note for the preview, listing every issue key. */
  note: string;
  /** Note sent to SAP, capped at the `LTXA1` length limit. */
  sapNote: string;
}

export function formatHours(minutes: number): string {
  const hours = Math.round((minutes / 60) * 100) / 100;
  return String(hours);
}

function buildNote(items: DayItem[]): string {
  return items.map((item) => item.issueKey).join(", ");
}

/** The SAP `LTXA1` copy of the note, cut with `...` when it exceeds the limit. */
function capNote(note: string): string {
  if (note.length <= NOTE_MAX_LENGTH) {
    return note;
  }

  // A cut can land on the separator between two keys; trim it so the note does
  // not end with a dangling comma before the ellipsis.
  const prefix = note.slice(0, NOTE_MAX_LENGTH - ELLIPSIS.length).replace(/[\s,]+$/u, "");
  return `${prefix}${ELLIPSIS}`;
}

/**
 * Groups rows by calendar work date, sums minutes, then groups each day by
 * issue key. The note lists the day's issue keys joined with ", ".
 */
export function aggregateDays(rows: RawRow[]): DayEntry[] {
  const byDate = new Map<string, { minutes: number; entryCount: number; keys: Map<string, string[]> }>();

  for (const row of rows) {
    let day = byDate.get(row.workDate);
    if (day === undefined) {
      day = { minutes: 0, entryCount: 0, keys: new Map() };
      byDate.set(row.workDate, day);
    }

    day.minutes += row.minutes;
    day.entryCount += 1;

    const description = row.description.trim();
    const descriptions = day.keys.get(row.issueKey);
    if (descriptions === undefined) {
      day.keys.set(row.issueKey, description.length > 0 ? [description] : []);
    } else if (description.length > 0) {
      descriptions.push(description);
    }
  }

  return [...byDate.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, day]) => {
      const items: DayItem[] = [...day.keys.entries()].map(([issueKey, descriptions]) => ({
        issueKey,
        descriptions,
      }));
      const note = buildNote(items);

      return {
        date,
        minutes: day.minutes,
        hours: formatHours(day.minutes),
        entryCount: day.entryCount,
        items,
        note,
        sapNote: capNote(note),
      };
    });
}
