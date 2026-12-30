import { beforeEach, describe, expect, it, vi } from "vitest";
import { PublishingStatus } from "../models/index.js";
import {
  addDateTypeStatesToParks,
  buildDateTypeStates,
  fetchDateTypePublishStates,
  getPublishStateKey,
} from "./dateTypeStates.js";
import * as APPROVAL_TEAM from "../constants/approvalTeam.js";
import * as DATE_TYPE from "../constants/dateType.js";
import * as SEASON_TYPE from "../constants/seasonType.js";

vi.mock("../models/index.js", () => ({
  PublishingStatus: { findAll: vi.fn() },
  SeasonChangeLog: {},
}));

const { INFORMATION_SERVICES: IS, RESERVATION_SERVICES: RS } = APPROVAL_TEAM;

// DateType IDs differ from dateTypeNumbers, so the tests catch a mix-up
const DATE_TYPES = {
  gate: { id: 11, dateTypeNumber: DATE_TYPE.PARK_GATE_OPEN, name: "Gate" },
  tier1: { id: 12, dateTypeNumber: DATE_TYPE.TIER_1, name: "Tier 1" },
  winter: { id: 14, dateTypeNumber: DATE_TYPE.WINTER_FEE, name: "Winter fee" },
  operation: {
    id: 16,
    dateTypeNumber: DATE_TYPE.OPERATION,
    name: "Operation",
  },
  reservation: {
    id: 17,
    dateTypeNumber: DATE_TYPE.RESERVATION,
    name: "Reservation",
  },
};

/**
 * Builds a groupedDateRanges object with one range per date type and year.
 * @param {Object<string, Array<number>>} yearsByDateTypeKey DATE_TYPES key -> operating years
 * @param {number} dateableId Dateable ID for the ranges
 * @returns {Object} Date type name -> year -> ranges
 */
function groupRanges(yearsByDateTypeKey, dateableId) {
  return Object.fromEntries(
    Object.entries(yearsByDateTypeKey).map(([key, years]) => {
      const dateType = DATE_TYPES[key];

      return [
        dateType.name,
        Object.fromEntries(
          years.map((year) => [
            year,
            [{ id: year, dateableId, dateType, operatingYear: year }],
          ]),
        ),
      ];
    }),
  );
}

describe("fetchDateTypePublishStates", () => {
  beforeEach(() => {
    PublishingStatus.findAll.mockReset();
  });

  it("skips the query without seasons", async () => {
    expect(await fetchDateTypePublishStates([])).toEqual(new Map());
    expect(PublishingStatus.findAll).not.toHaveBeenCalled();
  });

  it("maps the latest date type rows by key", async () => {
    PublishingStatus.findAll.mockResolvedValue([
      { seasonId: 1, dateableId: 2, dateTypeId: 3, isPublished: true },
      { seasonId: 1, dateableId: 2, dateTypeId: 4, isPublished: false },
    ]);

    const states = await fetchDateTypePublishStates([1]);

    expect(states.get(getPublishStateKey(1, 2, 3))).toBe(true);
    expect(states.get(getPublishStateKey(1, 2, 4))).toBe(false);
    expect(PublishingStatus.findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          isLatestRevision: true,
          isGateDetail: false,
        }),
      }),
    );
  });
});

describe("buildDateTypeStates", () => {
  const regular = { id: 100, seasonType: SEASON_TYPE.REGULAR };
  const winter = { id: 200, seasonType: SEASON_TYPE.WINTER };

  it("reads published, edited and never published states", () => {
    const feature = { dateableId: 5, inReservationSystem: false };
    const publishStates = new Map([
      [getPublishStateKey(100, 5, DATE_TYPES.operation.id), true],
      [getPublishStateKey(100, 5, DATE_TYPES.reservation.id), false],
    ]);

    const states = buildDateTypeStates({
      groupedDateRanges: groupRanges(
        { operation: [2026], reservation: [2026] },
        5,
      ),
      currentSeason: { regular, winter: null },
      dateableId: 5,
      ownerSeason: { feature },
      dateable: feature,
      publishStates,
    });

    expect(states).toEqual({
      [DATE_TYPE.OPERATION]: {
        dateTypeId: DATE_TYPES.operation.id,
        dateTypeNumber: DATE_TYPE.OPERATION,
        owner: IS,
        isPublished: true,
      },
      [DATE_TYPE.RESERVATION]: {
        dateTypeId: DATE_TYPES.reservation.id,
        dateTypeNumber: DATE_TYPE.RESERVATION,
        owner: IS,
        isPublished: false,
      },
    });
  });

  it("returns null when the key has never been published", () => {
    const feature = { dateableId: 5, inReservationSystem: true };

    const states = buildDateTypeStates({
      groupedDateRanges: groupRanges({ operation: [2025] }, 5),
      currentSeason: { regular, winter: null },
      dateableId: 5,
      ownerSeason: { feature },
      dateable: feature,
      publishStates: new Map(),
    });

    expect(states[DATE_TYPE.OPERATION]).toMatchObject({
      owner: RS,
      isPublished: null,
    });
  });

  it("reads Winter fee state from the current winter season", () => {
    const park = { dateableId: 1 };
    const publishStates = new Map([
      [getPublishStateKey(200, 1, DATE_TYPES.winter.id), true],
      // A regular-season row for the same key must not be used
      [getPublishStateKey(100, 1, DATE_TYPES.winter.id), false],
    ]);

    const states = buildDateTypeStates({
      groupedDateRanges: groupRanges({ winter: [2026] }, 1),
      currentSeason: { regular, winter },
      dateableId: 1,
      ownerSeason: { park },
      dateable: park,
      publishStates,
    });

    expect(states[DATE_TYPE.WINTER_FEE]).toMatchObject({
      owner: RS,
      isPublished: true,
    });
  });

  it("returns null state without a current season of the right type", () => {
    const park = { dateableId: 1 };

    const states = buildDateTypeStates({
      groupedDateRanges: groupRanges({ winter: [2026] }, 1),
      currentSeason: { regular, winter: null },
      dateableId: 1,
      ownerSeason: { park },
      dateable: park,
      publishStates: new Map([
        [getPublishStateKey(100, 1, DATE_TYPES.winter.id), true],
      ]),
    });

    expect(states[DATE_TYPE.WINTER_FEE].isPublished).toBeNull();
  });

  it("returns an empty object without grouped date ranges", () => {
    expect(
      buildDateTypeStates({
        groupedDateRanges: null,
        currentSeason: { regular, winter },
        dateableId: 1,
        ownerSeason: {},
        dateable: null,
        publishStates: new Map(),
      }),
    ).toEqual({});
  });
});

