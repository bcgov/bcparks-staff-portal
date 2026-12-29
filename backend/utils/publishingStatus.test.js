import { beforeEach, describe, expect, it, vi } from "vitest";
import { Op } from "sequelize";
import { PublishingStatus } from "../models/index.js";
import {
  addPublishingRevisions,
  getPublishedSeasonIds,
  isSeasonPublished,
  lockPublishingState,
  markSeasonsUnpublished,
  retireUnsentKeys,
} from "./publishingStatus.js";

// The transaction a write starts when it isn't given one
const ownTransaction = vi.hoisted(() => ({ id: "own transaction" }));

vi.mock("../models/index.js", () => ({
  PublishingStatus: {
    findAll: vi.fn(),
    update: vi.fn(),
    bulkCreate: vi.fn(async (rows) => rows),
    sequelize: {
      transaction: vi.fn((callback) => callback(ownTransaction)),
      query: vi.fn(),
    },
  },
}));

const transaction = { id: "transaction" };

/**
 * Asserts that the shared publish state lock was taken in the transaction,
 * before any publish state was read.
 * @param {Object} expectedTransaction Transaction expected to hold the lock
 * @returns {void}
 */
function expectSharedLock(expectedTransaction) {
  expect(PublishingStatus.sequelize.query).toHaveBeenCalledWith(
    "SELECT pg_advisory_xact_lock_shared(:key)",
    {
      replacements: { key: expect.any(Number) },
      transaction: expectedTransaction,
    },
  );
  expect(
    PublishingStatus.sequelize.query.mock.invocationCallOrder[0],
  ).toBeLessThan(PublishingStatus.findAll.mock.invocationCallOrder[0]);
}

/**
 * Builds a latest PublishingStatus row as getLatestRevisions reads it.
 * @param {Object} values Row values to override
 * @returns {Object} Plain row
 */
function latestRow(values) {
  return {
    id: 1,
    seasonId: 1,
    isGateDetail: false,
    dateableId: 10,
    dateTypeId: 5,
    revisionNumber: 1,
    isPublished: true,
    ...values,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getPublishedSeasonIds", () => {
  it("returns seasons whose latest revisions are all published", async () => {
    PublishingStatus.findAll.mockResolvedValueOnce([
      // Season 1: everything published
      latestRow({ id: 1, seasonId: 1, dateTypeId: 5 }),
      latestRow({
        id: 2,
        seasonId: 1,
        isGateDetail: true,
        dateableId: null,
        dateTypeId: null,
      }),
      // Season 2: one date type edited since it was published
      latestRow({ id: 3, seasonId: 2, dateTypeId: 5 }),
      latestRow({ id: 4, seasonId: 2, dateTypeId: 6, isPublished: false }),
      // Season 3: edited since it was published
      latestRow({ id: 5, seasonId: 3, isPublished: false }),
    ]);

    const result = await getPublishedSeasonIds([1, 2, 3, 4], { transaction });

    // Season 4 has no publish state, so it was never published
    expect(result).toEqual(new Set([1]));
    expect(PublishingStatus.findAll).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          seasonId: { [Op.in]: [1, 2, 3, 4] },
          isLatestRevision: true,
        },
        transaction,
      }),
    );
  });

  it("doesn't query for an empty list", async () => {
    expect(await getPublishedSeasonIds([])).toEqual(new Set());
    expect(PublishingStatus.findAll).not.toHaveBeenCalled();
  });
});

describe("isSeasonPublished", () => {
  it("returns whether one season is published", async () => {
    PublishingStatus.findAll
      .mockResolvedValueOnce([latestRow({ seasonId: 7 })])
      .mockResolvedValueOnce([]);

    expect(await isSeasonPublished(7)).toBe(true);
    expect(await isSeasonPublished(8)).toBe(false);
  });
});

