import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DateRange,
  Feature,
  Park,
  ParkArea,
  Season,
  SeasonChangeLog,
} from "../../models/index.js";
import * as STATUS from "../../constants/seasonStatus.js";
import * as SEASON_TYPE from "../../constants/seasonType.js";
import { queueStrapiTask } from "../../utils/strapi/strapiTaskQueue.js";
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
  DateRangeAnnual: {},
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
        [entityType]: entity,
      };

      Season.findAll.mockResolvedValueOnce([season]).mockResolvedValueOnce([
        {
          id: 1,
          changeLogs: [{ gateDetailNewValue: { id: 96, publishableId: 84 } }],
        },
      ]);
      const res = { send: vi.fn() };

      await publishHandler({ body: { seasonIds: [1] }, user: { id: 2 } }, res);

      const query = Season.findAll.mock.calls[0][0];

      for (const association of query.include) {
        expect(association.include[0].attributes).toEqual(
          Object.keys(gateDetail),
        );
      }
      expect(
        entity.gateDetails.toJSON.mock.invocationCallOrder[0],
      ).toBeLessThan(Season.update.mock.invocationCallOrder[0]);
      expect(SeasonChangeLog.bulkCreate).toHaveBeenCalledWith([
        expect.objectContaining({
          seasonId: 1,
          statusOldValue: STATUS.APPROVED,
          statusNewValue: STATUS.PUBLISHED,
          gateDetailOldValue: gateDetail,
          gateDetailNewValue: gateDetail,
        }),
      ]);
      expect(queueStrapiTask).toHaveBeenCalledOnce();
      expect(res.send).toHaveBeenCalledOnce();
    },
  );

  it.each([SEASON_TYPE.REGULAR, SEASON_TYPE.WINTER])(
    "logs null for %s seasons with no applicable gate snapshot",
    async (seasonType) => {
      Season.findAll
        .mockResolvedValueOnce([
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
        ])
        .mockResolvedValueOnce([
          { id: 1, changeLogs: [{ gateDetailNewValue: gateDetail }] },
        ]);
      const res = { send: vi.fn() };

      await publishHandler({ body: { seasonIds: [1] }, user: { id: 2 } }, res);

      expect(SeasonChangeLog.bulkCreate).toHaveBeenCalledWith([
        expect.objectContaining({
          gateDetailOldValue: null,
          gateDetailNewValue: null,
        }),
      ]);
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

      Season.findAll
        .mockResolvedValueOnce([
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
        ])
        .mockResolvedValueOnce([
          { id: 1, changeLogs: [] },
          { id: 2, changeLogs: [] },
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

    Season.findAll
      .mockResolvedValueOnce([
        {
          id: 1,
          operatingYear: 2026,
          seasonType: SEASON_TYPE.REGULAR,
          park: { orcs: "123", gateDetails: null },
        },
      ])
      .mockResolvedValueOnce([{ id: 1, changeLogs: [] }]);
    const res = { send: vi.fn() };

    await publishHandler({ body: { seasonIds: [1] }, user: { id: 2 } }, res);

    expect(queueStrapiTask).not.toHaveBeenCalled();
    expect(Season.update).toHaveBeenCalledWith(
      { status: STATUS.PUBLISHED },
      expect.anything(),
    );
    expect(SeasonChangeLog.bulkCreate).toHaveBeenCalledWith([
      expect.objectContaining({
        seasonId: 1,
        statusNewValue: STATUS.PUBLISHED,
      }),
    ]);
    expect(res.send).toHaveBeenCalledOnce();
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
});