describe("addDateTypeStatesToParks", () => {
  it("adds states at park, feature and park area feature level", () => {
    const parkRegular2025 = {
      id: 1,
      seasonType: SEASON_TYPE.REGULAR,
      operatingYear: 2025,
    };
    const parkRegular2026 = {
      id: 2,
      seasonType: SEASON_TYPE.REGULAR,
      operatingYear: 2026,
    };
    const parkWinter = {
      id: 3,
      seasonType: SEASON_TYPE.WINTER,
      operatingYear: 2026,
    };
    const featureRegular = { id: 4, seasonType: SEASON_TYPE.REGULAR };
    const areaRegular = { id: 5, seasonType: SEASON_TYPE.REGULAR };

    const parks = [
      {
        dateableId: 10,
        seasons: [parkRegular2025, parkRegular2026, parkWinter],
        groupedDateRanges: groupRanges(
          { gate: [2025, 2026], tier1: [2026] },
          10,
        ),
        winterGroupedDateRanges: groupRanges({ winter: [2026] }, 10),
        features: [
          {
            dateableId: 20,
            inReservationSystem: true,
            currentSeason: { regular: featureRegular, winter: null },
            groupedDateRanges: groupRanges({ operation: [2026] }, 20),
          },
        ],
        parkAreas: [
          {
            inReservationSystem: true,
            currentSeason: { regular: areaRegular, winter: null },
            features: [
              {
                dateableId: 30,
                inReservationSystem: false,
                groupedDateRanges: groupRanges({ operation: [2026] }, 30),
              },
            ],
          },
        ],
      },
    ];

    const publishStates = new Map([
      // Only the current (2026) regular season counts for Park rows
      [getPublishStateKey(1, 10, DATE_TYPES.gate.id), true],
      [getPublishStateKey(2, 10, DATE_TYPES.tier1.id), true],
      [getPublishStateKey(3, 10, DATE_TYPES.winter.id), false],
      [getPublishStateKey(4, 20, DATE_TYPES.operation.id), true],
      [getPublishStateKey(5, 30, DATE_TYPES.operation.id), false],
    ]);

    const [park] = addDateTypeStatesToParks(parks, publishStates);

    expect(park.dateTypeStates[DATE_TYPE.PARK_GATE_OPEN]).toMatchObject({
      owner: IS,
      isPublished: null,
    });
    expect(park.dateTypeStates[DATE_TYPE.TIER_1]).toMatchObject({
      owner: RS,
      isPublished: true,
    });
    expect(park.winterDateTypeStates[DATE_TYPE.WINTER_FEE]).toMatchObject({
      owner: RS,
      isPublished: false,
    });
    expect(park.features[0].dateTypeStates[DATE_TYPE.OPERATION]).toMatchObject({
      owner: RS,
      isPublished: true,
    });
    // The Feature's own flag decides the owner, not the ParkArea's
    expect(
      park.parkAreas[0].features[0].dateTypeStates[DATE_TYPE.OPERATION],
    ).toEqual({
      dateTypeId: DATE_TYPES.operation.id,
      dateTypeNumber: DATE_TYPE.OPERATION,
      owner: IS,
      isPublished: false,
    });
  });

  it("gives calculated area Winter fee dates no owner", () => {
    const areaWinter = { id: 6, seasonType: SEASON_TYPE.WINTER };
    const parks = [
      {
        dateableId: 10,
        seasons: [],
        groupedDateRanges: {},
        winterGroupedDateRanges: {},
        features: [],
        parkAreas: [
          {
            currentSeason: { regular: null, winter: areaWinter },
            features: [
              {
                dateableId: 30,
                inReservationSystem: true,
                groupedDateRanges: groupRanges({ winter: [2026] }, 30),
              },
            ],
          },
        ],
      },
    ];

    const [park] = addDateTypeStatesToParks(parks, new Map());

    expect(park.dateTypeStates).toEqual({});
    expect(park.winterDateTypeStates).toEqual({});
    expect(
      park.parkAreas[0].features[0].dateTypeStates[DATE_TYPE.WINTER_FEE],
    ).toMatchObject({ owner: null, isPublished: null });
  });
});
