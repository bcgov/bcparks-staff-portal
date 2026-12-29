import { describe, it, expect } from "vitest";
import {
  getSeasonReservationCoverage,
  changeLogHasGate,
  hasGateHistory,
  isWinterSeason,
  isFeatureWinterSeason,
  requiresGateApproval,
  getSeasonApprovalRequirements,
  getDateTypeOwner,
  isDateTypePublishable,
} from "./seasonApprovalHelpers.js";
import * as APPROVAL_TEAM from "../constants/approvalTeam.js";
import * as DATE_TYPE from "../constants/dateType.js";
import * as SEASON_STATUS from "../constants/seasonStatus.js";
import * as SEASON_TYPE from "../constants/seasonType.js";

const { INFORMATION_SERVICES: IS, RESERVATION_SERVICES: RS } = APPROVAL_TEAM;

// NOTE: resolveSeasonApprovalState, fetchHasGateHistory, and
// fetchSeasonIdsWithGateHistory query Sequelize models and are intentionally
// untested here; add vi.mock("../models/index.js", ...) when covering them.

describe("getSeasonReservationCoverage", () => {
  it("uses tier flags for park seasons", () => {
    const season = { park: { hasTier1Dates: true, hasTier2Dates: false } };

    expect(getSeasonReservationCoverage(season)).toEqual({
      anyInReservationSystem: true,
      anyNotInReservationSystem: false,
    });
  });

  it("uses the feature's inReservationSystem flag for feature seasons", () => {
    const season = { feature: { inReservationSystem: false } };

    expect(getSeasonReservationCoverage(season)).toEqual({
      anyInReservationSystem: false,
      anyNotInReservationSystem: true,
    });
  });

  it("covers both flags for a parkArea with mixed feature values", () => {
    const season = {
      parkArea: {
        inReservationSystem: true,
        features: [{ inReservationSystem: false }],
      },
    };

    expect(getSeasonReservationCoverage(season)).toEqual({
      anyInReservationSystem: true,
      anyNotInReservationSystem: true,
    });
  });

  it("returns both flags false when the season has no known level", () => {
    expect(getSeasonReservationCoverage({})).toEqual({
      anyInReservationSystem: false,
      anyNotInReservationSystem: false,
    });
  });
});

describe("changeLogHasGate / hasGateHistory", () => {
  it("detects a gate from either the old or new snapshot", () => {
    expect(changeLogHasGate({ gateDetailOldValue: { hasGate: true } })).toBe(
      true,
    );
    expect(changeLogHasGate({ gateDetailNewValue: { hasGate: true } })).toBe(
      true,
    );
    expect(changeLogHasGate({})).toBe(false);
  });

  it("returns true when any change log in the list has gate history", () => {
    const changeLogs = [{}, { gateDetailNewValue: { hasGate: true } }];

    expect(hasGateHistory(changeLogs)).toBe(true);
  });

  it("returns false for an empty change log list", () => {
    expect(hasGateHistory([])).toBe(false);
  });
});

describe("isWinterSeason / isFeatureWinterSeason", () => {
  it("identifies winter seasons by seasonType", () => {
    expect(isWinterSeason({ seasonType: SEASON_TYPE.WINTER })).toBe(true);
    expect(isWinterSeason({ seasonType: SEASON_TYPE.REGULAR })).toBe(false);
  });

  it("only treats parkArea/feature winter seasons as feature-level", () => {
    const winterFeature = { seasonType: SEASON_TYPE.WINTER, feature: {} };
    const winterPark = { seasonType: SEASON_TYPE.WINTER, park: {} };

    expect(isFeatureWinterSeason(winterFeature)).toBe(true);
    expect(isFeatureWinterSeason(winterPark)).toBe(false);
  });
});

describe("requiresGateApproval", () => {
  it("requires approval if either the old or new gate detail has a gate", () => {
    expect(requiresGateApproval({ hasGate: true }, null)).toBe(true);
    expect(requiresGateApproval(null, { hasGate: true })).toBe(true);
    expect(requiresGateApproval({ hasGate: false }, { hasGate: false })).toBe(
      false,
    );
  });
});

