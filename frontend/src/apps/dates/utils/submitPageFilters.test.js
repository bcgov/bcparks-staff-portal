import { describe, expect, it } from "vitest";
import {
  getMatchingFeatures,
  matchesStatusFilters,
} from "./submitPageFilters.js";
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

const PENDING = STATUS.PENDING_REVIEW.value;
const IS_REVIEW = STATUS.IS_REVIEW_FILTER.value;
const RS_REVIEW = STATUS.RS_REVIEW_FILTER.value;
const APPROVED = STATUS.APPROVED.value;

const IS_TEAM = { isInformationSvcApprover: true };
const RS_TEAM = { isReservationSvcApprover: true };
const BOTH_TEAMS = {
  isInformationSvcApprover: true,
  isReservationSvcApprover: true,
};

// Needs both teams; RS has approved, IS hasn't
const pendingApprovedByRS = {
  status: PENDING,
  requiresInformationSvcApproval: true,
  requiresReservationSvcApproval: true,
  informationSvcApproved: false,
  reservationSvcApproved: true,
};

// Needs RS only; nobody has approved yet
const pendingNeedsRS = {
  status: PENDING,
  requiresInformationSvcApproval: false,
  requiresReservationSvcApproval: true,
  informationSvcApproved: false,
  reservationSvcApproved: false,
};

const approvedSeason = {
  status: APPROVED,
  requiresInformationSvcApproval: true,
  requiresReservationSvcApproval: false,
  informationSvcApproved: true,
  reservationSvcApproved: false,
};

describe("matchesStatusFilters", () => {
  it("returns false without filters or a season", () => {
    expect(matchesStatusFilters(pendingNeedsRS, [])).toBe(false);
    expect(matchesStatusFilters(null, [PENDING])).toBe(false);
  });

  it("matches all pending seasons when Pending HQ, IS and RS review are all selected", () => {
    const filters = [PENDING, IS_REVIEW, RS_REVIEW];

    expect(matchesStatusFilters(pendingApprovedByRS, filters, RS_TEAM)).toBe(
      true,
    );
    expect(matchesStatusFilters(pendingNeedsRS, filters, RS_TEAM)).toBe(true);
    expect(matchesStatusFilters(approvedSeason, filters, RS_TEAM)).toBe(false);
  });

  it("matches all pending seasons when only Pending HQ review is selected", () => {
    expect(matchesStatusFilters(pendingApprovedByRS, [PENDING])).toBe(true);
    expect(matchesStatusFilters(pendingNeedsRS, [PENDING])).toBe(true);
  });

  it("matches only seasons still needing RS review when only RS review is selected", () => {
    const filters = [PENDING, RS_REVIEW];

    expect(matchesStatusFilters(pendingApprovedByRS, filters, RS_TEAM)).toBe(
      false,
    );
    expect(matchesStatusFilters(pendingNeedsRS, filters, RS_TEAM)).toBe(true);
  });

  it("matches only seasons still needing IS review when only IS review is selected", () => {
    const filters = [PENDING, IS_REVIEW];

    expect(matchesStatusFilters(pendingApprovedByRS, filters, IS_TEAM)).toBe(
      true,
    );
    expect(matchesStatusFilters(pendingNeedsRS, filters, IS_TEAM)).toBe(false);
  });

  describe("Approved filter", () => {
    it("matches approved seasons for every role", () => {
      expect(matchesStatusFilters(approvedSeason, [APPROVED])).toBe(true);
      expect(matchesStatusFilters(approvedSeason, [APPROVED], RS_TEAM)).toBe(
        true,
      );
    });

    it("also matches pending seasons the user's team has approved", () => {
      expect(
        matchesStatusFilters(pendingApprovedByRS, [APPROVED], RS_TEAM),
      ).toBe(true);
    });

    it("doesn't match pending seasons with no required approval outstanding", () => {
      expect(
        matchesStatusFilters(
          { ...pendingApprovedByRS, requiresInformationSvcApproval: false },
          [APPROVED],
          RS_TEAM,
        ),
      ).toBe(false);
    });

    it("doesn't match pending seasons the user's team still needs to approve", () => {
      expect(
        matchesStatusFilters(pendingApprovedByRS, [APPROVED], IS_TEAM),
      ).toBe(false);
      expect(matchesStatusFilters(pendingNeedsRS, [APPROVED], RS_TEAM)).toBe(
        false,
      );
    });

    it("keeps the original statuses for users without an approval team", () => {
      expect(matchesStatusFilters(pendingApprovedByRS, [APPROVED])).toBe(false);
    });

    it("keeps the original statuses for users on both teams (e.g. super admins)", () => {
      expect(
        matchesStatusFilters(pendingApprovedByRS, [APPROVED], BOTH_TEAMS),
      ).toBe(false);
    });
  });
});