describe("addPublishingRevisions", () => {
  it("adds the next revision for each key and retires the previous latest row", async () => {
    PublishingStatus.findAll.mockResolvedValueOnce([
      latestRow({ id: 11, dateTypeId: 5, revisionNumber: 2 }),
      latestRow({
        id: 12,
        isGateDetail: true,
        dateableId: null,
        dateTypeId: null,
        revisionNumber: 1,
      }),
      // Not in this write, so left alone
      latestRow({ id: 13, dateTypeId: 9, revisionNumber: 4 }),
    ]);
    // Highest revision numbers, for the key with no latest row
    PublishingStatus.findAll.mockResolvedValueOnce([]);

    await addPublishingRevisions(
      [
        {
          seasonId: 1,
          isGateDetail: false,
          dateableId: 10,
          dateTypeId: 5,
          isPublished: true,
          publishedData: [{ id: 100 }],
          seasonChangeLogId: 30,
        },
        {
          seasonId: 1,
          isGateDetail: true,
          isPublished: true,
          publishedData: { hasGate: true },
          seasonChangeLogId: 30,
        },
        // A key with no publish state yet starts at revision 1
        {
          seasonId: 1,
          isGateDetail: false,
          dateableId: 10,
          dateTypeId: 6,
          isPublished: true,
          publishedData: [],
          seasonChangeLogId: 30,
        },
      ],
      { userId: 2, transaction },
    );

    expectSharedLock(transaction);
    expect(PublishingStatus.sequelize.transaction).not.toHaveBeenCalled();
    expect(PublishingStatus.update).toHaveBeenCalledWith(
      { isLatestRevision: false },
      { where: { id: { [Op.in]: [11, 12] } }, transaction },
    );
    expect(PublishingStatus.update.mock.invocationCallOrder[0]).toBeLessThan(
      PublishingStatus.bulkCreate.mock.invocationCallOrder[0],
    );
    expect(PublishingStatus.bulkCreate).toHaveBeenCalledWith(
      [
        {
          seasonId: 1,
          isGateDetail: false,
          dateableId: 10,
          dateTypeId: 5,
          revisionNumber: 3,
          isLatestRevision: true,
          isPublished: true,
          publishedData: [{ id: 100 }],
          userId: 2,
          seasonChangeLogId: 30,
        },
        {
          seasonId: 1,
          isGateDetail: true,
          dateableId: null,
          dateTypeId: null,
          revisionNumber: 2,
          isLatestRevision: true,
          isPublished: true,
          publishedData: { hasGate: true },
          userId: 2,
          seasonChangeLogId: 30,
        },
        {
          seasonId: 1,
          isGateDetail: false,
          dateableId: 10,
          dateTypeId: 6,
          revisionNumber: 1,
          isLatestRevision: true,
          isPublished: true,
          publishedData: [],
          userId: 2,
          seasonChangeLogId: 30,
        },
      ],
      { transaction },
    );
  });

  it("skips the update when no key has a previous revision", async () => {
    PublishingStatus.findAll
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    await addPublishingRevisions(
      [
        {
          seasonId: 1,
          isGateDetail: true,
          isPublished: true,
          publishedData: {},
        },
      ],
      { userId: 0 },
    );

    // With no transaction given, it writes in its own
    expect(PublishingStatus.sequelize.transaction).toHaveBeenCalledOnce();
    expectSharedLock(ownTransaction);

    expect(PublishingStatus.update).not.toHaveBeenCalled();
    expect(PublishingStatus.bulkCreate).toHaveBeenCalledWith(
      [expect.objectContaining({ revisionNumber: 1, userId: 0 })],
      { transaction: ownTransaction },
    );
  });

  it("continues the numbering of a retired key", async () => {
    // No latest row: the key was retired at revision 4
    PublishingStatus.findAll
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { seasonId: 1, dateableId: 10, dateTypeId: 7, revisionNumber: 4 },
      ]);

    await addPublishingRevisions(
      [
        {
          seasonId: 1,
          isGateDetail: false,
          dateableId: 10,
          dateTypeId: 7,
          isPublished: true,
          publishedData: [],
        },
      ],
      { userId: 2, transaction },
    );

    expect(PublishingStatus.findAll.mock.calls[1][0]).toEqual(
      expect.objectContaining({
        where: { seasonId: { [Op.in]: [1] } },
        group: ["seasonId", "dateableId", "dateTypeId"],
        transaction,
      }),
    );
    expect(PublishingStatus.update).not.toHaveBeenCalled();
    expect(PublishingStatus.bulkCreate).toHaveBeenCalledWith(
      [expect.objectContaining({ dateTypeId: 7, revisionNumber: 5 })],
      { transaction },
    );
  });

  it("does nothing for an empty list", async () => {
    expect(await addPublishingRevisions([], { userId: 2 })).toEqual([]);
    expect(PublishingStatus.findAll).not.toHaveBeenCalled();
    expect(PublishingStatus.bulkCreate).not.toHaveBeenCalled();
  });
});

