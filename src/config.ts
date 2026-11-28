import { validateCalendarDate } from "./date.ts";

export type Env = Record<string, string | undefined>;

export const DEFAULT_SERVICE_PATH = "/sap/opu/odata/sap/HCM_CATS_MANAG_V1/";
export const DEFAULT_DATA_ENTRY_PROFILE = "S4H_EXT";
export const DEFAULT_BROWSER_PROFILE = ".sap-browser-profile";

export class ConfigError extends Error {
  readonly missing: string[];

  constructor(message: string, missing: string[] = []) {
    super(message);
    this.name = "ConfigError";
    this.missing = missing;
  }
}

export interface ConnectionConfig {
  host: string;
  servicePath: string;
  timeoutMs: number;
  browserProfileDir: string;
  browserLoginTimeoutMs: number;
  /** Set after the interactive login; never read from the environment. */
  sessionCookie?: string;
}

export interface AddEntryConfig {
  employeeId: string;
  entryDate: string;
  entryHours: string;
  profile: string;
  note: string;
  extraDataFields: Record<string, unknown>;
}

export type Config = ConnectionConfig & AddEntryConfig;

/** Entry settings the monthly import needs; date and hours come from the worklogs. */
export interface ImportEntryConfig {
  employeeId: string;
  profile: string;
  extraDataFields: Record<string, unknown>;
}

function read(env: Env, name: string): string | undefined {
  const value = env[name];
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function requireValue(env: Env, name: string, missing: string[]): string {
  const value = read(env, name);
  if (value === undefined) {
    missing.push(name);
    return "";
  }
  return value;
}

function parsePositiveInt(raw: string | undefined, name: string, fallback: number): number {
  const value = Number(raw ?? fallback);
  if (!Number.isInteger(value) || value <= 0) {
    throw new ConfigError(`${name} must be a positive integer, received "${raw ?? ""}"`);
  }
  return value;
}

export function loadConnectionConfig(env: Env = process.env): ConnectionConfig {
  const missing: string[] = [];
  const host = requireValue(env, "S4_HOST", missing).replace(/\/+$/, "");

  if (missing.length > 0) {
    throw new ConfigError(`Missing required configuration: ${missing.join(", ")}`, missing);
  }

  const servicePathRaw = read(env, "S4_SERVICE_PATH") ?? DEFAULT_SERVICE_PATH;

  return {
    host,
    servicePath: `/${servicePathRaw.replace(/^\/+|\/+$/g, "")}/`,
    timeoutMs: parsePositiveInt(read(env, "TIMEOUT_MS"), "TIMEOUT_MS", 30000),
    browserProfileDir: read(env, "SAP_BROWSER_PROFILE") ?? DEFAULT_BROWSER_PROFILE,
    browserLoginTimeoutMs: parsePositiveInt(
      read(env, "SAP_BROWSER_LOGIN_TIMEOUT_MS"),
      "SAP_BROWSER_LOGIN_TIMEOUT_MS",
      300000,
    ),
  };
}

export function loadEmployeeConfig(env: Env = process.env): { employeeId: string } {
  const missing: string[] = [];
  const employeeId = requireValue(env, "EMPLOYEE_ID", missing);
  if (missing.length > 0) {
    throw new ConfigError(`Missing required configuration: ${missing.join(", ")}`, missing);
  }
  return { employeeId };
}

function parseJsonObject(env: Env, name: string): Record<string, unknown> {
  const raw = read(env, name);
  if (raw === undefined) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("not an object");
    }
    return parsed as Record<string, unknown>;
  } catch {
    throw new ConfigError(`${name} must be a JSON object`);
  }
}

export function loadAddConfig(env: Env = process.env): AddEntryConfig {
  const missing: string[] = [];
  const employeeId = requireValue(env, "EMPLOYEE_ID", missing);
  const entryDate = requireValue(env, "ENTRY_DATE", missing);
  const entryHours = requireValue(env, "ENTRY_HOURS", missing);

  if (missing.length > 0) {
    throw new ConfigError(`Missing required configuration: ${missing.join(", ")}`, missing);
  }

  try {
    validateCalendarDate(entryDate);
  } catch (error) {
    throw new ConfigError((error as Error).message);
  }

  if (!/^\d+(\.\d+)?$/.test(entryHours)) {
    throw new ConfigError(`ENTRY_HOURS must be a positive decimal number, received "${entryHours}"`);
  }
  const hours = Number(entryHours);
  if (!(hours > 0) || hours > 24) {
    throw new ConfigError(`ENTRY_HOURS must be greater than 0 and at most 24, received "${entryHours}"`);
  }

  return {
    employeeId,
    entryDate,
    entryHours,
    profile: read(env, "ENTRY_PROFILE") ?? DEFAULT_DATA_ENTRY_PROFILE,
    note: read(env, "ENTRY_NOTE") ?? "openspec entry",
    extraDataFields: parseJsonObject(env, "ENTRY_EXTRA_DATA_FIELDS"),
  };
}

export function loadImportEntryConfig(env: Env = process.env): ImportEntryConfig {
  const { employeeId } = loadEmployeeConfig(env);
  return {
    employeeId,
    profile: read(env, "ENTRY_PROFILE") ?? DEFAULT_DATA_ENTRY_PROFILE,
    extraDataFields: parseJsonObject(env, "ENTRY_EXTRA_DATA_FIELDS"),
  };
}

export function loadConfig(env: Env = process.env): Config {
  return { ...loadConnectionConfig(env), ...loadAddConfig(env) };
}
