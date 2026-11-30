import { randomUUID } from "node:crypto";
import type { ConnectionConfig } from "../config.ts";

const ENTITY_SET = "TimeEntryCollection";
const WORK_LIST_SET = "WorkListCollection";
const BATCH_PATH = "$batch";

export type FetchLike = typeof fetch;

export class SapRequestError extends Error {
  readonly status: number;
  readonly body: string;

  constructor(status: number, body: string, message?: string) {
    super(message ?? `SAP request failed with HTTP ${status}`);
    this.name = "SapRequestError";
    this.status = status;
    this.body = body;
  }
}

export class SapBatchError extends SapRequestError {
  readonly results: BatchOperationResult[];

  constructor(status: number, body: string, results: BatchOperationResult[]) {
    super(status, body, `SAP batch operation failed with HTTP ${status}`);
    this.name = "SapBatchError";
    this.results = results;
  }
}

export class SapTransportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SapTransportError";
  }
}

export interface BatchOperationResult {
  contentId?: string;
  status: number;
  body: string;
  data?: unknown;
}

export interface BatchBoundaries {
  batch: string;
  changeset: string;
}

export interface AddResult {
  status: number;
  data: unknown;
}

export interface TimeEntry {
  Counter?: string;
  WorkDate?: string | null;
  Status?: string | null;
  TimeEntryDataFields?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface WorkListItem {
  Pernr?: string;
  WorkListID?: string;
  TaskGroupTitle?: string;
  Attribute1?: string;
  Attribute2?: string;
  TimeEntryDataFields?: Record<string, unknown>;
  [key: string]: unknown;
}

export class SapClient {
  private readonly config: ConnectionConfig;
  private readonly fetchImpl: FetchLike;

