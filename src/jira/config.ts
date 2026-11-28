import { ConfigError, type Env } from "../config.ts";

export const DEFAULT_JIRA_TIMEOUT_MS = 30000;

export interface JiraConfig {
  /** Base URL without a trailing slash. */
  host: string;
  /** Personal access token from Jira Data Center. */
  pat: string;
  timeoutMs: number;
}

function read(env: Env, name: string): string | undefined {
  const value = env[name];
  if (value === undefined) {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed === "" ? undefined : trimmed;
}

function parseTimeout(raw: string | undefined): number {
  const value = Number(raw ?? DEFAULT_JIRA_TIMEOUT_MS);
  if (!Number.isInteger(value) || value <= 0) {
    throw new ConfigError(
      `TIMEOUT_MS must be a positive integer, received "${raw ?? ""}"`,
    );
  }
  return value;
}

/**
 * Jira Data Center access is one host and one personal access token; the token
 * is sent as a bearer token on every request.
 */
export function loadJiraConfig(env: Env = process.env): JiraConfig {
  const host = read(env, "JIRA_HOST");
  const pat = read(env, "JIRA_PAT");

  if (host === undefined || pat === undefined) {
    const missing = [
      ...(host === undefined ? ["JIRA_HOST"] : []),
      ...(pat === undefined ? ["JIRA_PAT"] : []),
    ];
    throw new ConfigError(`Missing required configuration: ${missing.join(", ")}`, missing);
  }

  return {
    host: host.replace(/\/+$/, ""),
    pat,
    timeoutMs: parseTimeout(read(env, "TIMEOUT_MS")),
  };
}
