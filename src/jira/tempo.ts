import { parseCalendarDate } from "../date.ts";
import type { MonthRange } from "../import/month.ts";
import type { JiraConfig } from "./config.ts";
import type { RawRow, RowWarning, WorklogReadResult } from "./types.ts";

export type FetchLike = typeof fetch;

const MYSELF_PATH = "/rest/api/2/myself";
const SEARCH_PATH = "/rest/tempo-timesheets/4/worklogs/search";

export class JiraAuthError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(
      status === 401
        ? "Jira rejected JIRA_PAT with HTTP 401. Check that the personal access token is valid and has not expired."
        : "Jira refused JIRA_PAT with HTTP 403. Check that the token owner can read their Tempo Timesheets worklogs.",
    );
    this.name = "JiraAuthError";
    this.status = status;
  }
}

export class JiraRequestError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, body: string, message?: string) {
    super(message ?? `Jira request failed with HTTP ${status}`);
    this.name = "JiraRequestError";
    this.status = status;
    this.body = body;
  }
}

export class JiraTransportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JiraTransportError";
  }
}

interface JiraUser {
  key?: string;
  name?: string;
  displayName?: string;
}

/** The token owner as Jira describes them. */
export interface JiraIdentity {
  /** Value the Tempo search filters on. */
  workerKey: string;
  /** Jira-formatted name, empty when Jira returns none. */
  displayName: string;
}

/**
 * Takes the greeting name from Jira's `displayName`: the second
 * whitespace-separated part when there is one, otherwise the whole value.
 * `displayName` is formatted by the Jira instance's user-name format, so this
 * is a presentation rule, not a given-name lookup.
 */
export function greetingNameOf(displayName: string | undefined): string | null {
  const trimmed = (displayName ?? "").trim();
  if (trimmed === "") {
    return null;
  }
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return parts[1] ?? null;
  }
  return parts[0] ?? null;
}

interface TempoIssue {
  key?: string;
}

interface TempoWorklog {
  tempoWorklogId?: number;
  /** `yyyy-MM-dd HH:mm:ss.SSS`, wall clock, no timezone. */
  started?: string;
  timeSpentSeconds?: number;
  comment?: string;
  worker?: string;
  issue?: TempoIssue;
}

/** Marks a row as unusable; the caller turns it into a warning. */
class RowRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RowRejected";
  }
}

function authHeaders(config: JiraConfig): Record<string, string> {
  return {
    Authorization: `Bearer ${config.pat}`,
    Accept: "application/json",
  };
}

async function send(
  config: JiraConfig,
  path: string,
  init: RequestInit,
  fetchImpl: FetchLike,
): Promise<string> {
  let response: Response;
  try {
    response = await fetchImpl(`${config.host}${path}`, {
      ...init,
      headers: { ...authHeaders(config), ...(init.headers as Record<string, string> | undefined) },
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (error) {
    throw new JiraTransportError(
      `Could not reach ${config.host}: ${(error as Error).message}`,
    );
  }

  const body = await response.text();

  if (response.status === 401 || response.status === 403) {
    throw new JiraAuthError(response.status);
  }
  if (!response.ok) {
    throw new JiraRequestError(response.status, body, `Jira ${path} failed with HTTP ${response.status}`);
  }

  return body;
}

function parseJson(body: string, path: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new JiraRequestError(200, body, `Jira ${path} returned a body that is not JSON`);
  }
}

function identityOf(body: string): JiraIdentity {
  const user = parseJson(body, MYSELF_PATH) as JiraUser;
  const key = (user.key ?? user.name ?? "").trim();
  if (key === "") {
    throw new JiraRequestError(200, body, "Jira /rest/api/2/myself did not return a user key");
  }
  return { workerKey: key, displayName: (user.displayName ?? "").trim() };
}

function referenceOf(worklog: TempoWorklog, date: string, index: number): string {
  const key = (worklog.issue?.key ?? "").trim();
  if (key !== "") {
    return date === "" ? key : `${key} ${date}`;
  }
  if (worklog.tempoWorklogId !== undefined) {
    return `worklog ${worklog.tempoWorklogId}`;
  }
  return `worklog ${index + 1}`;
}

function toRow(worklog: TempoWorklog): RawRow {
  const issueKey = (worklog.issue?.key ?? "").trim();
  if (issueKey === "") {
    throw new RowRejected("Worklog has no issue key and was skipped.");
  }

  const date = (worklog.started ?? "").slice(0, 10);
  if (parseCalendarDate(date) === null) {
    throw new RowRejected(
      `Work date "${worklog.started ?? ""}" is not a real calendar date and the worklog was skipped.`,
    );
  }

  const seconds = worklog.timeSpentSeconds;
  if (seconds === undefined || !Number.isInteger(seconds) || seconds <= 0) {
    throw new RowRejected(
      `Duration "${String(seconds ?? "")}" is not a positive number of seconds and the worklog was skipped.`,
    );
  }

  const minutes = Math.round(seconds / 60);
  if (minutes === 0) {
    throw new RowRejected(
      `Duration of ${seconds} s rounds to zero minutes and the worklog was skipped.`,
    );
  }

  return {
    issueKey,
    description: (worklog.comment ?? "").trim(),
    workDate: date,
    minutes,
  };
}

/**
 * Reads the token owner's identity: one request, no writes. The caller keeps
 * the result so the month's worklogs can be read without a second lookup.
 */
export async function fetchIdentity(
  config: JiraConfig,
  fetchImpl: FetchLike = fetch,
): Promise<JiraIdentity> {
  const body = await send(config, MYSELF_PATH, { method: "GET" }, fetchImpl);
  return identityOf(body);
}

/**
 * Reads the month's worklogs for an identity already obtained from Jira: one
 * search per month. The request writes nothing.
 */
export async function fetchMonthWorklogs(
  range: MonthRange,
  config: JiraConfig,
  identity: JiraIdentity,
  fetchImpl: FetchLike = fetch,
): Promise<WorklogReadResult> {
  const body = await send(
    config,
    SEARCH_PATH,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ from: range.from, to: range.to, worker: [identity.workerKey] }),
    },
    fetchImpl,
  );

  const parsed = parseJson(body, SEARCH_PATH);
  if (!Array.isArray(parsed)) {
    throw new JiraRequestError(200, body, `Jira ${SEARCH_PATH} did not return a list of worklogs`);
  }

  const rows: RawRow[] = [];
  const warnings: RowWarning[] = [];

  parsed.forEach((value: unknown, index: number) => {
    const worklog = (value ?? {}) as TempoWorklog;
    const date = (worklog.started ?? "").slice(0, 10);
    const reference = referenceOf(worklog, date, index);

    let row: RawRow;
    try {
      row = toRow(worklog);
    } catch (error) {
      if (error instanceof RowRejected) {
        warnings.push({ reference, message: error.message });
        return;
      }
      throw error;
    }

    const seconds = worklog.timeSpentSeconds ?? 0;
    if (seconds % 60 !== 0) {
      warnings.push({
        reference,
        message: `Duration of ${seconds} s is not a whole minute and was rounded to ${row.minutes} minutes.`,
      });
    }

    rows.push(row);
  });

  return { rows, warnings };
}