  constructor(config: ConnectionConfig, fetchImpl: FetchLike = fetch) {
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  private get baseUrl(): string {
    return `${this.config.host}${this.config.servicePath}`;
  }

  private url(relative: string): string {
    return new URL(relative, this.baseUrl).toString();
  }

  private cookieHeader(): string {
    if (this.config.sessionCookie === undefined || this.config.sessionCookie === "") {
      throw new SapTransportError("No SAP session. Complete the browser login first.");
    }
    return this.config.sessionCookie;
  }

  /** Creates exactly one time entry. */
  async addEntry(payload: Record<string, unknown>): Promise<AddResult> {
    const headers: Record<string, string> = {
      Cookie: this.cookieHeader(),
      "Content-Type": "application/json",
      Accept: "application/json",
      DataServiceVersion: "2.0",
      MaxDataServiceVersion: "2.0",
      "X-Requested-With": "XMLHttpRequest",
    };

    let response = await this.post(payload, headers);
    const csrfRequirement = response.headers.get("x-csrf-token");

    if (response.status === 403 && csrfRequirement !== null) {
      const fetched = await this.fetchCsrfToken();
      const retryHeaders = {
        ...headers,
        "x-csrf-token": fetched.token,
        ...(fetched.cookie !== undefined ? { Cookie: `${headers.Cookie}; ${fetched.cookie}` } : {}),
      };
      response = await this.post(payload, retryHeaders);
    }

    const raw = await response.text();
    if (!response.ok) {
      throw this.toRequestError(response, raw);
    }

    try {
      return { status: response.status, data: JSON.parse(raw) as unknown };
    } catch {
      throw new SapRequestError(
        response.status,
        raw,
        `SAP returned HTTP ${response.status} but the response could not be parsed as JSON`,
      );
    }
  }

  /** Creates every payload in one OData batch changeset. */
  async addEntries(
    payloads: ReadonlyArray<Record<string, unknown>>,
  ): Promise<BatchOperationResult[]> {
    return this.postBatch(payloads);
  }

  /** Submits every payload in one OData batch changeset. */
  async submitEntries(
    payloads: ReadonlyArray<Record<string, unknown>>,
  ): Promise<BatchOperationResult[]> {
    return this.postBatch(payloads);
  }

  /** Reads the authenticated employee's entries for one calendar day. */
  async readEntries(date: string): Promise<TimeEntry[]> {
    const filter = `WorkDate eq datetime'${date}T00:00:00'`;
    return this.getCollection<TimeEntry>(`${ENTITY_SET}?$filter=${encodeURIComponent(filter)}`);
  }

  /**
   * Reads entries on or after a date. The service scopes the result to the
   * authenticated employee, so the personnel number can be discovered here.
   * `$top` is ignored for this set, so the caller must not assume one row.
   */
  async readEntriesSince(date: string): Promise<TimeEntry[]> {
    const filter = `WorkDate ge datetime'${date}T00:00:00'`;
    return this.getCollection<TimeEntry>(`${ENTITY_SET}?$filter=${encodeURIComponent(filter)}`);
  }

  /** Reads the authenticated employee's task list. */
  async readWorkList(employeeId: string): Promise<WorkListItem[]> {
    const filter = `Pernr eq '${escapeODataString(employeeId)}'`;
    return this.getCollection<WorkListItem>(`${WORK_LIST_SET}?$filter=${encodeURIComponent(filter)}`);
  }

  private async getCollection<T>(relative: string): Promise<T[]> {
    const headers = {
      Cookie: this.cookieHeader(),
      Accept: "application/json",
      "Cache-Control": "no-cache",
    };

    let response: Response;
    try {
      response = await this.fetchImpl(this.url(relative), {
        method: "GET",
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (error) {
      throw new SapTransportError(`SAP GET failed: ${(error as Error).message}`);
    }

    const raw = await response.text();
    if (!response.ok) {
      throw this.toRequestError(response, raw);
    }

    let parsed: { d?: { results?: T[] } };
    try {
      parsed = JSON.parse(raw) as { d?: { results?: T[] } };
    } catch {
      throw new SapRequestError(
        response.status,
        raw,
        `SAP returned HTTP ${response.status} but the response could not be parsed as JSON`,
      );
    }
    return parsed.d?.results ?? [];
  }

  private async post(
    payload: Record<string, unknown>,
    headers: Record<string, string>,
  ): Promise<Response> {
    try {
      return await this.fetchImpl(this.url(ENTITY_SET), {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        redirect: "manual",
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (error) {
      throw new SapTransportError(`SAP POST failed: ${(error as Error).message}`);
    }
  }

  private async postBatch(
    payloads: ReadonlyArray<Record<string, unknown>>,
  ): Promise<BatchOperationResult[]> {
    if (payloads.length === 0) {
      return [];
    }

    const { body, boundaries } = buildBatchBody(payloads);
    const headers: Record<string, string> = {
      Cookie: this.cookieHeader(),
      "Content-Type": `multipart/mixed; boundary=${boundaries.batch}`,
      Accept: "application/json",
      DataServiceVersion: "2.0",
      MaxDataServiceVersion: "2.0",
      "X-Requested-With": "XMLHttpRequest",
    };

    let response = await this.postBatchRequest(body, headers);
    if (response.status === 403 && response.headers.get("x-csrf-token") !== null) {
      const fetched = await this.fetchCsrfToken();
      response = await this.postBatchRequest(body, {
        ...headers,
        "x-csrf-token": fetched.token,
        ...(fetched.cookie !== undefined ? { Cookie: `${headers.Cookie}; ${fetched.cookie}` } : {}),
      });
    }

    const raw = await response.text();
    if (!response.ok) {
      throw this.toRequestError(response, raw);
    }

    const results = parseBatchResponse(raw, response.headers.get("content-type"));
    if (results.length !== payloads.length) {
      throw new SapRequestError(
        response.status,
        raw,
        `SAP returned ${results.length} batch results for ${payloads.length} operations`,
      );
    }
    const failure = results.find((result) => result.status >= 400);
    if (failure !== undefined) {
      throw new SapBatchError(failure.status, failure.body, results);
    }
    return results;
  }

  private async postBatchRequest(
    body: string,
    headers: Record<string, string>,
  ): Promise<Response> {
    try {
      return await this.fetchImpl(this.url(BATCH_PATH), {
        method: "POST",
        headers,
        body,
        redirect: "manual",
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (error) {
      throw new SapTransportError(`SAP batch failed: ${(error as Error).message}`);
    }
  }

  private async fetchCsrfToken(): Promise<{ token: string; cookie?: string }> {
    const headers = {
      Cookie: this.cookieHeader(),
      "x-csrf-token": "Fetch",
      Accept: "application/json",
    };

    let response: Response;
    try {
      response = await this.fetchImpl(this.baseUrl, {
        method: "GET",
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
    } catch (error) {
      throw new SapTransportError(`SAP CSRF token request failed: ${(error as Error).message}`);
    }

    const body = await response.text();
    if (!response.ok) {
      throw this.toRequestError(response, body);
    }

    const token = response.headers.get("x-csrf-token");
    if (token === null || token.length === 0) {
      throw new SapRequestError(
        response.status,
        body,
        "SAP required a CSRF token but did not return one",
      );
    }

    const setCookies = typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [];
    const cookie = setCookies.map((value) => value.split(";")[0]).filter(Boolean).join("; ");

    return cookie.length > 0 ? { token, cookie } : { token };
  }

  private toRequestError(response: Response, body: string): SapRequestError {
    if (response.status >= 300 && response.status < 400) {
      return new SapRequestError(
        response.status,
        body,
        `SAP redirected the request (HTTP ${response.status}); the session is no longer authenticated. ` +
          "Re-run the command to log in again.",
      );
    }
    return new SapRequestError(response.status, body);
  }
}

function escapeODataString(value: string): string {
  return value.replace(/'/g, "''");
}

/** Builds an OData V2 `$batch` body with one changeset. */
export function buildBatchBody(
  payloads: ReadonlyArray<Record<string, unknown>>,
  boundaries: BatchBoundaries = {
    batch: `batch_${randomUUID()}`,
    changeset: `changeset_${randomUUID()}`,
  },
): { body: string; boundaries: BatchBoundaries } {
  const parts = payloads.map((payload, index) => {
    const json = JSON.stringify(payload);
    return [
      `--${boundaries.changeset}`,
      "Content-Type: application/http",
      "Content-Transfer-Encoding: binary",
      `Content-ID: ${index + 1}`,
      "",
      `POST ${ENTITY_SET} HTTP/1.1`,
      "Content-Type: application/json",
      `Content-Length: ${Buffer.byteLength(json, "utf8")}`,
      "",
      json,
    ].join("\r\n");
  });

  const body = [
    `--${boundaries.batch}`,
    `Content-Type: multipart/mixed; boundary=${boundaries.changeset}`,
    "",
    ...parts.map((part) => `${part}\r\n`),
    `--${boundaries.changeset}--`,
    `--${boundaries.batch}--`,
    "",
  ].join("\r\n");

  return { body, boundaries };
}

/** Parses a `multipart/mixed` batch response into one result per operation. */
export function parseBatchResponse(
  body: string,
  contentType: string | null,
): BatchOperationResult[] {
  const boundary = boundaryOf(contentType);
  if (boundary === null) {
    throw new SapRequestError(200, body, "SAP returned a batch response that is not multipart");
  }

  const results = parseMultipart(body, boundary);
  if (results.length === 0) {
    throw new SapRequestError(200, body, "SAP returned a batch response without operations");
  }
  return results;
}

interface SplitHeaders {
  headerText: string;
  content: string;
}

function parseMultipart(body: string, boundary: string): BatchOperationResult[] {
  const results: BatchOperationResult[] = [];
  const segments = body.split(`--${boundary}`);

  for (let index = 1; index < segments.length; index += 1) {
    const raw = segments[index] ?? "";
    if (raw.startsWith("--")) {
      break;
    }

    const segment = stripSegment(raw);
    if (segment.length === 0) {
      continue;
    }

    const { headerText, content } = splitHeaders(segment);
    const headers = parseHeaders(headerText);
    const partType = (headers["content-type"] ?? "").toLowerCase();

    if (partType.startsWith("multipart/mixed")) {
      const nested = boundaryOf(headers["content-type"] ?? null);
      if (nested !== null) {
        results.push(...parseMultipart(content, nested));
      }
      continue;
    }

    const result = parseHttpPart(content, headers["content-id"]);
    if (result !== undefined) {
      results.push(result);
    }
  }

  return results;
}

function parseHttpPart(part: string, contentId?: string): BatchOperationResult | undefined {
  const stripped = part.replace(/^\r?\n/, "");
  const { headerText, content } = splitHeaders(stripped);
  const lines = headerText.split(/\r?\n/);
  const statusLine = lines[0] ?? "";
  const match = /^HTTP\/\d(?:\.\d)?\s+(\d{3})/i.exec(statusLine);
  if (match === null) {
    return undefined;
  }

  const headers = parseHeaders(lines.slice(1).join("\r\n"));
  const rawBody = content.trim();
  let data: unknown;
  if (rawBody.startsWith("{") || rawBody.startsWith("[")) {
    try {
      data = JSON.parse(rawBody) as unknown;
    } catch {
      data = undefined;
    }
  }

  return { contentId: contentId ?? headers["content-id"], status: Number(match[1]), body: rawBody, data };
}

function stripSegment(segment: string): string {
  let value = segment;
  if (value.startsWith("\r\n")) {
    value = value.slice(2);
  } else if (value.startsWith("\n")) {
    value = value.slice(1);
  }
  value = value.replace(/\r?\n$/, "");
  return value.trim().length === 0 ? "" : value;
}

function splitHeaders(input: string): SplitHeaders {
  const crlf = input.indexOf("\r\n\r\n");
  const lf = input.indexOf("\n\n");
  let index = crlf;
  let length = 4;

  if (index === -1 || (lf !== -1 && lf < index)) {
    index = lf;
    length = 2;
  }
  if (index === -1) {
    return { headerText: input, content: "" };
  }

  return { headerText: input.slice(0, index), content: input.slice(index + length) };
}

function parseHeaders(text: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon > 0) {
      headers[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim();
    }
  }
  return headers;
}

function boundaryOf(contentType: string | null): string | null {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType ?? "");
  return match?.[1] ?? match?.[2] ?? null;
}
