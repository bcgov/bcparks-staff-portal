import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DateRange,
  DateRangeAnnual,
  Feature,
  Park,
  ParkArea,
  Season,
  SeasonChangeLog,
} from "../../models/index.js";
import * as STATUS from "../../constants/seasonStatus.js";
import * as SEASON_TYPE from "../../constants/seasonType.js";
import { queueStrapiTask } from "../../utils/strapi/strapiTaskQueue.js";
import {
  addPublishingRevisions,
  getPublishedSeasonIds,
  lockPublishingState,
  retireUnsentKeys,
} from "../../utils/publishingStatus.js";
import router from "./publish.js";

/** Capture route handlers without starting an HTTP server. */
vi.mock("express", () => ({
  Router: vi.fn(() => ({ get: vi.fn(), post: vi.fn() })),
}));

/** Keep the async route awaitable for focused handler tests. */
vi.mock("express-async-handler", () => ({ default: (handler) => handler }));

/** Permissions are outside this audit-snapshot regression's scope. */
vi.mock("../../middleware/permissions.js", () => ({
  checkPermissions: vi.fn(),
}));

vi.mock("../../models/index.js", () => ({
  Season: { findAll: vi.fn(), update: vi.fn() },
  DateRange: { findAll: vi.fn() },
  DateRangeAnnual: { findAll: vi.fn() },
  DateType: {},
  Dateable: {},
  Feature: { findAll: vi.fn() },
  FeatureType: {},
  GateDetail: {},
  Park: { findAll: vi.fn() },
  ParkArea: { findAll: vi.fn() },
  User: {},
  SeasonChangeLog: { bulkCreate: vi.fn() },
}));

vi.mock("../../utils/strapi/strapiTaskQueue.js", () => ({
  queueStrapiTask: vi.fn(),
}));

const transaction = vi.hoisted(() => ({ id: "transaction" }));

/** Run managed transactions without a database. */
vi.mock("../../db/connection.js", () => ({
  default: { transaction: vi.fn((callback) => callback(transaction)) },
}));

vi.mock("../../utils/publishingStatus.js", () => ({
  getPublishedSeasonIds: vi.fn(),
  addPublishingRevisions: vi.fn(),
  retireUnsentKeys: vi.fn(),
  lockPublishingState: vi.fn(),
}));

const gateDetail = {
  id: 96,
  publishableId: 84,
  hasGate: false,
  gateOpenTime: null,
  gateCloseTime: null,
  gateOpensAtDawn: false,
  gateClosesAtDusk: false,
  gateOpen24Hours: true,
};

const publishHandler = router.post.mock.calls
  .find(([path]) => path === "/publish-to-api/")
  .at(-1);

const readyToPublishHandler = router.get.mock.calls
  .find(([path]) => path === "/ready-to-publish")
  .at(-1);

/**
 * Wraps a plain object like a Sequelize instance for the ready-to-publish handler.
 * Only ParkArea and Feature rows are instances; Park rows are queried with `raw: true`.
 * @param {Object} data the model values
 * @returns {Object} the values plus a toJSON method
 */
function modelRow(data) {
  return { ...data, toJSON: () => data };
}

