// Reads and writes the granular publish state in PublishingStatuses.
// Rows are never edited: each change adds a revision for its key
// (Season + Dateable + DateType, or a season's gate hours), and only the old
// row's isLatestRevision flag is turned off. A key that a form no longer
// publishes is retired: its latest row's flag is turned off with no new row.
// Every write locks the affected Season rows first, so concurrent publishes and
// saves of a season take turns instead of computing the same next revision.

import { col, fn, Op, Transaction } from "sequelize";
import { PublishingStatus, Season } from "../models/index.js";

// The System user, for revisions written by tasks with no real user
export const SYSTEM_USER_ID = 0;

/**
 * Returns the key that identifies one publishable item of a season.
 * Gate rows have null dateableId and dateTypeId.
 * @param {Object} row PublishingStatus row or revision values
 * @param {number} row.seasonId Season ID
 * @param {number|null} [row.dateableId] Dateable ID (null for gate rows)
 * @param {number|null} [row.dateTypeId] DateType ID (null for gate rows)
 * @returns {string} Key for the row
 */
function getKey({ seasonId, dateableId = null, dateTypeId = null }) {
  return `${seasonId}:${dateableId ?? ""}:${dateTypeId ?? ""}`;
}

/**
 * Runs a callback in the given transaction, or in a new one if there is none,
 * so a write's reads, lock and changes always commit together.
 * @param {Transaction|null} transaction Sequelize transaction, if any
 * @param {Function} callback Receives the transaction to use
 * @returns {Promise<*>} The callback's result
 */
function inTransaction(transaction, callback) {
  if (transaction) return callback(transaction);

  return PublishingStatus.sequelize.transaction(callback);
}

/**
 * Locks the given Season rows until the transaction ends, in ID order so two
 * writers can't deadlock. Saves already lock the Season row they update, so
 * this also makes publish state writes wait for an in-progress save.
 * Uses FOR NO KEY UPDATE, which still conflicts with itself and with Season
 * updates, but not with the KEY SHARE locks taken when a SeasonChangeLog is
 * inserted. FOR UPDATE would deadlock two writers that each inserted a change
 * log for the same season first.
 * @param {Array<number>} seasonIds Season IDs
 * @param {Transaction} transaction Sequelize transaction
 * @returns {Promise<void>}
 */
async function lockSeasons(seasonIds, transaction) {
  if (!seasonIds?.length) return;

  await Season.findAll({
    attributes: ["id"],
    where: { id: { [Op.in]: seasonIds } },
    order: [["id", "ASC"]],
    lock: Transaction.LOCK.NO_KEY_UPDATE,
    raw: true,
    transaction,
  });
}

// Thrown inside a savepoint to roll it back, which releases the row locks
// taken in it
class ReleaseSavepoint extends Error {}

/**
 * Runs a function in a savepoint of the transaction. The savepoint is kept
 * unless the function asks for it to be rolled back, which releases the row
 * locks taken in it.
 * @param {Transaction} transaction Sequelize transaction
 * @param {Function} work Receives the savepoint transaction, and returns
 *   { result, release }: the value to resolve with, and whether to roll back
 * @returns {Promise<*>} The function's result
 */
async function inSavepoint(transaction, work) {
  let outcome = null;

  try {
    await PublishingStatus.sequelize.transaction(
      { transaction },
      async (savepoint) => {
        outcome = await work(savepoint);

        if (outcome.release) throw new ReleaseSavepoint();
      },
    );
  } catch (error) {
    if (!(error instanceof ReleaseSavepoint)) throw error;
  }

  return outcome.result;
}

/**
 * Tries to lock all the given Season rows without waiting. Keeps the locks if
 * every season was free; otherwise releases them all.
 * @param {Array<number>} seasonIds IDs of existing seasons
 * @param {Transaction} transaction Sequelize transaction
 * @returns {Promise<number|null>} The ID of a busy season, or null if all were locked
 */
