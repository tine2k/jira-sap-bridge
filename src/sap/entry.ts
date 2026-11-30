import { formatEntryDate } from "../date.ts";

/**
 * Payload shape used by the Fiori time sheet (HCM_CATS_MANAG_V1).
 * The date and operation live on the root; accounting fields are nested.
 */
export const ENTRY_PROPERTIES = {
  employeeId: "Pernr",
  operation: "TimeEntryOperation",
  profile: "DataEntryProfile",
  entryDate: "WorkDate",
  release: "ReleaseTimeEntry",
  dataFields: "TimeEntryDataFields",
} as const;

export const DATA_FIELD_PROPERTIES = {
  hours: "CATSHOURS",
  note: "LTXA1",
} as const;

/** Accounting fields carried by a work-list task. */
export const ASSIGNMENT_FIELDS = ["SEBELP", "SEBELN", "RPROJ", "POSID"] as const;

export type AssignmentField = (typeof ASSIGNMENT_FIELDS)[number];

export type Assignment = Partial<Record<AssignmentField, string>>;

/** Keeps the non-empty accounting fields of a work-list task. */
export function assignmentOf(fields: Record<string, unknown> | undefined): Assignment {
  const assignment: Assignment = {};
  for (const name of ASSIGNMENT_FIELDS) {
    const raw = fields?.[name];
    if (typeof raw === "string" && raw.trim() !== "") {
      assignment[name] = raw.trim();
    }
  }
  return assignment;
}

export interface EntryInput {
  employeeId: string;
  entryDate: string;
  entryHours: string;
  profile: string;
  note: string;
  assignment: Assignment;
}

export function buildEntryPayload(config: EntryInput): Record<string, unknown> {
  return {
    [ENTRY_PROPERTIES.operation]: "C",
    [ENTRY_PROPERTIES.profile]: config.profile,
    [ENTRY_PROPERTIES.employeeId]: config.employeeId,
    [ENTRY_PROPERTIES.entryDate]: formatEntryDate(config.entryDate),
    [ENTRY_PROPERTIES.dataFields]: {
      BEMOT: "",
      [DATA_FIELD_PROPERTIES.hours]: config.entryHours,
      [DATA_FIELD_PROPERTIES.note]: config.note,
      WTART: "REM",
      OVERTIMECAT: "",
      ...config.assignment,
    },
    [ENTRY_PROPERTIES.release]: " ",
  };
}

export const ENTRY_COUNTER = "Counter";

export interface SubmitInput {
  counter: string;
  employeeId: string;
  entryDate: string;
  profile: string;
}

/**
 * Minimal update that releases an existing entry for approval. The record is
 * identified by its counter; the hours and accounting fields stay as stored.
 */
export function buildSubmitPayload(config: SubmitInput): Record<string, unknown> {
  return {
    [ENTRY_PROPERTIES.operation]: "U",
    [ENTRY_PROPERTIES.profile]: config.profile,
    [ENTRY_PROPERTIES.employeeId]: config.employeeId,
    [ENTRY_PROPERTIES.entryDate]: formatEntryDate(config.entryDate),
    [ENTRY_COUNTER]: config.counter,
    [ENTRY_PROPERTIES.release]: "X",
  };
}