describe("getSeasonApprovalRequirements", () => {
  it("requires neither approval for Area/Feature winter seasons", () => {
    const season = { seasonType: SEASON_TYPE.WINTER, feature: {} };

    expect(getSeasonApprovalRequirements({ season })).toEqual({
      requiresInformationSvcApproval: false,
      requiresReservationSvcApproval: false,
    });
  });

  it("requires Reservation Services approval for Park winter seasons", () => {
    const season = {
      seasonType: SEASON_TYPE.WINTER,
      park: { hasTier1Dates: false, hasTier2Dates: false },
    };

    expect(getSeasonApprovalRequirements({ season })).toEqual({
      requiresInformationSvcApproval: false,
      requiresReservationSvcApproval: true,
    });
  });

  it("requires Information Services approval when a gate exists on a regular season", () => {
    const season = {
      seasonType: SEASON_TYPE.REGULAR,
      feature: { inReservationSystem: true },
    };

    expect(
      getSeasonApprovalRequirements({ season, gateDetail: { hasGate: true } }),
    ).toEqual({
      requiresInformationSvcApproval: true,
      requiresReservationSvcApproval: true,
    });
  });

  it("defaults to Information Services approval when no other rule applies", () => {
    // No park/parkArea/feature association and no gate: gate-only form with no coverage
    const season = { seasonType: SEASON_TYPE.REGULAR };

    expect(getSeasonApprovalRequirements({ season })).toEqual({
      requiresInformationSvcApproval: true,
      requiresReservationSvcApproval: false,
    });
  });

  it("requires only Reservation Services for a Park with Tier dates and no gate", () => {
    const season = {
      seasonType: SEASON_TYPE.REGULAR,
      park: { hasTier1Dates: true, hasTier2Dates: false },
    };

    expect(
      getSeasonApprovalRequirements({ season, gateDetail: { hasGate: false } }),
    ).toEqual({
      requiresInformationSvcApproval: false,
      requiresReservationSvcApproval: true,
    });
  });

  it("requires both teams for a Park with Tier dates and gate history", () => {
    const season = {
      seasonType: SEASON_TYPE.REGULAR,
      park: { hasTier1Dates: false, hasTier2Dates: true },
    };

    expect(getSeasonApprovalRequirements({ season, hadGate: true })).toEqual({
      requiresInformationSvcApproval: true,
      requiresReservationSvcApproval: true,
    });
  });

  it("requires both teams for a ParkArea with mixed Feature flags", () => {
    const season = {
      seasonType: SEASON_TYPE.REGULAR,
      parkArea: {
        inReservationSystem: false,
        features: [
          { inReservationSystem: true },
          { inReservationSystem: false },
        ],
      },
    };

    expect(getSeasonApprovalRequirements({ season })).toEqual({
      requiresInformationSvcApproval: true,
      requiresReservationSvcApproval: true,
    });
  });

  it("requires both teams when the ParkArea and Feature flags differ", () => {
    // The Feature's dates are IS-owned, and the ParkArea's own flag adds RS
    const season = {
      seasonType: SEASON_TYPE.REGULAR,
      parkArea: {
        inReservationSystem: true,
        features: [{ inReservationSystem: false }],
      },
    };

    expect(getSeasonApprovalRequirements({ season })).toEqual({
      requiresInformationSvcApproval: true,
      requiresReservationSvcApproval: true,
    });
  });

  it("requires only Reservation Services for an RS ParkArea with no Features", () => {
    const season = {
      seasonType: SEASON_TYPE.REGULAR,
      parkArea: { inReservationSystem: true, features: [] },
    };

    expect(getSeasonApprovalRequirements({ season })).toEqual({
      requiresInformationSvcApproval: false,
      requiresReservationSvcApproval: true,
    });
  });

  it("ignores gate details on Park winter seasons", () => {
    const season = { seasonType: SEASON_TYPE.WINTER, park: {} };

    expect(
      getSeasonApprovalRequirements({
        season,
        gateDetail: { hasGate: true },
        hadGate: true,
      }),
    ).toEqual({
      requiresInformationSvcApproval: false,
      requiresReservationSvcApproval: true,
    });
  });
});