function tryLockAllSeasons(seasonIds, transaction) {
  return inSavepoint(transaction, async (savepoint) => {
    const lockedRows = await Season.findAll({
      attributes: ["id"],
      where: { id: { [Op.in]: seasonIds } },
      order: [["id", "ASC"]],
      lock: Transaction.LOCK.NO_KEY_UPDATE,
      skipLocked: true,
      raw: true,
      transaction: savepoint,
    });
    const lockedIds = new Set(lockedRows.map((season) => season.id));
    const busyId = seasonIds.find((id) => !lockedIds.has(id)) ?? null;

    return { result: busyId, release: busyId !== null };
  });
}

/**
 * Waits until no other transaction holds the Season row's lock, then releases
 * it again.
 * @param {number} seasonId Season ID
 * @param {Transaction} transaction Sequelize transaction
 * @returns {Promise<boolean>} False if the season no longer exists
 */
function waitForSeason(seasonId, transaction) {
  return inSavepoint(transaction, async (savepoint) => {
    const rows = await Season.findAll({
      attributes: ["id"],
      where: { id: seasonId },
      lock: Transaction.LOCK.NO_KEY_UPDATE,
      raw: true,
      transaction: savepoint,
    });

    return { result: rows.length > 0, release: true };
  });
}

/**
 * Locks the given Season rows for a publish without ever waiting for a lock
 * while holding another, so a publish can't deadlock with a writer that locks
 * the same seasons in a different order (e.g. a save that locks its season,
 * then the derived winter seasons it propagates to). It locks every season
 * that's free at once; if any is busy, it releases them all, waits for that
 * one season's writer to finish, and tries again.
 * Call it before the transaction takes any other row locks.
 * @param {Array<number>} seasonIds Season IDs
 * @param {Transaction} transaction Sequelize transaction
 * @returns {Promise<void>}
 */
export async function lockSeasonsForPublish(seasonIds, transaction) {
  if (!seasonIds?.length) return;

  // Seasons that don't exist can't be locked, so they aren't waited for
  const existingRows = await Season.findAll({
    attributes: ["id"],
    where: { id: { [Op.in]: seasonIds } },
    order: [["id", "ASC"]],
    raw: true,
    transaction,
  });
  let pendingIds = existingRows.map((season) => season.id);
  let busyId = await tryLockAllSeasons(pendingIds, transaction);

  while (busyId !== null) {
    // Wait for the busy season's writer, holding no other lock. A season
    // deleted meanwhile is no longer waited for.
    const stillExists = await waitForSeason(busyId, transaction);

    if (!stillExists) {
      const deletedId = busyId;

      pendingIds = pendingIds.filter((id) => id !== deletedId);
    }

    busyId = await tryLockAllSeasons(pendingIds, transaction);
  }
}

/**
 * Returns the current (latest) PublishingStatus rows for some seasons.
 * @param {Array<number>} seasonIds Season IDs
 * @param {Object} [options] Options
 * @param {Object} [options.where] Extra conditions for the rows
 * @param {Transaction} [options.transaction] Sequelize transaction
 * @returns {Promise<Array<Object>>} Plain latest rows
 */
async function getLatestRevisions(
  seasonIds,
  { where = {}, transaction = null } = {},
) {
  if (!seasonIds.length) return [];

  return PublishingStatus.findAll({
    attributes: [
      "id",
      "seasonId",
      "isGateDetail",
      "dateableId",
      "dateTypeId",
      "revisionNumber",
      "isPublished",
    ],
    where: {
      ...where,
      seasonId: { [Op.in]: seasonIds },
      isLatestRevision: true,
    },
    raw: true,
    transaction,
  });
}

/**
 * Returns the highest revision number of every key of some seasons, including
 * retired keys that have no latest row.
 * @param {Array<number>} seasonIds Season IDs
 * @param {Object} [options] Options
 * @param {Transaction} [options.transaction] Sequelize transaction
 * @returns {Promise<Map<string, number>>} Highest revision number by key
 */
async function getHighestRevisionNumbers(
  seasonIds,
  { transaction = null } = {},
) {
  const rows = await PublishingStatus.findAll({
    attributes: [
      "seasonId",
      "dateableId",
      "dateTypeId",
      [fn("MAX", col("revisionNumber")), "revisionNumber"],
    ],
    where: { seasonId: { [Op.in]: seasonIds } },
    group: ["seasonId", "dateableId", "dateTypeId"],
    raw: true,
    transaction,
  });

  return new Map(rows.map((row) => [getKey(row), Number(row.revisionNumber)]));
}

