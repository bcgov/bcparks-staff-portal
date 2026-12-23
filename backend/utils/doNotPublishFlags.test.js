import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DateRange,
  DateType,
  DoNotPublishFlag,
  Feature,
  ParkArea,
  PublishingStatus,
  Season,
  SeasonChangeLog,
} from "../models/index.js";
import {
  getSeasonFlagKeys,
  setDoNotPublishFlags,
} from "./doNotPublishFlags.js";
import { addRevisions } from "./addRevisions.js";

vi.mock("../models/index.js", () => ({
  DateRange: { findAll: vi.fn() },
  DateType: { findByPk: vi.fn() },
  DoNotPublishFlag: { findAll: vi.fn() },
  Feature: { findOne: vi.fn() },
  ParkArea: { findAll: vi.fn() },
  PublishingStatus: { findAll: vi.fn() },
  Season: { update: vi.fn() },
  SeasonChangeLog: { create: vi.fn() },
}));

vi.mock("./addRevisions.js", () => ({ addRevisions: vi.fn() }));

const gateKey = { isGateDetail: true, dateableId: null, dateTypeId: null };
const operationKey = { isGateDetail: false, dateableId: 10, dateTypeId: 1 };
const reservationKey = { isGateDetail: false, dateableId: 10, dateTypeId: 2 };

let season;

/** A ready regular season with no flags or published dates. */
beforeEach(() => {
  vi.resetAllMocks();
  season = {
    id: 5,
    seasonType: "regular",
    status: "approved",
    readyToPublish: true,
  };
  PublishingStatus.findAll.mockResolvedValue([]);
  DoNotPublishFlag.findAll.mockResolvedValue([]);
  SeasonChangeLog.create.mockResolvedValue({ id: 77 });
  DateType.findByPk.mockResolvedValue({ name: "Operation" });
  Feature.findOne.mockResolvedValue({ name: "Campground" });
});

/**
 * Calls setDoNotPublishFlags with test defaults.
 * @param {Object} overrides Params to override
 * @returns {Promise<{readyToPublish: boolean}>} Result
 */
function setFlags(overrides) {
  return setDoNotPublishFlags({
    season,
    keys: [operationKey],
    doNotPublish: true,
    allDates: false,
    userId: 3,
    transaction: null,
    ...overrides,
  });
}

describe("getSeasonFlagKeys", () => {
  it("returns distinct date ranges keys without park areas, plus the gate", async () => {
    DateRange.findAll.mockResolvedValue([
      { dateableId: 10, dateTypeId: 1 },
      { dateableId: 10, dateTypeId: 1 },
      { dateableId: 10, dateTypeId: 2 },
      { dateableId: 20, dateTypeId: 1 },
    ]);
    ParkArea.findAll.mockResolvedValue([{ dateableId: 20 }]);

    expect(await getSeasonFlagKeys(season)).toEqual([
      operationKey,
      reservationKey,
      gateKey,
    ]);
  });

  it("leaves out the gate for winter seasons", async () => {
    DateRange.findAll.mockResolvedValue([{ dateableId: 10, dateTypeId: 1 }]);
    ParkArea.findAll.mockResolvedValue([]);

    expect(
      await getSeasonFlagKeys({ ...season, seasonType: "winter" }),
    ).toEqual([operationKey]);
  });
});