describe("getDateTypeOwner", () => {
  const parkSeason = { seasonType: SEASON_TYPE.REGULAR, park: {} };
  const featureSeason = { seasonType: SEASON_TYPE.REGULAR, feature: {} };

  it("always assigns Tier 1 and Tier 2 to Reservation Services", () => {
    expect(
      getDateTypeOwner({
        dateTypeNumber: DATE_TYPE.TIER_1,
        season: parkSeason,
      }),
    ).toBe(RS);
    expect(
      getDateTypeOwner({
        dateTypeNumber: DATE_TYPE.TIER_2,
        season: parkSeason,
      }),
    ).toBe(RS);
  });

  it("always assigns Park gate open to Information Services", () => {
    expect(
      getDateTypeOwner({
        dateTypeNumber: DATE_TYPE.PARK_GATE_OPEN,
        season: parkSeason,
      }),
    ).toBe(IS);
  });

  it("assigns Park Winter fee to Reservation Services and Area/Feature Winter fee to no team", () => {
    expect(
      getDateTypeOwner({
        dateTypeNumber: DATE_TYPE.WINTER_FEE,
        season: { seasonType: SEASON_TYPE.WINTER, park: {} },
      }),
    ).toBe(RS);
    expect(
      getDateTypeOwner({
        dateTypeNumber: DATE_TYPE.WINTER_FEE,
        season: { seasonType: SEASON_TYPE.WINTER, feature: {} },
      }),
    ).toBeNull();
  });

  it.each([
    DATE_TYPE.OPERATION,
    DATE_TYPE.RESERVATION,
    DATE_TYPE.BACKCOUNTRY_REGISTRATION,
  ])(
    "uses the dateable's inReservationSystem flag for date type %i",
    (dateTypeNumber) => {
      function owner(inReservationSystem) {
        return getDateTypeOwner({
          dateTypeNumber,
          season: featureSeason,
          dateable: { inReservationSystem },
        });
      }

      expect(owner(true)).toBe(RS);
      expect(owner(false)).toBe(IS);
      // Null counts as false
      expect(owner(null)).toBe(IS);
    },
  );

  it("returns null for date types that aren't collected in DOOT", () => {
    expect(
      getDateTypeOwner({
        dateTypeNumber: DATE_TYPE.FIRST_COME_FIRST_SERVED,
        season: featureSeason,
      }),
    ).toBeNull();
    expect(
      getDateTypeOwner({
        dateTypeNumber: DATE_TYPE.FULL_SERVICES_AND_FEES,
        season: featureSeason,
      }),
    ).toBeNull();
  });
});

describe("isDateTypePublishable", () => {
  it("is publishable once the owning team has approved the season", () => {
    const season = {
      seasonType: SEASON_TYPE.REGULAR,
      park: { hasTier1Dates: true },
      informationSvcApproved: false,
      reservationSvcApproved: true,
    };

    expect(
      isDateTypePublishable({ dateTypeNumber: DATE_TYPE.TIER_1, season }),
    ).toBe(true);
    expect(
      isDateTypePublishable({
        dateTypeNumber: DATE_TYPE.PARK_GATE_OPEN,
        season,
      }),
    ).toBe(false);
  });

  it("uses the Feature's owner for Facility available dates", () => {
    const season = {
      seasonType: SEASON_TYPE.REGULAR,
      parkArea: {},
      informationSvcApproved: true,
      reservationSvcApproved: false,
    };

    expect(
      isDateTypePublishable({
        dateTypeNumber: DATE_TYPE.OPERATION,
        season,
        dateable: { inReservationSystem: false },
      }),
    ).toBe(true);
    expect(
      isDateTypePublishable({
        dateTypeNumber: DATE_TYPE.OPERATION,
        season,
        dateable: { inReservationSystem: true },
      }),
    ).toBe(false);
  });

  it("falls back to the season's Feature when no dateable is given", () => {
    const season = {
      seasonType: SEASON_TYPE.REGULAR,
      feature: { inReservationSystem: true },
      informationSvcApproved: false,
      reservationSvcApproved: true,
    };

    expect(
      getDateTypeOwner({ dateTypeNumber: DATE_TYPE.OPERATION, season }),
    ).toBe(RS);
    expect(
      isDateTypePublishable({ dateTypeNumber: DATE_TYPE.OPERATION, season }),
    ).toBe(true);
  });

  it("uses the season status for calculated Feature Winter fee dates", () => {
    const season = { seasonType: SEASON_TYPE.WINTER, feature: {} };

    function publishable(status) {
      return isDateTypePublishable({
        dateTypeNumber: DATE_TYPE.WINTER_FEE,
        season: { ...season, status },
      });
    }

    expect(publishable(SEASON_STATUS.APPROVED)).toBe(true);
    expect(publishable(SEASON_STATUS.PUBLISHED)).toBe(true);
    expect(publishable(SEASON_STATUS.PENDING_REVIEW)).toBe(false);
  });

  it("is never publishable for date types that aren't collected in DOOT", () => {
    const season = {
      seasonType: SEASON_TYPE.REGULAR,
      feature: {},
      status: SEASON_STATUS.APPROVED,
      informationSvcApproved: true,
      reservationSvcApproved: true,
    };

    expect(
      isDateTypePublishable({
        dateTypeNumber: DATE_TYPE.FIRST_COME_FIRST_SERVED,
        season,
      }),
    ).toBe(false);
  });
});
