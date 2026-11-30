import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildBatchBody,
  parseBatchResponse,
  SapBatchError,
  SapClient,
  SapRequestError,
  SapTransportError,
} from "../src/sap/client.ts";
import { connection, fakeFetch } from "./helpers.ts";

const payload = { Pernr: "4711", CATSHOURS: "7.5" };

function batchResponse(
  results: Array<{ id: number | string; status: number; body: string }>,
  boundary = "batchresponse_1",
  changeset = "changesetresponse_1",
): Response {
  const parts = results
    .map((result) =>
      [
        `--${changeset}`,
        "Content-Type: application/http",
        "Content-Transfer-Encoding: binary",
        `Content-ID: ${result.id}`,
        "",
        `HTTP/1.1 ${result.status} ${result.status < 400 ? "OK" : "Bad Request"}`,
        "Content-Type: application/json",
        "",
        result.body,
      ].join("\r\n"),
    )
    .join("\r\n");

  const body = [
    `--${boundary}`,
    `Content-Type: multipart/mixed; boundary=${changeset}`,
    "",
    parts,
    `--${changeset}--`,
    `--${boundary}--`,
    "",
  ].join("\r\n");

  return new Response(body, {
    status: 202,
    headers: { "content-type": `multipart/mixed; boundary=${boundary}` },
  });
}

test("adds a single entry and reports the result", async () => {
  const calls: Parameters<typeof fakeFetch>[1] = [];
  const fetchImpl = fakeFetch(
    [
      () =>
        new Response(JSON.stringify({ d: { Counter: "000000924130" } }), {
          status: 201,
          headers: { "content-type": "application/json" },
        }),
    ],
    calls,
  );

  const client = new SapClient(connection(), fetchImpl);
  const result = await client.addEntry(payload);

  assert.equal(result.status, 201);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.method, "POST");
  assert.match(calls[0]?.url ?? "", /\/TimeEntryCollection$/);
  assert.deepEqual(JSON.parse(calls[0]?.body ?? ""), payload);
  assert.equal(calls[0]?.headers["content-type"], "application/json");
});

test("reports a SAP rejection with status and body", async () => {
  const fetchImpl = fakeFetch([() => new Response("Invalid entry", { status: 400 })], []);

  const client = new SapClient(connection(), fetchImpl);
  await assert.rejects(
    () => client.addEntry(payload),
    (error: unknown) => {
      assert.ok(error instanceof SapRequestError);
      assert.equal(error.status, 400);
      assert.equal(error.body, "Invalid entry");
      return true;
    },
  );
});

test("reports a transport failure", async () => {
  const fetchImpl: typeof fetch = async () => {
    throw new TypeError("fetch failed");
  };

  const client = new SapClient(connection(), fetchImpl);
  await assert.rejects(
    () => client.addEntry(payload),
    (error: unknown) => {
      assert.ok(error instanceof SapTransportError);
      assert.match(error.message, /fetch failed/);
      return true;
    },
  );
});

test("reports an unparseable success response without claiming creation", async () => {
  const fetchImpl = fakeFetch([() => new Response("<html>proxy</html>", { status: 201 })], []);

  const client = new SapClient(connection(), fetchImpl);
  await assert.rejects(() => client.addEntry(payload), /could not be parsed as JSON/);
});

test("does not fetch a CSRF token when SAP does not require one", async () => {
  const calls: Parameters<typeof fakeFetch>[1] = [];
  const fetchImpl = fakeFetch([() => new Response(JSON.stringify({ d: {} }), { status: 201 })], calls);

  const client = new SapClient(connection(), fetchImpl);
  await client.addEntry(payload);

  assert.deepEqual(calls.map((call) => call.method), ["POST"]);
  assert.equal(calls.some((call) => call.headers["x-csrf-token"] === "Fetch"), false);
});

test("fetches a CSRF token and retries once when SAP requires it", async () => {
  const calls: Parameters<typeof fakeFetch>[1] = [];
  const fetchImpl = fakeFetch(
    [
      () =>
        new Response("CSRF token required", {
          status: 403,
          headers: { "x-csrf-token": "Required" },
        }),
      () =>
        new Response("", {
          status: 200,
          headers: {
            "x-csrf-token": "fetched-token",
            "set-cookie": "SAP_SESSIONID=abc; Path=/; HttpOnly",
          },
        }),
      () => new Response(JSON.stringify({ d: { Counter: "1" } }), { status: 201 }),
    ],
    calls,
  );

  const client = new SapClient(connection(), fetchImpl);
  await client.addEntry(payload);

  assert.deepEqual(calls.map((call) => call.method), ["POST", "GET", "POST"]);
  assert.equal(calls[1]?.headers["x-csrf-token"], "Fetch");
  assert.equal(calls[2]?.headers["x-csrf-token"], "fetched-token");
  assert.match(calls[2]?.headers.cookie ?? "", /SAP_SESSIONID=abc/);
});

