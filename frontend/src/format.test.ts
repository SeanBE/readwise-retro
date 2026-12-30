import { describe, expect, it } from "vitest";

import { age, duration, truncate } from "./format";

const NOW = Date.parse("2026-12-20T12:00:00Z");
const before = (seconds: number) =>
  new Date(NOW - seconds * 1000).toISOString();

describe("age", () => {
  it.each([
    [30, "1m"],
    [45 * 60, "45m"],
    [5 * 3600, "5h"],
    [3 * 86400, "3d"],
    [95 * 86400, "3mo"],
    [800 * 86400, "2y"],
  ])("%is ago is %s", (seconds, expected) => {
    expect(age(before(seconds), NOW)).toBe(expected);
  });

  it("is empty for missing or unparseable dates", () => {
    expect(age(null, NOW)).toBe("");
    expect(age("not a date", NOW)).toBe("");
  });
});

describe("duration", () => {
  it.each([
    [7, "7 min"],
    [60, "1h"],
    [215, "3h 35m"],
  ])("%i minutes is %s", (minutes, expected) => {
    expect(duration(minutes)).toBe(expected);
  });
});

describe("truncate", () => {
  it("leaves short text alone and ellipsizes long text to the limit", () => {
    expect(truncate("short", 10)).toBe("short");
    expect(truncate("a much longer title", 10)).toBe("a much lo…");
    expect(truncate("a much longer title", 10)).toHaveLength(10);
  });
});
