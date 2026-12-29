// Reads and writes the granular publish state in PublishingStatuses.
// Rows are never edited: each change adds a revision for its key
// (Season + Dateable + DateType, or a season's gate hours), and only the old
// row's isLatestRevision flag is turned off. A key that a form no longer
// publishes is retired: its latest row's flag is turned off with no new row.

import { col, fn, Op } from "sequelize";
import { PublishingStatus } from "../models/index.js";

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

  const seasonIds = [...new Set(revisions.map((row) => row.seasonId))];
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
  const publishedRows = await getLatestRevisions(seasonIds, {
    where: { isPublished: true },
    transaction,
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
    { userId, transaction },
  );

  return publishedRows.length;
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
  const sentKeys = new Set(sentRevisions.map(getKey));
  const unsentRows = (
    await getLatestRevisions(seasonIds, { transaction })
  ).filter((row) => !sentKeys.has(getKey(row)));

  if (unsentRows.length) {
    await PublishingStatus.update(
      { isLatestRevision: false },
      {
        where: { id: { [Op.in]: unsentRows.map((row) => row.id) } },
        transaction,
      },
    );
  }

  return unsentRows.length;
}
