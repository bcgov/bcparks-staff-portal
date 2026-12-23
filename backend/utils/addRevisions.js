import _ from "lodash";

/**
 * The key of a revisioned row. Gate hours rows have null dateableId and dateTypeId.
 * @typedef {Object} RevisionKey
 * @property {number} seasonId Season ID
 * @property {boolean} isGateDetail True for the season's gate hours
 * @property {number|null} dateableId Dateable ID; null for gate hours
 * @property {number|null} dateTypeId DateType ID; null for gate hours
 */

/**
 * Returns a string that identifies a RevisionKey, for lookups.
 * @param {RevisionKey} key Key, or a row with the key's attributes
 * @returns {string} "seasonId-dateableId-dateTypeId"
 */
function keyString({ seasonId, dateableId, dateTypeId }) {
  return `${seasonId}-${dateableId}-${dateTypeId}`;
}

/**
 * Adds a new "latest revision" for each key of a revisioned model, in two queries for
 * any number of keys and seasons. Updates any previous revisions' isLatestRevision status to FALSE.
 * Works for models keyed by seasonId + dateableId + dateTypeId (null for gate hours) with revisionNumber
 * and isLatestRevision columns, such as DoNotPublishFlag and PublishingStatus.
 * @param {Model} Model Revisioned model (e.g., DoNotPublishFlag or PublishingStatus)
 * @param {Array<{key: RevisionKey, data: Object}>} revisions One entry per
 *   key (keys must not repeat); data holds the model's other attributes for
 *   the new revision, e.g. { doNotPublish, userId }
 * @param {Transaction} transaction Sequelize transaction
 * @returns {Promise<Array<Model>>} The new revisions
 */
export async function addRevisions(Model, revisions, transaction) {
  // Nothing to add
  if (revisions.length === 0) return [];

  const keys = revisions.map(({ key }) => key);

  // Retire the current revisions first, since the unique index allows only
  // one latest revision per key. RETURNING gives their revision numbers.
  // IS NOT DISTINCT FROM matches the null IDs of gate hours rows.
  const [retired] = await Model.sequelize.query(
    `
    UPDATE "${Model.tableName}" AS current
    SET "isLatestRevision" = FALSE
    FROM unnest($1::int[], $2::int[], $3::int[])
      AS key("seasonId", "dateableId", "dateTypeId")
    WHERE current."isLatestRevision"
      AND current."seasonId" = key."seasonId"
      AND current."dateableId" IS NOT DISTINCT FROM key."dateableId"
      AND current."dateTypeId" IS NOT DISTINCT FROM key."dateTypeId"
    RETURNING current."seasonId", current."dateableId",
      current."dateTypeId", current."revisionNumber"
    `,
    {
      bind: [
        keys.map((key) => key.seasonId),
        keys.map((key) => key.dateableId),
        keys.map((key) => key.dateTypeId),
      ],
      transaction,
    },
  );
  const retiredByKey = _.keyBy(retired, keyString);

  // Assign revision numbers for the new revisions: one higher than the retired revision if it exists, otherwise 1
  return Model.bulkCreate(
    revisions.map(({ key, data }) => ({
      seasonId: key.seasonId,
      isGateDetail: key.isGateDetail,
      dateableId: key.dateableId,
      dateTypeId: key.dateTypeId,
      ...data,
      revisionNumber: (retiredByKey[keyString(key)]?.revisionNumber ?? 0) + 1,
      isLatestRevision: true,
    })),
    { transaction },
  );
}
