import { describe, it, expect } from "vitest";
import {
  isDateRangeChanged,
  isDateRangeAnnualChanged,
} from "./isChangedFromSaved.js";

const savedDateRange = {
  id: 1,
  startDate: new Date(2026, 4, 1),
  endDate: new Date(2026, 8, 30),
};

describe("isDateRangeChanged", () => {
  it("returns true for a new date range with no saved version", () => {
    const newDateRange = { tempId: "abc", startDate: null, endDate: null };

    expect(isDateRangeChanged(newDateRange, null)).toBe(true);
  });

  it("returns false when the dates match the saved ones", () => {
    // New Date objects with the same values, like after picking a date and picking it back
    const dateRange = {
      id: 1,
      startDate: new Date(2026, 4, 1),
      endDate: new Date(2026, 8, 30),
    };

    expect(isDateRangeChanged(dateRange, savedDateRange)).toBe(false);
  });

  it("returns true when the start date differs", () => {
    const dateRange = { ...savedDateRange, startDate: new Date(2026, 4, 2) };

    expect(isDateRangeChanged(dateRange, savedDateRange)).toBe(true);
  });

  it("returns true when the end date differs", () => {
    const dateRange = { ...savedDateRange, endDate: null };

    expect(isDateRangeChanged(dateRange, savedDateRange)).toBe(true);
  });
});

describe("isDateRangeAnnualChanged", () => {
  it("returns false when the setting matches the saved one", () => {
    const saved = { id: 1, isDateRangeAnnual: true };

    expect(isDateRangeAnnualChanged({ ...saved }, saved)).toBe(false);
  });

  it("returns true when the setting differs from the saved one", () => {
    const saved = { id: 1, isDateRangeAnnual: true };

    expect(
      isDateRangeAnnualChanged({ ...saved, isDateRangeAnnual: false }, saved),
    ).toBe(true);
  });

  it("treats an unsaved setting as unchecked", () => {
    expect(
      isDateRangeAnnualChanged({ tempId: "abc", isDateRangeAnnual: true }),
    ).toBe(true);
    expect(
      isDateRangeAnnualChanged({ tempId: "abc", isDateRangeAnnual: false }),
    ).toBe(false);
  });
});