/**
 * Returns the seasons that are published: they have publish state, and none of
 * it has been edited since it was last published.
 * Publishing still covers the whole form, so this is the season-level
 * equivalent of the old "published" season status.
 * @param {Array<number>} seasonIds Season IDs to check
 * @param {Object} [options] Options
 * @param {Transaction} [options.transaction] Sequelize transaction
 * @returns {Promise<Set<number>>} IDs of the published seasons
 */
export async function getPublishedSeasonIds(
  seasonIds,
  { transaction = null } = {},
) {
  const latestRows = await getLatestRevisions(seasonIds, { transaction });

  const unpublishedSeasonIds = new Set(
    latestRows.filter((row) => !row.isPublished).map((row) => row.seasonId),
  );

  return new Set(
    latestRows
      .filter((row) => !unpublishedSeasonIds.has(row.seasonId))
      .map((row) => row.seasonId),
  );
}

/**
 * Returns whether one season is published (see getPublishedSeasonIds).
 * @param {number} seasonId Season ID
 * @param {Object} [options] Options
 * @param {Transaction} [options.transaction] Sequelize transaction
 * @returns {Promise<boolean>} True if the season is published
 */
export async function isSeasonPublished(seasonId, { transaction = null } = {}) {
  const publishedSeasonIds = await getPublishedSeasonIds([seasonId], {
    transaction,
  });

  return publishedSeasonIds.has(seasonId);
}

/**
 * Writes the revisions for addPublishingRevisions, in a transaction.
 * @param {Array<Object>} revisions New revision values (see addPublishingRevisions)
 * @param {Object} options Options
 * @param {number} options.userId User making the change
 * @param {Transaction} options.transaction Sequelize transaction
 * @returns {Promise<Array<Object>>} The created PublishingStatus rows
 */
async function writeRevisions(revisions, { userId, transaction }) {
  const seasonIds = [...new Set(revisions.map((row) => row.seasonId))];

  // Read the latest revisions only once no other writer can change them
  await lockSeasons(seasonIds, transaction);

  const latestRows = await getLatestRevisions(seasonIds, { transaction });
  const latestRowByKey = new Map(latestRows.map((row) => [getKey(row), row]));

  const previousRows = revisions
    .map((revision) => latestRowByKey.get(getKey(revision)))
    .filter(Boolean);

  // A key with no latest row may have been retired (see retireUnsentKeys), so
  // continue its numbering: the table allows each revision number once per key
  const newKeyRevisions = revisions.filter(
    (revision) => !latestRowByKey.has(getKey(revision)),
  );
  const highestRevisionByKey = newKeyRevisions.length
    ? await getHighestRevisionNumbers(
        [...new Set(newKeyRevisions.map((revision) => revision.seasonId))],
        { transaction },
      )
    : new Map();

  // Turn off the old latest rows first: the unique index allows only one
  // latest row per key
  if (previousRows.length) {
    await PublishingStatus.update(
      { isLatestRevision: false },
      {
        where: { id: { [Op.in]: previousRows.map((row) => row.id) } },
        transaction,
      },
    );
  }

  return PublishingStatus.bulkCreate(
    revisions.map((revision) => {
      const key = getKey(revision);
      const previousRevisionNumber =
        latestRowByKey.get(key)?.revisionNumber ??
        highestRevisionByKey.get(key) ??
        0;

      return {
        seasonId: revision.seasonId,
        isGateDetail: revision.isGateDetail,
        dateableId: revision.dateableId ?? null,
        dateTypeId: revision.dateTypeId ?? null,
        revisionNumber: previousRevisionNumber + 1,
        isLatestRevision: true,
        isPublished: revision.isPublished,
        // The table requires publishedData exactly when isPublished is true
        publishedData: revision.isPublished ? revision.publishedData : null,
        userId,
        seasonChangeLogId: revision.seasonChangeLogId ?? null,
      };
    }),
    { transaction },
  );
}

