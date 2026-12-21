import { afterEach, describe, expect, it, vi } from "vitest";
import { calculateAfterHours, normalizeDescription } from "./advisoryUtil.js";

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

describe("normalizeDescription", () => {
  it("returns an empty string for missing descriptions", () => {
    expect(normalizeDescription(null)).toBe("");
    expect(normalizeDescription()).toBe("");
    expect(normalizeDescription("")).toBe("");
  });

  it("returns an empty string when there is no visible content", () => {
    expect(normalizeDescription("<p></p>")).toBe("");
    expect(normalizeDescription("<p>&nbsp;</p>")).toBe("");
    expect(normalizeDescription("<p>&nbsp;</p><p><br></p>")).toBe("");
    expect(normalizeDescription("  <p> </p>\n<p></p> ")).toBe("");
  });

  it("treats every non-breaking space encoding as blank", () => {
    expect(normalizeDescription("<p>&#160;</p>")).toBe("");
    expect(normalizeDescription("<p>&#0160;</p>")).toBe("");
    expect(normalizeDescription("<p>&#xA0;</p>")).toBe("");
    expect(normalizeDescription("<p>&#x00a0;</p>")).toBe("");
    expect(normalizeDescription("<p>&NonBreakingSpace;</p>")).toBe("");
    expect(normalizeDescription("<p> </p>")).toBe("");
  });

  it("wraps plain text in a paragraph", () => {
    expect(normalizeDescription("Boil water before use.")).toBe(
      "<p>Boil water before use.</p>",
    );
    expect(normalizeDescription("Use <strong>caution</strong>.")).toBe(
      "<p>Use <strong>caution</strong>.</p>",
    );
  });

  it("keeps content that already has a block-level wrapper", () => {
    expect(normalizeDescription("<p>Trail closed.</p>")).toBe(
      "<p>Trail closed.</p>",
    );
    expect(normalizeDescription("<ul><li>Trail closed.</li></ul>")).toBe(
      "<ul><li>Trail closed.</li></ul>",
    );
  });

  it("keeps intentional empty paragraphs around real content", () => {
    expect(normalizeDescription("<p>Trail closed.</p><p>&nbsp;</p>")).toBe(
      "<p>Trail closed.</p><p>&nbsp;</p>",
    );
  });

  it("keeps media-only content", () => {
    expect(normalizeDescription('<p><img src="map.png" alt="Map"></p>')).toBe(
      '<p><img src="map.png" alt="Map"></p>',
    );
  });
});