/** Reset model responses while retaining the registered route handler. */
beforeEach(() => {
  vi.clearAllMocks();
  DateRange.findAll.mockResolvedValue([]);
  DateRangeAnnual.findAll.mockResolvedValue([]);
  getPublishedSeasonIds.mockResolvedValue(new Set());
  // One change log per season, with an ID based on the season ID
  SeasonChangeLog.bulkCreate.mockImplementation(async (rows) =>
    rows.map((row) => ({ id: row.seasonId * 10, seasonId: row.seasonId })),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("publish gate snapshots", () => {
  it.each(["park", "parkArea", "feature"])(
    "logs complete database gate values for %s instead of an incomplete prior log",
    async (entityType) => {
      const entity = {
        orcs: "123",
        orcsAreaNumber: "123-1",
        orcsFeatureNumber: "123-2",
        dateableId: 12,
        gateDetails: {
          ...gateDetail,
          toJSON: vi.fn().mockReturnValue(gateDetail),
        },
        getFeatures: vi.fn().mockResolvedValue([]),
      };
      const season = {
        id: 1,
        publishableId: 84,
        operatingYear: 2026,
        seasonType: SEASON_TYPE.REGULAR,
        status: STATUS.APPROVED,
        readyToPublish: true,
        [entityType]: entity,
      };

      Season.findAll.mockResolvedValueOnce([season]);
      const res = { send: vi.fn() };

      await publishHandler({ body: { seasonIds: [1] }, user: { id: 2 } }, res);

      const query = Season.findAll.mock.calls[0][0];

      for (const association of query.include) {
        expect(association.include[0].attributes).toEqual(
          Object.keys(gateDetail),
        );
      }
      expect(entity.gateDetails.toJSON).toHaveBeenCalled();
      // Publishing no longer changes the season status
      expect(Season.update).not.toHaveBeenCalled();
      expect(SeasonChangeLog.bulkCreate).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            seasonId: 1,
            statusOldValue: STATUS.APPROVED,
            statusNewValue: STATUS.APPROVED,
            readyToPublishOldValue: true,
            readyToPublishNewValue: true,
            gateDetailOldValue: gateDetail,
            gateDetailNewValue: gateDetail,
          }),
        ],
        expect.objectContaining({ transaction }),
      );
      expect(queueStrapiTask).toHaveBeenCalledOnce();
      expect(res.send).toHaveBeenCalledOnce();
    },
  );

  it.each([SEASON_TYPE.REGULAR, SEASON_TYPE.WINTER])(
    "logs null for %s seasons with no applicable gate snapshot",
    async (seasonType) => {
      Season.findAll.mockResolvedValueOnce([
        {
          id: 1,
          operatingYear: 2026,
          seasonType,
          park: {
            orcs: "123",
            gateDetails:
              seasonType === SEASON_TYPE.WINTER
                ? {
                    ...gateDetail,
                    toJSON: vi.fn().mockReturnValue(gateDetail),
                  }
                : null,
          },
        },
      ]);
      const res = { send: vi.fn() };

      await publishHandler({ body: { seasonIds: [1] }, user: { id: 2 } }, res);

      expect(SeasonChangeLog.bulkCreate).toHaveBeenCalledWith(
        [
          expect.objectContaining({
            gateDetailOldValue: null,
            gateDetailNewValue: null,
          }),
        ],
        expect.anything(),
      );
    },
  );
});

describe("publish payload gate info", () => {
  it.each([
    ["park", { orcs: 123 }],
    ["parkArea", { orcsAreaNumber: "123-1" }],
    ["feature", { orcsFeatureNumber: "123-2" }],
  ])(
    "includes gateInfo for regular %s seasons and omits it for winter",
    async (entityType, expectedKey) => {
      const entity = {
        orcs: "123",
        orcsAreaNumber: "123-1",
        orcsFeatureNumber: "123-2",
        dateableId: 12,
        gateDetails: {
          ...gateDetail,
          toJSON: vi.fn().mockReturnValue(gateDetail),
        },
        getFeatures: vi.fn().mockResolvedValue([]),
      };

      Season.findAll.mockResolvedValueOnce([
        {
          id: 1,
          operatingYear: 2026,
          seasonType: SEASON_TYPE.REGULAR,
          [entityType]: entity,
        },
        {
          id: 2,
          operatingYear: 2026,
          seasonType: SEASON_TYPE.WINTER,
          [entityType]: entity,
        },
      ]);
      const res = { send: vi.fn() };

      await publishHandler(
        { body: { seasonIds: [1, 2] }, user: { id: 2 } },
        res,
      );

      const [regularItem, winterItem] =
        queueStrapiTask.mock.calls[0][0].jsonData;

      expect(regularItem).toMatchObject({
        ...expectedKey,
        seasonType: SEASON_TYPE.REGULAR,
        gateInfo: {
          hasGate: false,
          gateOpenTime: null,
          gateCloseTime: null,
          gateOpensAtDawn: false,
          gateClosesAtDusk: false,
          gateOpen24Hours: true,
          gateNote: "",
        },
      });
      expect(winterItem).toMatchObject({
        ...expectedKey,
        seasonType: SEASON_TYPE.WINTER,
      });
      expect(winterItem).not.toHaveProperty("gateInfo");
      expect(res.send).toHaveBeenCalledOnce();
    },
  );
});

