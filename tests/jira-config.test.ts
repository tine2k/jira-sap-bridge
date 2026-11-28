import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfigError } from "../src/config.ts";
import { DEFAULT_JIRA_TIMEOUT_MS, loadJiraConfig } from "../src/jira/config.ts";

const complete: Record<string, string> = {
  JIRA_HOST: "https://jira.example",
  JIRA_PAT: "pat-value",
};

test("loads a complete configuration", () => {
  const config = loadJiraConfig(complete);
  assert.equal(config.host, "https://jira.example");
  assert.equal(config.pat, "pat-value");
  assert.equal(config.timeoutMs, DEFAULT_JIRA_TIMEOUT_MS);
});

test("strips trailing slashes from the host", () => {
  const config = loadJiraConfig({ ...complete, JIRA_HOST: "https://jira.example///" });
  assert.equal(config.host, "https://jira.example");
});

test("reads the timeout from TIMEOUT_MS", () => {
  const config = loadJiraConfig({ ...complete, TIMEOUT_MS: "5000" });
  assert.equal(config.timeoutMs, 5000);
});

for (const name of ["JIRA_HOST", "JIRA_PAT"]) {
  test(`names missing ${name}`, () => {
    const env = { ...complete };
    delete env[name];
    assert.throws(
      () => loadJiraConfig(env),
      (error: unknown) => {
        assert.ok(error instanceof ConfigError);
        assert.match(error.message, new RegExp(name));
        assert.deepEqual(error.missing, [name]);
        return true;
      },
    );
  });

  test(`treats a blank ${name} as missing`, () => {
    assert.throws(
      () => loadJiraConfig({ ...complete, [name]: "   " }),
      (error: unknown) => {
        assert.ok(error instanceof ConfigError);
        assert.deepEqual(error.missing, [name]);
        return true;
      },
    );
  });
}

test("names both missing settings at once", () => {
  assert.throws(
    () => loadJiraConfig({}),
    (error: unknown) => {
      assert.ok(error instanceof ConfigError);
      assert.deepEqual(error.missing, ["JIRA_HOST", "JIRA_PAT"]);
      return true;
    },
  );
});

test("rejects an invalid TIMEOUT_MS", () => {
  assert.throws(
    () => loadJiraConfig({ ...complete, TIMEOUT_MS: "0" }),
    (error: unknown) => {
      assert.ok(error instanceof ConfigError);
      assert.match(error.message, /TIMEOUT_MS/);
      return true;
    },
  );
});
