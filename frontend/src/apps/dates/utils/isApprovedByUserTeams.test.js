import { describe, it, expect } from "vitest";
import isApprovedByUserTeams, {
  isPendingReviewApprovedByUserTeams,
} from "./isApprovedByUserTeams.js";
import * as STATUS from "@/constants/seasonStatus.js";

const IS_TEAM = { isInformationSvcApprover: true };
const RS_TEAM = { isReservationSvcApprover: true };
const BOTH_TEAMS = {
  isInformationSvcApprover: true,
  isReservationSvcApprover: true,
};

describe("isApprovedByUserTeams", () => {
  it("returns false for users without an approval team", () => {
    expect(
      isApprovedByUserTeams({
        informationSvcApproved: true,
        reservationSvcApproved: true,
      }),
    ).toBe(false);
  });

  it("returns true when the user's team has approved", () => {
    expect(
      isApprovedByUserTeams({ reservationSvcApproved: true }, RS_TEAM),
    ).toBe(true);
    expect(
      isApprovedByUserTeams({ informationSvcApproved: true }, IS_TEAM),
    ).toBe(true);
  });

  it("returns false when only the other team has approved", () => {
    expect(
      isApprovedByUserTeams({ informationSvcApproved: true }, RS_TEAM),
    ).toBe(false);
  });

  it("requires both teams for users on both teams", () => {
    expect(
      isApprovedByUserTeams({ reservationSvcApproved: true }, BOTH_TEAMS),
    ).toBe(false);
    expect(
      isApprovedByUserTeams(
        { informationSvcApproved: true, reservationSvcApproved: true },
        BOTH_TEAMS,
      ),
    ).toBe(true);
  });
});

describe("isPendingReviewApprovedByUserTeams", () => {
  const pendingApprovedByRS = {
    status: STATUS.PENDING_REVIEW.value,
    isPublished: false,
    requiresInformationSvcApproval: true,
    requiresReservationSvcApproval: true,
    informationSvcApproved: false,
    reservationSvcApproved: true,
  };

  it("returns true for a pending season the user's team has approved", () => {
    expect(
      isPendingReviewApprovedByUserTeams(pendingApprovedByRS, RS_TEAM),
    ).toBe(true);
  });

  it("returns false for the team that still needs to approve", () => {
    expect(
      isPendingReviewApprovedByUserTeams(pendingApprovedByRS, IS_TEAM),
    ).toBe(false);
  });

  it("returns false for seasons that aren't pending review", () => {
    expect(
      isPendingReviewApprovedByUserTeams(
        { ...pendingApprovedByRS, status: STATUS.APPROVED.value },
        RS_TEAM,
      ),
    ).toBe(false);
  });

  it("returns false for published seasons", () => {
    expect(
      isPendingReviewApprovedByUserTeams(
        { ...pendingApprovedByRS, isPublished: true },
        RS_TEAM,
      ),
    ).toBe(false);
  });

  it("returns false without a season", () => {
    expect(isPendingReviewApprovedByUserTeams(null, RS_TEAM)).toBe(false);
  });

  it("returns false when no required team approval is outstanding", () => {
    // e.g. a sync removed the dates that needed IS approval after RS approved
    expect(
      isPendingReviewApprovedByUserTeams(
        { ...pendingApprovedByRS, requiresInformationSvcApproval: false },
        RS_TEAM,
      ),
    ).toBe(false);
  });
});