describe("training environment", () => {
  it("publishes seasons locally without queuing a Strapi task", async () => {
    vi.stubEnv("BCPARKS_ENVIRONMENT", "training");

    Season.findAll.mockResolvedValueOnce([
      {
        id: 1,
        operatingYear: 2026,
        seasonType: SEASON_TYPE.REGULAR,
        status: STATUS.APPROVED,
        park: { orcs: "123", gateDetails: null },
      },
    ]);
    const res = { send: vi.fn() };

    await publishHandler({ body: { seasonIds: [1] }, user: { id: 2 } }, res);

    expect(queueStrapiTask).not.toHaveBeenCalled();
    expect(SeasonChangeLog.bulkCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          seasonId: 1,
          statusNewValue: STATUS.APPROVED,
        }),
      ],
      expect.anything(),
    );
    // The publish is still recorded, so the season leaves the Publish tab
    expect(addPublishingRevisions).toHaveBeenCalledWith(
      [expect.objectContaining({ seasonId: 1, isGateDetail: true })],
      { userId: 2, transaction },
    );
    expect(res.send).toHaveBeenCalledOnce();
  });
});

/**
 * Builds a DateRange row as the publish query returns it.
 * @param {number} id DateRange ID
 * @param {number} dateTypeId DateType ID
 * @param {number} dateTypeNumber DateType number from Strapi
 * @param {string|null} start Start date (YYYY-MM-DD), or null for a blank range
 * @param {string|null} end End date (YYYY-MM-DD), or null for a blank range
 * @returns {Object} DateRange row
 */
function dateRangeRow(id, dateTypeId, dateTypeNumber, start, end) {
  return {
    id,
    dateTypeId,
    // Local midnight, the way Sequelize returns DATEONLY values as Dates
    startDate: start ? new Date(`${start}T00:00:00`) : null,
    endDate: end ? new Date(`${end}T00:00:00`) : null,
    dateType: { id: dateTypeId, dateTypeNumber },
  };
}

/**
 * Returns the formatted DateRange that publish sends for a row.
 * @param {number} id DateRange ID
 * @param {number} dateTypeNumber DateType number from Strapi
 * @param {string|null} startDate Start date (YYYY-MM-DD) or null
 * @param {string|null} endDate End date (YYYY-MM-DD) or null
 * @returns {Object} Formatted DateRange
 */
function sentRange(id, dateTypeNumber, startDate, endDate) {
  return {
    id,
    isActive: true,
    isDateAnnual: false,
    startDate,
    endDate,
    dateTypeNumber,
  };
}

