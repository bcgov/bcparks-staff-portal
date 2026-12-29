import { describe, expect, it } from "vitest";
import { getMatchingFeatures } from "./submitPageFilters.js";
import * as STATUS from "@/constants/seasonStatus.js";

/**
 * Builds a feature whose current regular season has the given values.
 * @param {number} id Feature ID
 * @param {Object} season Season values
 * @returns {Object} Feature object
 */
function feature(id, season) {
  return {
    id,
    currentSeason: { regular: { id, ...season } },
  };
}

/**
 * Returns the IDs of the features that match the selected status filters.
 * @param {Array<Object>} features Feature objects
 * @param {Array<string>} status Selected status filter values
 * @returns {Array<number>} IDs of the matching features
 */
function matchingIds(features, status) {
  return getMatchingFeatures(features, {
    status,
    dateTypes: [],
    featureTypes: [],
  }).map((match) => match.id);
}

describe("status filters", () => {
  const features = [
    feature(1, { status: STATUS.APPROVED.value, isPublished: true }),
    feature(2, { status: STATUS.APPROVED.value, isPublished: false }),
    feature(3, { status: STATUS.REQUESTED.value }),
  ];

  it("matches published seasons by the Published filter", () => {
    expect(matchingIds(features, [STATUS.PUBLISHED.value])).toEqual([1]);
  });

  it("leaves published seasons out of the Approved filter", () => {
    expect(matchingIds(features, [STATUS.APPROVED.value])).toEqual([2]);
  });

  it("matches published and approved seasons when both are selected", () => {
    expect(
      matchingIds(features, [STATUS.PUBLISHED.value, STATUS.APPROVED.value]),
    ).toEqual([1, 2]);
  });

  it("still matches other statuses", () => {
    expect(matchingIds(features, [STATUS.REQUESTED.value])).toEqual([3]);
  });
});
