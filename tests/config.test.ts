import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConnectionConfig, loadImportEntryConfig } from "../src/config.ts";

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

test("reads the import entry profile", () => {
  assert.deepEqual(loadImportEntryConfig({}), { profile: "S4H_EXT" });
  assert.deepEqual(loadImportEntryConfig({ ENTRY_PROFILE: "CUSTOM" }), { profile: "CUSTOM" });
  assert.deepEqual(loadImportEntryConfig({ ENTRY_PROFILE: "   " }), { profile: "S4H_EXT" });
});

test("normalizes a configured service path", () => {
  const config = loadConnectionConfig({
    ...complete,
    S4_SERVICE_PATH: "sap/opu/odata/sap/HCM_CATS_MANAG_V1",
  });
  assert.equal(config.servicePath, "/sap/opu/odata/sap/HCM_CATS_MANAG_V1/");
});