describe("publish state", () => {
  it("records one published revision per date type sent, plus the gate hours", async () => {
    DateRange.findAll.mockResolvedValueOnce([
      dateRangeRow(1, 5, 1, "2026-05-01", "2026-05-31"),
      dateRangeRow(2, 5, 1, "2026-07-01", "2026-07-31"),
      // Blank date types are published too, to clear the dates in Strapi
      dateRangeRow(3, 6, 6, null, null),
    ]);
    Season.findAll.mockResolvedValueOnce([
      {
        id: 1,
        operatingYear: 2026,
        seasonType: SEASON_TYPE.REGULAR,
        status: STATUS.APPROVED,
        readyToPublish: true,
        park: {
          orcs: "123",
          dateableId: 12,
          gateDetails: {
            ...gateDetail,
            toJSON: vi.fn().mockReturnValue(gateDetail),
          },
        },
      },
    ]);
    const res = { send: vi.fn() };

    await publishHandler({ body: { seasonIds: [1] }, user: { id: 2 } }, res);

    const { gateInfo } = queueStrapiTask.mock.calls[0][0].jsonData[0];

    expect(addPublishingRevisions).toHaveBeenCalledOnce();
    expect(addPublishingRevisions).toHaveBeenCalledWith(
      [
        {
          seasonId: 1,
          isGateDetail: false,
          dateableId: 12,
          dateTypeId: 5,
          isPublished: true,
          publishedData: [
            sentRange(1, 1, "2026-05-01", "2026-05-31"),
            sentRange(2, 1, "2026-07-01", "2026-07-31"),
          ],
          seasonChangeLogId: 10,
        },
        {
          seasonId: 1,
          isGateDetail: false,
          dateableId: 12,
          dateTypeId: 6,
          isPublished: true,
          publishedData: [sentRange(3, 6, null, null)],
          seasonChangeLogId: 10,
        },
        {
          seasonId: 1,
          isGateDetail: true,
          isPublished: true,
          publishedData: gateInfo,
          seasonChangeLogId: 10,
        },
      ],
      { userId: 2, transaction },
    );
    // Keys the form no longer sends are retired, before the new revisions
    expect(retireUnsentKeys).toHaveBeenCalledWith(
      [1],
      addPublishingRevisions.mock.calls[0][0],
      { transaction },
    );
    expect(retireUnsentKeys.mock.invocationCallOrder[0]).toBeLessThan(
      addPublishingRevisions.mock.invocationCallOrder[0],
    );
    // The payload is read with the connection that holds the season locks
    expect(DateRange.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ transaction }),
    );
    expect(DateRangeAnnual.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ transaction }),
    );
    expect(res.send).toHaveBeenCalledOnce();
  });

  it("records a Park Area's Feature date types and the Area's gate hours", async () => {
    const getFeatures = vi
      .fn()
      .mockResolvedValue([{ orcsFeatureNumber: "123-2", dateableId: 31 }]);

    DateRange.findAll.mockImplementation(async ({ where }) =>
      where.dateableId === 31
        ? [dateRangeRow(7, 6, 6, "2026-05-01", "2026-09-30")]
        : [],
    );
    Season.findAll.mockResolvedValueOnce([
      {
        id: 4,
        operatingYear: 2026,
        seasonType: SEASON_TYPE.REGULAR,
        status: STATUS.APPROVED,
        parkArea: {
          orcsAreaNumber: "123-1",
          dateableId: 30,
          gateDetails: null,
          getFeatures,
        },
      },
    ]);
    const res = { send: vi.fn() };

    await publishHandler({ body: { seasonIds: [4] }, user: { id: 2 } }, res);

    expect(getFeatures).toHaveBeenCalledWith(
      expect.objectContaining({ transaction }),
    );

    expect(addPublishingRevisions).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          seasonId: 4,
          isGateDetail: false,
          dateableId: 31,
          dateTypeId: 6,
          seasonChangeLogId: 40,
        }),
        expect.objectContaining({
          seasonId: 4,
          isGateDetail: true,
          seasonChangeLogId: 40,
        }),
      ],
      expect.anything(),
    );
  });

  it("records no gate hours for winter seasons", async () => {
    Season.findAll.mockResolvedValueOnce([
      {
        id: 1,
        operatingYear: 2026,
        seasonType: SEASON_TYPE.WINTER,
        status: STATUS.APPROVED,
        park: { orcs: "123", gateDetails: null },
      },
    ]);
    const res = { send: vi.fn() };

    await publishHandler({ body: { seasonIds: [1] }, user: { id: 2 } }, res);

    expect(addPublishingRevisions).toHaveBeenCalledWith([], expect.anything());
    // A season that sends nothing retires all of its keys
    expect(retireUnsentKeys).toHaveBeenCalledWith([1], [], { transaction });
  });

  it("skips seasons that are already published", async () => {
    getPublishedSeasonIds.mockResolvedValueOnce(new Set([1]));
    Season.findAll.mockResolvedValueOnce([
      {
        id: 1,
        operatingYear: 2026,
        seasonType: SEASON_TYPE.REGULAR,
        status: STATUS.APPROVED,
        park: { orcs: "111", gateDetails: null },
      },
      {
        id: 2,
        operatingYear: 2026,
        seasonType: SEASON_TYPE.REGULAR,
        status: STATUS.APPROVED,
        park: { orcs: "222", gateDetails: null },
      },
    ]);
    const res = { send: vi.fn() };

    await publishHandler({ body: { seasonIds: [1, 2] }, user: { id: 2 } }, res);

    // The publish state lock is taken exclusively before checking which
    // seasons can be published, in the transaction that records the publish
    expect(lockPublishingState).toHaveBeenCalledWith(transaction, {
      exclusive: true,
    });
    expect(lockPublishingState.mock.invocationCallOrder[0]).toBeLessThan(
      Season.findAll.mock.invocationCallOrder[0],
    );
    expect(Season.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ transaction }),
    );
    expect(getPublishedSeasonIds).toHaveBeenCalledWith([1, 2], { transaction });
    expect(
      queueStrapiTask.mock.calls[0][0].jsonData.map((item) => item.orcs),
    ).toEqual([222]);
    expect(SeasonChangeLog.bulkCreate).toHaveBeenCalledWith(
      [expect.objectContaining({ seasonId: 2 })],
      expect.anything(),
    );
    expect(addPublishingRevisions).toHaveBeenCalledWith(
      [expect.objectContaining({ seasonId: 2 })],
      expect.anything(),
    );
    // Already-published seasons keep their publish state
    expect(retireUnsentKeys).toHaveBeenCalledWith(
      [2],
      expect.anything(),
      expect.anything(),
    );
  });

  it("returns an error and records nothing when every season is already published", async () => {
    getPublishedSeasonIds.mockResolvedValueOnce(new Set([1]));
    Season.findAll.mockResolvedValueOnce([
      {
        id: 1,
        operatingYear: 2026,
        seasonType: SEASON_TYPE.REGULAR,
        status: STATUS.APPROVED,
        park: { orcs: "111", gateDetails: null },
      },
    ]);
    const json = vi.fn();
    const res = { status: vi.fn(() => ({ json })), send: vi.fn() };

    await publishHandler({ body: { seasonIds: [1] }, user: { id: 2 } }, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(queueStrapiTask).not.toHaveBeenCalled();
    expect(SeasonChangeLog.bulkCreate).not.toHaveBeenCalled();
    expect(addPublishingRevisions).not.toHaveBeenCalled();
    expect(retireUnsentKeys).not.toHaveBeenCalled();
  });
});