/**
 * Adds a new revision for each given key, and marks the key's previous
 * revision as no longer the latest.
 * @param {Array<Object>} revisions New revision values
 * @param {number} revisions[].seasonId Season ID
 * @param {boolean} revisions[].isGateDetail True for the season's gate hours
 * @param {number|null} [revisions[].dateableId] Dateable ID (null for gate rows)
 * @param {number|null} [revisions[].dateTypeId] DateType ID (null for gate rows)
 * @param {boolean} revisions[].isPublished Whether this revision is a publish
 * @param {Object|Array|null} [revisions[].publishedData] What was sent to the API (publish revisions only)
 * @param {number|null} [revisions[].seasonChangeLogId] SeasonChangeLog that holds the note
 * @param {Object} options Options
 * @param {number} options.userId User making the change (SYSTEM_USER_ID for tasks)
 * @param {Transaction} [options.transaction] Sequelize transaction
 * @returns {Promise<Array<Object>>} The created PublishingStatus rows
 */
export async function addPublishingRevisions(
  revisions,
  { userId, transaction = null },
) {
  if (!revisions.length) return [];

  return inTransaction(transaction, (writeTransaction) =>
    writeRevisions(revisions, { userId, transaction: writeTransaction }),
  );
}

/**
 * Marks everything published in the given seasons as edited since it was last
 * published, so it has to be published again. The last published values stay
 * live in Strapi until then. Keys that aren't published are left alone.
 * This replaces moving a season out of the old "published" status.
 * @param {Array<number>} seasonIds Season IDs
 * @param {Object} options Options
 * @param {number} options.userId User making the change (SYSTEM_USER_ID for tasks)
 * @param {number|null} [options.seasonChangeLogId] SeasonChangeLog for the change (single-season saves)
 * @param {Transaction} [options.transaction] Sequelize transaction
 * @returns {Promise<number>} Number of keys marked unpublished
 */
export async function markSeasonsUnpublished(
  seasonIds,
  { userId, seasonChangeLogId = null, transaction = null },
) {
  if (!seasonIds.length) return 0;

  return inTransaction(transaction, async (writeTransaction) => {
    await lockSeasons(seasonIds, writeTransaction);

    const publishedRows = await getLatestRevisions(seasonIds, {
      where: { isPublished: true },
      transaction: writeTransaction,
    });

    await addPublishingRevisions(
      publishedRows.map((row) => ({
        seasonId: row.seasonId,
        isGateDetail: row.isGateDetail,
        dateableId: row.dateableId,
        dateTypeId: row.dateTypeId,
        isPublished: false,
        seasonChangeLogId,
      })),
      { userId, transaction: writeTransaction },
    );

    return publishedRows.length;
  });
}

/**
 * Retires every key of the given seasons that a whole-form publish didn't
 * send, such as a Park's Gate date type after hasGate was turned off, or a
 * Feature removed from its Park Area. Its latest row stops being the latest,
 * with no new row, so it no longer counts towards the season being published.
 * Its earlier revisions are kept, and if the key comes back it continues from
 * its last revision number.
 * @param {Array<number>} seasonIds IDs of the seasons being published
 * @param {Array<Object>} sentRevisions The revisions recorded for this publish
 *   (seasonId, dateableId and dateTypeId identify each key)
 * @param {Object} [options] Options
 * @param {Transaction} [options.transaction] Sequelize transaction
 * @returns {Promise<number>} Number of keys retired
 */
export async function retireUnsentKeys(
  seasonIds,
  sentRevisions,
  { transaction = null } = {},
) {
  if (!seasonIds.length) return 0;

  const sentKeys = new Set(sentRevisions.map(getKey));

  return inTransaction(transaction, async (writeTransaction) => {
    await lockSeasons(seasonIds, writeTransaction);

    const unsentRows = (
      await getLatestRevisions(seasonIds, { transaction: writeTransaction })
    ).filter((row) => !sentKeys.has(getKey(row)));

    if (unsentRows.length) {
      await PublishingStatus.update(
        { isLatestRevision: false },
        {
          where: { id: { [Op.in]: unsentRows.map((row) => row.id) } },
          transaction: writeTransaction,
        },
      );
    }

    return unsentRows.length;
  });
}
