import { beforeEach, describe, expect, it, vi } from "vitest";
import { addRevisions } from "./addRevisions.js";

const Model = {
  tableName: "DoNotPublishFlags",
  sequelize: { query: vi.fn() },
  bulkCreate: vi.fn(),
};
const gateKey = {
  seasonId: 5,
  isGateDetail: true,
  dateableId: null,
  dateTypeId: null,
};
const operationKey = {
  seasonId: 6,
  isGateDetail: false,
  dateableId: 10,
  dateTypeId: 1,
};

beforeEach(() => {
  vi.resetAllMocks();
});

describe("addRevisions", () => {
  it("retires current revisions in one query and adds the next ones", async () => {
    // The gate key has a current revision; the operation key is new
    Model.sequelize.query.mockResolvedValue([
      [{ seasonId: 5, dateableId: null, dateTypeId: null, revisionNumber: 2 }],
    ]);

    await addRevisions(
      Model,
      [
        { key: gateKey, data: { isPublished: false, userId: 3 } },
        { key: operationKey, data: { isPublished: true, userId: 3 } },
      ],
      null,
    );

    expect(Model.sequelize.query).toHaveBeenCalledTimes(1);
    expect(Model.sequelize.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE "DoNotPublishFlags"'),
      {
        bind: [
          [5, 6],
          [null, 10],
          [null, 1],
        ],
        transaction: null,
      },
    );
    expect(Model.bulkCreate).toHaveBeenCalledWith(
      [
        {
          ...gateKey,
          isPublished: false,
          userId: 3,
          revisionNumber: 3,
          isLatestRevision: true,
        },
        {
          ...operationKey,
          isPublished: true,
          userId: 3,
          revisionNumber: 1,
          isLatestRevision: true,
        },
      ],
      { transaction: null },
    );
  });

  it("does nothing with no revisions", async () => {
    expect(await addRevisions(Model, [], null)).toEqual([]);
    expect(Model.sequelize.query).not.toHaveBeenCalled();
  });
});