test("never issues update or delete methods", async () => {
  const calls: Parameters<typeof fakeFetch>[1] = [];
  const fetchImpl = fakeFetch([() => new Response(JSON.stringify({ d: {} }), { status: 201 })], calls);

  const client = new SapClient(connection(), fetchImpl);
  await client.addEntry(payload);

  assert.deepEqual(
    calls.map((call) => call.method).filter((method) => ["PATCH", "PUT", "DELETE"].includes(method)),
    [],
  );
});

test("reads entries for one day", async () => {
  const calls: Parameters<typeof fakeFetch>[1] = [];
  const fetchImpl = fakeFetch(
    [
      () =>
        new Response(
          JSON.stringify({
            d: { results: [{ Counter: "000000924130", WorkDate: "/Date(1793577600000)/" }] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    ],
    calls,
  );

  const client = new SapClient(connection(), fetchImpl);
  const entries = await client.readEntries("2026-11-02");

  assert.equal(entries.length, 1);
  assert.equal(entries[0]?.Counter, "000000924130");
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.method, "GET");
  assert.match(calls[0]?.url ?? "", /TimeEntryCollection\?\$filter=/);
  const url = decodeURIComponent(calls[0]?.url ?? "");
  assert.match(url, /WorkDate eq datetime'2026-11-02T00:00:00'/);
  assert.doesNotMatch(url, /Pernr/);
});

test("reads entries since a date for employee discovery", async () => {
  const calls: Parameters<typeof fakeFetch>[1] = [];
  const fetchImpl = fakeFetch(
    [
      () =>
        new Response(
          JSON.stringify({ d: { results: [{ Pernr: "4711", Counter: "000000924130" }] } }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    ],
    calls,
  );

  const client = new SapClient(connection(), fetchImpl);
  const entries = await client.readEntriesSince("2021-11-01");

  assert.equal(entries[0]?.Pernr, "4711");
  const url = decodeURIComponent(calls[0]?.url ?? "");
  assert.match(url, /WorkDate ge datetime'2021-11-01T00:00:00'/);
  assert.doesNotMatch(url, /\$top/);
  assert.doesNotMatch(url, /Pernr/);
});

test("reads the employee's work list", async () => {
  const calls: Parameters<typeof fakeFetch>[1] = [];
  const fetchImpl = fakeFetch(
    [
      () =>
        new Response(
          JSON.stringify({
            d: {
              results: [
                {
                  Pernr: "4711",
                  WorkListID: "WL-1",
                  TaskGroupTitle: "Customer Projects",
                  Attribute1: "Architect",
                  Attribute2: "Client",
                  TimeEntryDataFields: { SEBELN: "4500000216" },
                },
              ],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
    ],
    calls,
  );

  const client = new SapClient(connection(), fetchImpl);
  const items = await client.readWorkList("4711");

  assert.equal(items.length, 1);
  assert.equal(items[0]?.TaskGroupTitle, "Customer Projects");
  assert.equal(items[0]?.TimeEntryDataFields?.SEBELN, "4500000216");
  const url = decodeURIComponent(calls[0]?.url ?? "");
  assert.match(url, /WorkListCollection\?\$filter=Pernr eq '4711'/);
});

test("reports a read rejection", async () => {
  const fetchImpl = fakeFetch([() => new Response("forbidden", { status: 403 })], []);

  const client = new SapClient(connection(), fetchImpl);
  await assert.rejects(
    () => client.readEntries("2026-11-02"),
    (error: unknown) => {
      assert.ok(error instanceof SapRequestError);
      assert.equal(error.status, 403);
      return true;
    },
  );
});

test("requires a browser session", async () => {
  const client = new SapClient(connection({ sessionCookie: undefined }), fakeFetch([], []));
  await assert.rejects(
    () => client.readEntries("2026-11-02"),
    /No SAP session/,
  );
});

test("explains an unauthenticated SAML redirect", async () => {
  const fetchImpl = fakeFetch(
    [() => new Response(null, { status: 302, headers: { location: "https://idp.example/saml" } })],
    [],
  );

  const client = new SapClient(connection(), fetchImpl);

  await assert.rejects(
    () => client.addEntry(payload),
    /redirected the request .*log in again/,
  );
});

test("builds one changeset part per batch payload", () => {
  const { body, boundaries } = buildBatchBody(
    [{ first: 1 }, { second: 2 }],
    { batch: "batch_1", changeset: "changeset_1" },
  );

  assert.match(body, /^--batch_1\r\nContent-Type: multipart\/mixed; boundary=changeset_1/);
  assert.equal((body.match(/Content-ID: /g) ?? []).length, 2);
  assert.match(body, /Content-ID: 1/);
  assert.match(body, /Content-ID: 2/);
  assert.match(body, /POST TimeEntryCollection HTTP\/1.1/);
  assert.match(body, /--changeset_1--/);
  assert.match(body, /--batch_1--/);
  assert.equal(boundaries.batch, "batch_1");
});

test("parses a multipart batch response by content id", async () => {
  const response = batchResponse([
    { id: 1, status: 201, body: JSON.stringify({ d: { Counter: "1" } }) },
    { id: 2, status: 201, body: JSON.stringify({ d: { Counter: "2" } }) },
  ]);
  const results = parseBatchResponse(
    await response.text(),
    "multipart/mixed; boundary=batchresponse_1",
  );

  assert.equal(results.length, 2);
  assert.equal(results[0]?.contentId, "1");
  assert.equal(results[0]?.status, 201);
  assert.deepEqual(results[0]?.data, { d: { Counter: "1" } });
  assert.equal(results[1]?.contentId, "2");
});

test("parses a single-part batch and rejects a missing batch body", async () => {
  const response = batchResponse([{ id: "1", status: 201, body: "{}" }]);
  const results = parseBatchResponse(
    await response.text(),
    "multipart/mixed; boundary=batchresponse_1",
  );

  assert.equal(results.length, 1);
  assert.throws(
    () => parseBatchResponse("no parts", "multipart/mixed; boundary=missing"),
    /without operations/,
  );
});

test("adds every entry in one $batch request", async () => {
  const calls: Parameters<typeof fakeFetch>[1] = [];
  const fetchImpl = fakeFetch(
    [
      () =>
        batchResponse([
          { id: 1, status: 201, body: JSON.stringify({ d: { Counter: "1" } }) },
          { id: 2, status: 201, body: JSON.stringify({ d: { Counter: "2" } }) },
        ]),
    ],
    calls,
  );

  const client = new SapClient(connection(), fetchImpl);
  const results = await client.addEntries([{ WorkDate: "2026-11-02" }, { WorkDate: "2026-11-03" }]);

  assert.equal(results.length, 2);
  assert.equal(calls.length, 1);
  assert.match(calls[0]?.url ?? "", /\$batch$/);
  assert.match(calls[0]?.headers["content-type"] ?? "", /^multipart\/mixed; boundary=/);
  assert.match(calls[0]?.body ?? "", /Content-ID: 2/);
});

test("throws when one batch operation is rejected", async () => {
  const fetchImpl = fakeFetch(
    [
      () =>
        batchResponse([
          { id: 1, status: 201, body: "{}" },
          { id: 2, status: 400, body: '{"error":"bad"}' },
        ]),
    ],
    [],
  );

  const client = new SapClient(connection(), fetchImpl);
  await assert.rejects(
    () => client.submitEntries([{}, {}]),
    (error: unknown) => {
      assert.ok(error instanceof SapBatchError);
      assert.equal(error.status, 400);
      assert.equal(error.body, '{"error":"bad"}');
      return true;
    },
  );
});

test("reports an unparseable batch response", async () => {
  const fetchImpl = fakeFetch(
    [
      () =>
        new Response("<html>proxy</html>", {
          status: 202,
          headers: { "content-type": "text/html" },
        }),
    ],
    [],
  );

  const client = new SapClient(connection(), fetchImpl);
  await assert.rejects(() => client.submitEntries([{}]), /not multipart/);
});

test("fetches a CSRF token and retries the batch once", async () => {
  const calls: Parameters<typeof fakeFetch>[1] = [];
  const fetchImpl = fakeFetch(
    [
      () =>
        new Response("CSRF token required", {
          status: 403,
          headers: { "x-csrf-token": "Required" },
        }),
      () =>
        new Response("", {
          status: 200,
          headers: {
            "x-csrf-token": "fetched-token",
            "set-cookie": "SAP_SESSIONID=abc; Path=/; HttpOnly",
          },
        }),
      () =>
        batchResponse([{ id: 1, status: 201, body: JSON.stringify({ d: { Counter: "1" } }) }]),
    ],
    calls,
  );

  const client = new SapClient(connection(), fetchImpl);
  const results = await client.submitEntries([{}]);

  assert.equal(results.length, 1);
  assert.deepEqual(calls.map((call) => call.method), ["POST", "GET", "POST"]);
  assert.equal(calls[1]?.headers["x-csrf-token"], "Fetch");
  assert.equal(calls[2]?.headers["x-csrf-token"], "fetched-token");
  assert.match(calls[2]?.headers.cookie ?? "", /SAP_SESSIONID=abc/);
});
