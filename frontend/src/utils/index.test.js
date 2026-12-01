import { describe, it, expect } from "vitest";
import {
  formatServerErrorTimestamp,
  updateDateRangeAnnualsArray,
  toValidDate,
} from "./index.js";

describe("updateDateRangeAnnualsArray", () => {
  const savedAnnual = { id: 1, isDateRangeAnnual: true };

  it("marks an updated annual as changed by default", () => {
    const result = updateDateRangeAnnualsArray([savedAnnual], {
      ...savedAnnual,
      isDateRangeAnnual: false,
    });

    expect(result[0]).toMatchObject({
      isDateRangeAnnual: false,
      changed: true,
    });
  });

  it("sets the changed flag from isChanged when it's provided", () => {
    /**
     * Treats the annual as changed unless it matches the saved value (true)
     * @param {Object} annual Updated dateRangeAnnual
     * @returns {boolean} True if isDateRangeAnnual isn't true
     */
    function isChanged(annual) {
      return annual.isDateRangeAnnual !== true;
    }

    const changedBack = updateDateRangeAnnualsArray(
      [{ ...savedAnnual, isDateRangeAnnual: false, changed: true }],
      { ...savedAnnual, isDateRangeAnnual: true },
      isChanged,
    );

    expect(changedBack[0].changed).toBe(false);
  });

  it("adds a new annual with a tempId and passes it to isChanged", () => {
    const result = updateDateRangeAnnualsArray(
      [],
      { dateableId: 5, isDateRangeAnnual: true },
      () => true,
    );

    expect(result).toHaveLength(1);
    expect(result[0].tempId).toEqual(expect.any(String));
    expect(result[0].changed).toBe(true);
  });
});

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
