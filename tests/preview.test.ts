import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildPreview,
  formatDayLabel,
  formatMonthLabel,
  isWeekend,
} from "../src/jira/preview.ts";
import type { RawRow } from "../src/jira/types.ts";

const RANGE = { year: 2026, month: 11, from: "2026-11-01", to: "2026-11-30" };

function row(overrides: Partial<RawRow> = {}): RawRow {
  return {
    issueKey: "DEMO-1",
    description: "Desc",
    workDate: "2026-11-02",
    minutes: 60,
    ...overrides,
  };
}

function sampleRows(): RawRow[] {
  return [
    row({ issueKey: "DEMO-1", workDate: "2026-11-02", minutes: 180 }),
    row({ issueKey: "DEMO-2", workDate: "2026-11-02", minutes: 60 }),
    row({ issueKey: "DEMO-3", workDate: "2026-11-02", minutes: 90 }),
    row({ issueKey: "DEMO-4", workDate: "2026-11-02", minutes: 90 }),
    row({ issueKey: "DEMO-5", workDate: "2026-11-03", minutes: 120 }),
    row({ issueKey: "DEMO-1", workDate: "2026-11-03", minutes: 30 }),
    row({ issueKey: "DEMO-6", workDate: "2026-11-03", minutes: 120 }),
    row({ issueKey: "DEMO-3", workDate: "2026-11-03", minutes: 270 }),
  ];
}

test("builds month totals from the sample-shaped worklogs", () => {
  const preview = buildPreview({ range: RANGE, rows: sampleRows() });
  assert.equal(preview.totalMinutes, 960);
  assert.equal(preview.totalHours, "16");
  assert.equal(preview.entryCount, 8);
  assert.equal(preview.days.length, 2);
  assert.deepEqual(
    preview.days.map((day) => [day.date, day.hours, day.entryCount]),
    [
      ["2026-11-02", "7", 4],
      ["2026-11-03", "9", 4],
    ],
  );
  assert.ok(!preview.warnings.some((warning) => warning.kind === "long-day"));
});

test("reports no warnings for ordinary days", () => {
  const preview = buildPreview({
    range: RANGE,
    rows: [
      row({ issueKey: "DEMO-1", workDate: "2026-11-02", minutes: 240 }),
      row({ issueKey: "DEMO-2", workDate: "2026-11-03", minutes: 300 }),
    ],
  });
  assert.deepEqual(preview.warnings, []);
});

test("summarizes a month without worklogs", () => {
  const preview = buildPreview({ range: RANGE, rows: [] });
  assert.deepEqual(preview.days, []);
  assert.equal(preview.totalMinutes, 0);
  assert.equal(preview.totalHours, "0");
  assert.equal(preview.entryCount, 0);
  assert.deepEqual(preview.warnings, []);
});

test("prefixes row warnings with their reference", () => {
  const preview = buildPreview({
    range: RANGE,
    rows: [row()],
    rowWarnings: [{ reference: "DEMO-1 2026-11-02", message: "duration is not a whole minute." }],
  });
  assert.deepEqual(preview.warnings[0], {
    kind: "row",
    message: "DEMO-1 2026-11-02: duration is not a whole minute.",
  });
});

test("flags weekend work", () => {
  const preview = buildPreview({
    range: RANGE,
    rows: [row({ workDate: "2026-11-07", minutes: 120 })],
  });
  assert.equal(isWeekend("2026-11-07"), true);
  assert.equal(formatDayLabel("2026-11-07"), "Sat 07 Nov");
  assert.ok(preview.warnings.some((warning) => warning.kind === "weekend"));
});

test("warns only for days above twelve hours", () => {
  const atThreshold = buildPreview({
    range: RANGE,
    rows: [row({ workDate: "2026-11-02", minutes: 12 * 60 })],
  });
  assert.ok(!atThreshold.warnings.some((warning) => warning.kind === "long-day"));

  const aboveThreshold = buildPreview({
    range: RANGE,
    rows: [row({ workDate: "2026-11-02", minutes: 12 * 60 + 1 })],
  });
  assert.ok(aboveThreshold.warnings.some((warning) => warning.kind === "long-day"));
});

test("distinguishes a long day from an impossible day", () => {
  const longDay = buildPreview({
    range: RANGE,
    rows: [row({ workDate: "2026-11-02", minutes: 13 * 60 })],
  });
  assert.ok(longDay.warnings.some((warning) => warning.kind === "long-day"));
  assert.ok(!longDay.warnings.some((warning) => warning.kind === "invalid-day"));

  const impossible = buildPreview({
    range: RANGE,
    rows: [row({ workDate: "2026-11-02", minutes: 25 * 60 })],
  });
  assert.ok(impossible.warnings.some((warning) => warning.kind === "invalid-day"));
  assert.ok(!impossible.warnings.some((warning) => warning.kind === "long-day"));
});

test("does not warn when a day's note is cut", () => {
  const rows = Array.from({ length: 20 }, (_, index) =>
    row({ issueKey: `DEMO-${index}`, minutes: 10 }),
  );
  const preview = buildPreview({ range: RANGE, rows });
  assert.ok(preview.days[0]?.sapNote.endsWith("..."));
  assert.ok((preview.days[0]?.note.length ?? 0) > 40);
  assert.ok(preview.warnings.every((warning) => !/truncat/i.test(warning.message)));
});

test("formats month labels", () => {
  assert.equal(formatMonthLabel(RANGE), "November 2026");
});
