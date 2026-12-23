import { beforeEach, describe, expect, it, vi } from "vitest";
import { DateRange, DateType } from "../models/index.js";
import hasDateRangeChanges, {
  getChangedDateRangeKeys,
} from "./hasDateRangeChanges.js";

vi.mock("../models/index.js", () => ({
  DateRange: { findAll: vi.fn() },
  DateType: { findOne: vi.fn() },
}));

const operation = {
  id: 1,
  dateableId: 10,
  dateTypeId: 1,
  startDate: "2027-05-01",
  endDate: "2027-09-30",
};
const reservation = {
  id: 2,
  dateableId: 10,
  dateTypeId: 2,
  startDate: "2027-06-01",
  endDate: "2027-09-01",
};

/**
 * Calls getChangedDateRangeKeys for season 5.
 * @param {Object} overrides dateRanges and deletedDateRangeIds
 * @returns {Promise<Array>} Changed keys
 */
function changedKeys(overrides) {
  return getChangedDateRangeKeys({
    seasonId: 5,
    dateRanges: [],
    deletedDateRangeIds: [],
    transaction: null,
    ...overrides,
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  DateRange.findAll.mockResolvedValue([operation, reservation]);
});

describe("getChangedDateRangeKeys", () => {
  it("returns nothing when ranges are saved with their stored values", async () => {
    expect(
      await changedKeys({ dateRanges: [{ ...operation }, { ...reservation }] }),
    ).toEqual([]);
  });

  it("returns the key of an updated range once", async () => {
    expect(
      await changedKeys({
        dateRanges: [
          { ...operation, endDate: "2027-10-01" },
          { ...operation, startDate: "2027-04-01" },
        ],
      }),
    ).toEqual([{ dateableId: 10, dateTypeId: 1 }]);
  });

  it("returns nothing when only the dateableId differs", async () => {
    expect(
      await changedKeys({ dateRanges: [{ ...operation, dateableId: 20 }] }),
    ).toEqual([]);
  });

  it("returns the keys of new and deleted ranges", async () => {
    expect(
      await changedKeys({
        dateRanges: [{ dateableId: 30, dateTypeId: 1, startDate: null }],
        deletedDateRangeIds: [2, 999],
      }),
    ).toEqual([
      { dateableId: 30, dateTypeId: 1 },
      { dateableId: 10, dateTypeId: 2 },
    ]);
  });
});

describe("hasDateRangeChanges", () => {
  it("returns whether ranges of the given date type changed", async () => {
    const params = {
      seasonId: 5,
      dateRanges: [{ ...reservation, endDate: "2027-09-15" }],
      deletedDateRangeIds: [],
      transaction: null,
    };

    DateType.findOne.mockResolvedValueOnce({ id: 1 });
    expect(await hasDateRangeChanges({ ...params, dateTypeNumber: 1 })).toBe(
      false,
    );

    DateType.findOne.mockResolvedValueOnce({ id: 2 });
    expect(await hasDateRangeChanges({ ...params, dateTypeNumber: 2 })).toBe(
      true,
    );
  });

  it("returns false when the date type doesn't exist", async () => {
    DateType.findOne.mockResolvedValue(null);

    expect(
      await hasDateRangeChanges({
        seasonId: 5,
        dateTypeNumber: 99,
        dateRanges: [{ dateableId: 10, dateTypeId: 1 }],
        deletedDateRangeIds: [],
        transaction: null,
      }),
    ).toBe(false);
  });
});
