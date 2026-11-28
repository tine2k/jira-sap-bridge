import assert from "node:assert/strict";
import { test } from "node:test";
import {
  loadConnectionConfig,
  loadEmployeeConfig,
  loadImportEntryConfig,
} from "../src/config.ts";

const complete: Record<string, string> = {
  S4_HOST: "https://tenant.example",
};

test("configures the browser login defaults", () => {
  const config = loadConnectionConfig(complete);
  assert.equal(config.browserProfileDir, ".sap-browser-profile");
  assert.equal(config.browserLoginTimeoutMs, 300000);

  const custom = loadConnectionConfig({
    ...complete,
    SAP_BROWSER_PROFILE: "/tmp/sap-profile",
    SAP_BROWSER_LOGIN_TIMEOUT_MS: "60000",
  });
  assert.equal(custom.browserProfileDir, "/tmp/sap-profile");
  assert.equal(custom.browserLoginTimeoutMs, 60000);
});

test("reads an employee configuration without entry values", () => {
  assert.deepEqual(loadEmployeeConfig({ EMPLOYEE_ID: "4711" }), { employeeId: "4711" });
  assert.throws(() => loadEmployeeConfig({}), /EMPLOYEE_ID/);
});

test("reads import entry settings without a date or hours", () => {
  assert.deepEqual(loadImportEntryConfig({ EMPLOYEE_ID: "4711" }), {
    employeeId: "4711",
    profile: "S4H_EXT",
    extraDataFields: {},
  });

  assert.deepEqual(
    loadImportEntryConfig({
      EMPLOYEE_ID: "4711",
      ENTRY_PROFILE: "CUSTOM",
      ENTRY_EXTRA_DATA_FIELDS: '{"POSID":"AT0110012000001.1.10"}',
    }),
    {
      employeeId: "4711",
      profile: "CUSTOM",
      extraDataFields: { POSID: "AT0110012000001.1.10" },
    },
  );

  assert.throws(() => loadImportEntryConfig({}), /EMPLOYEE_ID/);
  assert.throws(
    () => loadImportEntryConfig({ EMPLOYEE_ID: "4711", ENTRY_EXTRA_DATA_FIELDS: "[1]" }),
    /must be a JSON object/,
  );
});

test("normalizes a configured service path", () => {
  const config = loadConnectionConfig({
    ...complete,
    S4_SERVICE_PATH: "sap/opu/odata/sap/HCM_CATS_MANAG_V1",
  });
  assert.equal(config.servicePath, "/sap/opu/odata/sap/HCM_CATS_MANAG_V1/");
});
