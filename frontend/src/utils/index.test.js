import { describe, it, expect } from "vitest";
import { formatServerErrorTimestamp, toValidDate } from "./index.js";

describe("formatServerErrorTimestamp", () => {
  it("formats the time at a fixed UTC-7, regardless of the local timezone", () => {
    expect(formatServerErrorTimestamp(new Date("2026-12-15T19:22:58Z"))).toBe(
      "2026-12-15 12:22:58 PM PCT",
    );
  });
});

describe("toValidDate", () => {
  it("returns null for blank values", () => {
    expect(toValidDate(null)).toBeNull();
    expect(toValidDate()).toBeNull();
    expect(toValidDate("")).toBeNull();
  });

  it("returns null for invalid dates", () => {
    expect(toValidDate("not a date")).toBeNull();
    expect(toValidDate(new Date(Number.NaN))).toBeNull();
  });

  it("parses ISO date-time strings", () => {
    expect(toValidDate("2026-05-01T17:30:00.000Z")).toEqual(
      new Date("2026-05-01T17:30:00.000Z"),
    );
  });

  it("parses date-only strings as local midnight", () => {
    expect(toValidDate("2026-05-01")).toEqual(new Date(2026, 4, 1));
  });

  it("returns valid Date objects unchanged", () => {
    const date = new Date(2026, 4, 1);

    expect(toValidDate(date)).toBe(date);
  });
});
