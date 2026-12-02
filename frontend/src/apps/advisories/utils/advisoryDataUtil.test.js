import process from "node:process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { updatePublicAdvisories } from "./advisoryDataUtil.js";
import { REVIEW_STATUS } from "@/apps/advisories/constants/reviewStatus";

const NOW = new Date("2026-06-15T18:00:00.000Z");

function buildAdvisory(overrides = {}) {
  return {
    endDate: null,
    expiryDate: null,
    reviewedByName: "Reviewer",
    reviewedDate: "2026-06-01T18:00:00.000Z",
    revisionNumber: 1,
    advisoryStatus: { code: "PUB" },
    unpublishedByName: null,
    unpublishedDate: null,
    protectedAreas: [],
    regions: [],
    recreationResources: [],
    ...overrides,
  };
}

function getReviewStatuses(overrides) {
  return updatePublicAdvisories([buildAdvisory(overrides)], [])[0]
    .reviewStatuses;
}

describe("updatePublicAdvisories review statuses", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns no statuses for a reviewed advisory without dates", () => {
    expect(getReviewStatuses()).toEqual([]);
  });

  it("marks unreviewed advisories as new or updated", () => {
    const unreviewed = { reviewedByName: null, reviewedDate: null };

    expect(getReviewStatuses(unreviewed)).toEqual([REVIEW_STATUS.NEW]);
    expect(getReviewStatuses({ ...unreviewed, revisionNumber: 2 })).toEqual([
      REVIEW_STATUS.UPDATED,
    ]);
  });

  it("marks expiry dates within the next week as expiring, including both ends", () => {
    expect(
      getReviewStatuses({ expiryDate: "2026-06-20T18:00:00.000Z" }),
    ).toEqual([REVIEW_STATUS.EXPIRING]);
    expect(
      getReviewStatuses({ expiryDate: "2026-06-22T18:00:00.000Z" }),
    ).toEqual([REVIEW_STATUS.EXPIRING]);
    expect(
      getReviewStatuses({ expiryDate: "2026-06-22T18:00:01.000Z" }),
    ).toEqual([]);
  });

  it("marks expiry dates now or in the past as expired", () => {
    expect(getReviewStatuses({ expiryDate: NOW.toISOString() })).toEqual([
      REVIEW_STATUS.EXPIRING,
      REVIEW_STATUS.EXPIRED,
    ]);
    expect(
      getReviewStatuses({ expiryDate: "2026-06-01T18:00:00.000Z" }),
    ).toEqual([REVIEW_STATUS.EXPIRED]);
  });

  it("marks end dates now or in the past as ended", () => {
    expect(getReviewStatuses({ endDate: "2026-06-14T18:00:00.000Z" })).toEqual([
      REVIEW_STATUS.ENDED,
    ]);
    expect(getReviewStatuses({ endDate: "2026-06-16T18:00:00.000Z" })).toEqual(
      [],
    );
  });

  it("marks manually unpublished advisories as unpublished", () => {
    expect(
      getReviewStatuses({
        advisoryStatus: { code: "UNP" },
        unpublishedByName: "Staff",
        unpublishedDate: "2026-06-10T18:00:00.000Z",
      }),
    ).toEqual([REVIEW_STATUS.UNPUBLISHED]);
  });

  it("sets the expired flag by comparing the expiry date to now", () => {
    const [expired, current] = updatePublicAdvisories(
      [
        buildAdvisory({ expiryDate: "2026-06-01T18:00:00.000Z" }),
        buildAdvisory({ expiryDate: "2026-07-01T18:00:00.000Z" }),
      ],
      [],
    );

    expect(expired.expired).toBe("Y");
    expect(current.expired).toBe("N");
  });
});

describe("updatePublicAdvisories expiring cutoff", () => {
  const originalTimeZone = process.env.TZ;

  beforeEach(() => {
    // London starts daylight saving time on 2027-03-28, inside the one-week window
    process.env.TZ = "Europe/London";
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2027-03-25T18:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = originalTimeZone;
  });

  it("uses BC time for the one-week cutoff, regardless of the browser's timezone", () => {
    expect(
      getReviewStatuses({ expiryDate: "2027-04-01T17:30:00.000Z" }),
    ).toEqual([REVIEW_STATUS.EXPIRING]);
    expect(
      getReviewStatuses({ expiryDate: "2027-04-01T18:00:01.000Z" }),
    ).toEqual([]);
  });
});