describe("setDoNotPublishFlags", () => {
  it("adds a revision, logs the change and clears readyToPublish", async () => {
    const result = await setFlags({ notes: "  Waiting on staff  " });

    expect(result).toEqual({ readyToPublish: false });
    expect(SeasonChangeLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        notes:
          "'Campground: Operation' marked 'Do not publish'\nWaiting on staff",
        statusOldValue: "approved",
        statusNewValue: "approved",
        readyToPublishOldValue: true,
        readyToPublishNewValue: false,
      }),
      expect.anything(),
    );
    expect(addRevisions).toHaveBeenCalledWith(
      DoNotPublishFlag,
      [
        {
          key: { seasonId: 5, ...operationKey },
          data: { doNotPublish: true, userId: 3, seasonChangeLogId: 77 },
        },
      ],
      null,
    );
    expect(Season.update).toHaveBeenCalledWith(
      { readyToPublish: false },
      expect.objectContaining({ where: { id: 5 } }),
    );
  });

  it("stays not ready while another key is flagged", async () => {
    season.readyToPublish = false;
    DoNotPublishFlag.findAll.mockResolvedValue([
      { id: 1, ...operationKey, revisionNumber: 2, doNotPublish: true },
      { id: 2, ...gateKey, revisionNumber: 1, doNotPublish: true },
    ]);

    const result = await setFlags({ doNotPublish: false });

    expect(result).toEqual({ readyToPublish: false });
    expect(addRevisions).toHaveBeenCalledWith(
      DoNotPublishFlag,
      [
        {
          key: { seasonId: 5, ...operationKey },
          data: expect.objectContaining({ doNotPublish: false }),
        },
      ],
      null,
    );
    expect(Season.update).not.toHaveBeenCalled();
  });

  it("refuses to flag a single published key", async () => {
    PublishingStatus.findAll.mockResolvedValue([operationKey]);

    await expect(setFlags()).rejects.toMatchObject({ status: 409 });
    expect(SeasonChangeLog.create).not.toHaveBeenCalled();
  });

  it("skips published and unchanged keys when flagging all dates", async () => {
    PublishingStatus.findAll.mockResolvedValue([gateKey]);
    DoNotPublishFlag.findAll.mockResolvedValue([
      { id: 1, ...reservationKey, revisionNumber: 1, doNotPublish: true },
    ]);

    await setFlags({
      keys: [operationKey, reservationKey, gateKey],
      allDates: true,
    });

    expect(SeasonChangeLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ notes: "All dates marked 'Do not publish'" }),
      expect.anything(),
    );
    expect(addRevisions.mock.calls[0][1].map(({ key }) => key)).toEqual([
      { seasonId: 5, ...operationKey },
    ]);
  });

  it("skips the change log when logChange is false", async () => {
    const result = await setFlags({ allDates: true, logChange: false });

    expect(result).toEqual({ readyToPublish: false });
    expect(SeasonChangeLog.create).not.toHaveBeenCalled();
    // The revision still gets written, with no change log to link to
    expect(addRevisions).toHaveBeenCalledWith(
      DoNotPublishFlag,
      [
        {
          key: { seasonId: 5, ...operationKey },
          data: { doNotPublish: true, userId: 3, seasonChangeLogId: null },
        },
      ],
      null,
    );
    expect(Season.update).toHaveBeenCalledWith(
      { readyToPublish: false },
      expect.objectContaining({ where: { id: 5 } }),
    );
  });

  it("writes nothing when nothing changes and there's no note", async () => {
    DoNotPublishFlag.findAll.mockResolvedValue([
      { id: 1, ...operationKey, revisionNumber: 1, doNotPublish: true },
    ]);
    season.readyToPublish = false;

    expect(await setFlags()).toEqual({ readyToPublish: false });
    expect(SeasonChangeLog.create).not.toHaveBeenCalled();
    expect(addRevisions).not.toHaveBeenCalled();
  });

  it("labels park dates with the date type and gate hours by name", async () => {
    Feature.findOne.mockResolvedValue(null);
    DateType.findByPk.mockResolvedValue({ name: "Tier 1" });

    await setFlags({ doNotPublish: false, notes: "note" });
    expect(SeasonChangeLog.create.mock.calls[0][0].notes).toBe(
      "'Tier 1' marked 'Ready to publish'\nnote",
    );

    await setFlags({ keys: [gateKey] });
    expect(SeasonChangeLog.create.mock.calls[1][0].notes).toBe(
      "'Gate hours' marked 'Do not publish'",
    );
  });
});
