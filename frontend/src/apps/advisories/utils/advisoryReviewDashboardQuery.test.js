import process from "node:process";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import buildReviewFilter from "./advisoryReviewDashboardQuery.js";

describe("buildReviewFilter", () => {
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

  it("returns no filters outside the review dashboard", () => {
    expect(buildReviewFilter({ isReviewDashboard: false })).toEqual([]);
  });

  it("uses BC time for the one-week expiry window, regardless of the browser's timezone", () => {
    const [{ $and: clauses }] = buildReviewFilter({ isReviewDashboard: true });
    const expiringClause = clauses
      .at(-1)
      .$or.find((clause) => clause.expiryDate?.$between);

    expect(expiringClause.expiryDate.$between).toEqual([
      "2027-03-25T18:00:00.000Z",
      "2027-04-01T18:00:00.000Z",
    ]);
  });
});