describe("markSeasonsUnpublished", () => {
  it("adds an unpublished revision for each published key", async () => {
    const publishedRows = [
      latestRow({ id: 11, dateTypeId: 5, revisionNumber: 2 }),
      latestRow({
        id: 12,
        isGateDetail: true,
        dateableId: null,
        dateTypeId: null,
        revisionNumber: 1,
      }),
    ];

    // Published rows, then all latest rows when adding the revisions
    PublishingStatus.findAll
      .mockResolvedValueOnce(publishedRows)
      .mockResolvedValueOnce(publishedRows);

    const count = await markSeasonsUnpublished([1], {
      userId: 2,
      seasonChangeLogId: 30,
      transaction,
    });

    expect(count).toBe(2);
    expectSharedLock(transaction);
    expect(PublishingStatus.findAll.mock.calls[0][0].where).toEqual({
      isPublished: true,
      seasonId: { [Op.in]: [1] },
      isLatestRevision: true,
    });
    expect(PublishingStatus.bulkCreate).toHaveBeenCalledWith(
      [
        expect.objectContaining({
          seasonId: 1,
          isGateDetail: false,
          dateableId: 10,
          dateTypeId: 5,
          revisionNumber: 3,
          isPublished: false,
          publishedData: null,
          userId: 2,
          seasonChangeLogId: 30,
        }),
        expect.objectContaining({
          seasonId: 1,
          isGateDetail: true,
          dateableId: null,
          dateTypeId: null,
          revisionNumber: 2,
          isPublished: false,
          publishedData: null,
        }),
      ],
      { transaction },
    );
  });

  it("writes nothing when nothing is published", async () => {
    PublishingStatus.findAll.mockResolvedValueOnce([]);

    expect(await markSeasonsUnpublished([1], { userId: 2 })).toBe(0);
    expectSharedLock(ownTransaction);
    expect(PublishingStatus.update).not.toHaveBeenCalled();
    expect(PublishingStatus.bulkCreate).not.toHaveBeenCalled();
  });
});

describe("retireUnsentKeys", () => {
  it("retires the keys of the published seasons that weren't sent", async () => {
    PublishingStatus.findAll.mockResolvedValueOnce([
      // Sent again, so kept
      latestRow({ id: 11, dateTypeId: 5 }),
      latestRow({
        id: 12,
        isGateDetail: true,
        dateableId: null,
        dateTypeId: null,
      }),
      // e.g. Gate dates after hasGate was turned off
      latestRow({ id: 13, dateTypeId: 1, isPublished: false }),
      // e.g. a Feature removed from the Park Area
      latestRow({ id: 14, dateableId: 20, dateTypeId: 5 }),
    ]);

    const count = await retireUnsentKeys(
      [1],
      [
        { seasonId: 1, isGateDetail: false, dateableId: 10, dateTypeId: 5 },
        { seasonId: 1, isGateDetail: true },
      ],
      { transaction },
    );

    expect(count).toBe(2);
    expectSharedLock(transaction);
    expect(PublishingStatus.findAll.mock.calls[0][0].where).toEqual({
      seasonId: { [Op.in]: [1] },
      isLatestRevision: true,
    });
    expect(PublishingStatus.update).toHaveBeenCalledWith(
      { isLatestRevision: false },
      { where: { id: { [Op.in]: [13, 14] } }, transaction },
    );
    expect(PublishingStatus.bulkCreate).not.toHaveBeenCalled();
  });

  it("writes nothing when every key was sent", async () => {
    PublishingStatus.findAll.mockResolvedValueOnce([
      latestRow({ id: 11, dateTypeId: 5 }),
    ]);

    const count = await retireUnsentKeys(
      [1],
      [{ seasonId: 1, isGateDetail: false, dateableId: 10, dateTypeId: 5 }],
    );

    expect(count).toBe(0);
    expect(PublishingStatus.update).not.toHaveBeenCalled();
  });
});

describe("lockPublishingState", () => {
  it("takes the lock shared by default", async () => {
    await lockPublishingState(transaction);

    expect(PublishingStatus.sequelize.query).toHaveBeenCalledWith(
      "SELECT pg_advisory_xact_lock_shared(:key)",
      { replacements: { key: expect.any(Number) }, transaction },
    );
  });

  it("takes the same lock exclusively for a publish", async () => {
    await lockPublishingState(transaction);
    await lockPublishingState(transaction, { exclusive: true });

    const [[, sharedOptions], [exclusiveQuery, exclusiveOptions]] =
      PublishingStatus.sequelize.query.mock.calls;

    expect(exclusiveQuery).toBe("SELECT pg_advisory_xact_lock(:key)");
    expect(exclusiveOptions).toEqual(sharedOptions);
  });
});
