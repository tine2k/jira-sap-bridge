export interface RawRow {
  issueKey: string;
  /** Worklog comment; empty when the worklog has none. */
  description: string;
  /** Calendar day, YYYY-MM-DD. */
  workDate: string;
  minutes: number;
}

export interface RowWarning {
  /** Issue key and work date, identifying the affected worklog. */
  reference: string;
  message: string;
}

export interface WorklogReadResult {
  rows: RawRow[];
  warnings: RowWarning[];
}
