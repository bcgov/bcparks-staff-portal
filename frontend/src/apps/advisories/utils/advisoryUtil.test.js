import { afterEach, describe, expect, it, vi } from "vitest";
import { calculateAfterHours } from "./advisoryUtil.js";

const businessHours = {
  startTime: "08:30:00",
  endTime: "16:30:00",
  monday: true,
  tuesday: true,
  wednesday: true,
  thursday: true,
  friday: true,
  saturday: false,
  sunday: false,
};

describe("calculateAfterHours", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns false during business hours on a business day", () => {
    vi.useFakeTimers();
    // Monday, local time
    vi.setSystemTime(new Date(2026, 5, 15, 12, 0));

    expect(calculateAfterHours(businessHours)).toBe(false);
  });

  it("returns true outside business hours on a business day", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 15, 7, 0));
    expect(calculateAfterHours(businessHours)).toBe(true);

    vi.setSystemTime(new Date(2026, 5, 15, 17, 0));
    expect(calculateAfterHours(businessHours)).toBe(true);
  });

  it("returns true on a day that isn't a business day", () => {
    vi.useFakeTimers();
    // Saturday, local time
    vi.setSystemTime(new Date(2026, 5, 13, 12, 0));

    expect(calculateAfterHours(businessHours)).toBe(true);
  });

  it("accepts times with milliseconds", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 15, 12, 0));

    expect(
      calculateAfterHours({
        ...businessHours,
        startTime: "08:30:00.000",
        endTime: "16:30:00.000",
      }),
    ).toBe(false);
  });
});