describe("ready-to-publish rows", () => {
  it("returns separate rows for standalone Features in the same park and year", async () => {
    const park = { id: 1, name: "Test Park" };
    const featureType = { featureTypeNumber: 6 };

    Season.findAll.mockResolvedValueOnce([
      {
        id: 10,
        publishableId: 100,
        operatingYear: 2026,
        readyToPublish: true,
        seasonType: SEASON_TYPE.REGULAR,
      },
      {
        id: 11,
        publishableId: 101,
        operatingYear: 2026,
        readyToPublish: true,
        seasonType: SEASON_TYPE.REGULAR,
      },
      {
        id: 12,
        publishableId: 102,
        operatingYear: 2026,
        readyToPublish: true,
        seasonType: SEASON_TYPE.REGULAR,
      },
    ]);
    Park.findAll.mockResolvedValueOnce([]);
    ParkArea.findAll.mockResolvedValueOnce([
      modelRow({
        id: 5,
        publishableId: 102,
        name: "North Area",
        park,
        features: [
          { id: 3, name: "Loop B", featureType },
          { id: 4, name: "Loop A", featureType },
        ],
      }),
    ]);
    Feature.findAll.mockResolvedValueOnce(
      [
        { id: 1, publishableId: 100, name: "Beach Campground" },
        { id: 2, publishableId: 101, name: "Alpine Campground" },
      ].map((feature) =>
        modelRow({ ...feature, park, parkArea: null, featureType }),
      ),
    );
    const res = { send: vi.fn() };

    await readyToPublishHandler({}, res);

    const { seasons } = res.send.mock.calls[0][0];

    expect(
      seasons.map(({ id, featureNames }) => ({ id, featureNames })),
    ).toEqual([
      { id: 11, featureNames: ["Alpine Campground"] },
      { id: 10, featureNames: ["Beach Campground"] },
      { id: 12, featureNames: ["Loop A", "Loop B"] },
    ]);
  });

  it("returns Park seasons from plain (raw) Park rows", async () => {
    Season.findAll.mockResolvedValueOnce([
      {
        id: 20,
        publishableId: 200,
        operatingYear: 2026,
        readyToPublish: true,
        seasonType: SEASON_TYPE.REGULAR,
      },
      {
        id: 21,
        publishableId: 200,
        operatingYear: 2026,
        readyToPublish: false,
        seasonType: SEASON_TYPE.WINTER,
      },
    ]);
    Park.findAll.mockResolvedValueOnce([
      { id: 7, publishableId: 200, name: "Golden Ears Park" },
    ]);
    ParkArea.findAll.mockResolvedValueOnce([]);
    Feature.findAll.mockResolvedValueOnce([]);
    const res = { send: vi.fn() };

    await readyToPublishHandler({}, res);

    // Park rows are plain objects, so the handler must request them with raw: true
    expect(Park.findAll).toHaveBeenCalledWith(
      expect.objectContaining({ raw: true }),
    );

    const { seasons } = res.send.mock.calls[0][0];
    const [regularRow, winterRow] = [20, 21].map((id) =>
      seasons.find((season) => season.id === id),
    );
    const parkRow = {
      parkName: "Golden Ears Park",
      parkAreaName: "-",
      publishableType: "park",
      featureNames: [],
    };

    expect(seasons).toHaveLength(2);
    expect(regularRow).toMatchObject({
      ...parkRow,
      displayOperatingYear: "2026 Tiers and gate",
      readyToPublish: true,
      seasonType: SEASON_TYPE.REGULAR,
    });
    expect(winterRow).toMatchObject({
      ...parkRow,
      displayOperatingYear: "2026 – 2027 Winter fee",
      readyToPublish: false,
      seasonType: SEASON_TYPE.WINTER,
    });
  });

  it("leaves out approved seasons that are already published", async () => {
    Season.findAll.mockResolvedValueOnce([
      {
        id: 20,
        publishableId: 200,
        operatingYear: 2026,
        readyToPublish: true,
        seasonType: SEASON_TYPE.REGULAR,
      },
      {
        id: 21,
        publishableId: 200,
        operatingYear: 2026,
        readyToPublish: true,
        seasonType: SEASON_TYPE.WINTER,
      },
    ]);
    getPublishedSeasonIds.mockResolvedValueOnce(new Set([20]));
    Park.findAll.mockResolvedValueOnce([
      { id: 7, publishableId: 200, name: "Golden Ears Park" },
    ]);
    ParkArea.findAll.mockResolvedValueOnce([]);
    Feature.findAll.mockResolvedValueOnce([]);
    const res = { send: vi.fn() };

    await readyToPublishHandler({}, res);

    const { seasons } = res.send.mock.calls[0][0];

    expect(getPublishedSeasonIds).toHaveBeenCalledWith([20, 21]);
    expect(seasons.map((season) => season.id)).toEqual([21]);
  });
});
