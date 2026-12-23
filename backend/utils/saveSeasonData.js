import _ from "lodash";
import { Op } from "sequelize";
import * as DATE_TYPE from "../constants/dateType.js";
import { GATE_DETAIL_ATTRIBUTES } from "./seasonDataHelpers.js";
import { getChangedDateRangeKeys } from "./hasDateRangeChanges.js";
import { addRevisions } from "./addRevisions.js";
import {
  Season,
  DateRange,
  DateRangeAnnual,
  GateDetail,
  SeasonChangeLog,
  DateChangeLog,
  DateType,
  PublishingStatus,
} from "../models/index.js";

/**
 * Checks if a Season exists, and throws an error if the Season is not found.
 * @param {Season} season The Season model instance to check
 * @throws {Error} If the Season is not found, an error with status 404 is thrown
 * @returns {boolean} Returns true if the Season exists
 */
export function checkSeasonExists(season) {
  if (season) return true;

  const error = new Error("Season not found");

  error.status = 404;
  throw error;
}

/**
 * Updates the status of a Season.
 * @param {number} seasonId The ID of the season to update
 * @param {string} status The new status to set for the season
 * @param {boolean} savedWithErrors Whether the form was submitted with validation errors
 * @param {Object} [options={}] Optional season state updates
 * @param {boolean|null} [options.readyToPublish=null] New readyToPublish value to set; pass null to leave the existing value unchanged
 * @param {boolean|null} [options.informationSvcApproved=null] New Information Services approval value; pass null to leave the existing value unchanged
 * @param {boolean|null} [options.reservationSvcApproved=null] New Reservation Services approval value; pass null to leave the existing value unchanged
 * @param {Transaction} [options.transaction=null] Optional Sequelize transaction object for atomic operations
 * @returns {Promise<Season>} The updated season model
 */
export async function updateStatus(
  seasonId,
  status,
  savedWithErrors,
  {
    readyToPublish = null,
    informationSvcApproved = null,
    reservationSvcApproved = null,
    transaction = null,
  } = {},
) {
  const season = await Season.findByPk(seasonId, { transaction });

  checkSeasonExists(season);

  // Update season status
  season.status = status;

  // Update the "savedWithErrors" flag
  season.savedWithErrors = savedWithErrors;

  // Update the "Ready to publish" flag if provided
  if (readyToPublish !== null) {
    season.readyToPublish = readyToPublish;
  }

  if (informationSvcApproved !== null) {
    season.informationSvcApproved = informationSvcApproved;
  }

  if (reservationSvcApproved !== null) {
    season.reservationSvcApproved = reservationSvcApproved;
  }

  // Update the updatedAt timestamp
  season.updatedAt = new Date();

  return season.save({
    transaction,
  });
}

/**
 * Adds a new published status for changed keys, marking them as not yet published.
 * Previously published data remains in Strapi until it is republished with the new changes.
 * @param {Object} params Parameters
 * @param {number} params.seasonId Season ID
 * @param {Array<{isGateDetail: boolean, dateableId: number|null, dateTypeId: number|null}>} params.changedKeys
 *   Date types and gate hours changed by the save
 * @param {number} params.userId User ID making the changes
 * @param {number} params.seasonChangeLogId The save's SeasonChangeLog ID
 * @param {Transaction} params.transaction Database transaction
 * @returns {Promise<void>}
 */
export async function markChangesNotPublished({
  seasonId,
  changedKeys,
  userId,
  seasonChangeLogId,
  transaction,
}) {
  // Nothing changed, so there's nothing waiting to be published
  if (changedKeys.length === 0) return;

  // Get the currently published keys for this season
  const published = await PublishingStatus.findAll({
    attributes: ["dateableId", "dateTypeId"],
    where: { seasonId, isLatestRevision: true, isPublished: true },
    raw: true,
    transaction,
  });

  // Create a set of keys representing the currently published rows for quick lookup
  // Gate hours rows have null IDs, so their key is "null-null"
  const publishedKeys = new Set(
    published.map(
      ({ dateableId, dateTypeId }) => `${dateableId}-${dateTypeId}`,
    ),
  );

  await addRevisions(
    PublishingStatus,
    changedKeys
      // Only add revisions for keys that are currently published
      .filter(({ dateableId, dateTypeId }) =>
        publishedKeys.has(`${dateableId}-${dateTypeId}`),
      )
      // Map the remaining keys to the key/data format expected by addRevisions
      .map((key) => ({
        key: { seasonId, ...key },
        data: { isPublished: false, userId, seasonChangeLogId },
      })),
    transaction,
  );
}

/**
 * Saves season data and any submitted gate details.
 * @param {Object} params Parameters for saving season data
 * @param {Season} params.season The season model instance
 * @param {Array} params.dateRanges Array of date ranges to save
 * @param {Array} params.dateRangeAnnuals Array of date range annuals to save
 * @param {Object|null} [params.gateDetail] Gate detail object; null or omitted skips gate update
 * @param {Object|null} params.oldGateDetail Existing gate detail object before save
 * @param {Array} params.deletedDateRangeIds Array of date range IDs to delete
 * @param {string} params.newStatus New status for the season
 * @param {boolean} params.informationSvcApproved Resolved Information Services team approval value, passed through to updateStatus unchanged
 * @param {boolean} params.reservationSvcApproved Resolved Reservation Services team approval value, passed through to updateStatus unchanged
 * @param {boolean|null} params.newReadyToPublish New readyToPublish value
 * @param {string} params.notes Notes for the change log
 * @param {boolean} params.savedWithErrors Whether the form was submitted with validation errors
 * @param {number} params.userId User ID making the changes
 * @param {Transaction} params.transaction Database transaction
 * @param {boolean} params.isWinterSeason Whether this is a winter season
 * @returns {Promise<Season>} The updated season model
 */
export async function saveSeasonData({
  season,
  dateRanges,
  dateRangeAnnuals,
  gateDetail,
  oldGateDetail,
  deletedDateRangeIds,
  newStatus,
  informationSvcApproved,
  reservationSvcApproved,
  newReadyToPublish,
  notes,
  savedWithErrors,
  userId,
  transaction,
  isWinterSeason = false,
}) {
  // Calculate the actual new readyToPublish value
  const actualNewReadyToPublish = newReadyToPublish ?? season.readyToPublish;

  // Get the Winter Fee DateType's database ID
  const winterFeeDateType = await DateType.findOne({
    attributes: ["id"],
    where: {
      dateTypeNumber: DATE_TYPE.WINTER_FEE,
    },
    transaction,
  });

  if (!winterFeeDateType) {
    throw new Error("Required DateType WINTER_FEE not found in the database.");
  }

  const winterFeeDateTypeId = winterFeeDateType.id;

  // Filter date ranges based on season type
  // Winter seasons should only have Winter fee dates
  // Regular seasons should NOT have Winter fee dates
  const filteredDateRanges = (dateRanges || []).filter((dateRange) => {
    if (!dateRange.dateTypeId) return true;

    if (isWinterSeason) {
      return dateRange.dateTypeId === winterFeeDateTypeId;
    }

    return dateRange.dateTypeId !== winterFeeDateTypeId;
  });

  // dateRangeAnnuals
  const dateRangeAnnualsToSave = (dateRangeAnnuals || []).map(
    (dateRangeAnnual) => ({
      id: dateRangeAnnual.id,
      dateTypeId: dateRangeAnnual.dateType?.id,
      publishableId: season.publishableId,
      dateableId: dateRangeAnnual.dateableId,
      isDateRangeAnnual: dateRangeAnnual.isDateRangeAnnual,
    }),
  );

  // Upsert dateRangeAnnuals
  const saveDateRangeAnnuals = DateRangeAnnual.bulkCreate(
    dateRangeAnnualsToSave,
    {
      // Match the shared annual setting even if another save created it
      // after this form loaded and the submitted row has no id.
      conflictAttributes: ["publishableId", "dateableId", "dateTypeId"],
      updateOnDuplicate: ["isDateRangeAnnual", "updatedAt"],
      transaction,
    },
  );

  // Handle gateDetail for regular seasons only
  let gateDetailNewValue = null;

  if (!isWinterSeason) {
    if (gateDetail) {
      const gateDetailToSave = {
        ...gateDetail,
        // If gateDetail was created between form load and submission, reuse the existing id for upsert.
        id: gateDetail?.id ?? oldGateDetail?.id,
        publishableId: season.publishableId,
      };

      await GateDetail.upsert(gateDetailToSave, {
        transaction,
      });
    }

    // Retrieve the latest gate detail from the database after upsert.
    gateDetailNewValue = await GateDetail.findOne({
      where: { publishableId: season.publishableId },
      attributes: GATE_DETAIL_ATTRIBUTES,
      transaction,
      raw: true,
    });
  }

  // Find what this save operation changes, before the date ranges are written
  const changedDateKeys = await getChangedDateRangeKeys({
    seasonId: season.id,
    dateRanges: filteredDateRanges,
    deletedDateRangeIds,
    transaction,
  });

  // Convert old gate detail to plain object if necessary for comparison
  const oldGateValues = oldGateDetail?.get
    ? oldGateDetail.get({ plain: true })
    : oldGateDetail;

  // Determine if the gate detail has changed compared to the old value
  const gateChanged =
    !isWinterSeason &&
    !_.isEqual(oldGateValues ?? null, gateDetailNewValue ?? null);

  // Create season change log with the notes
  const seasonChangeLog = await SeasonChangeLog.create(
    {
      seasonId: season.id,
      userId,
      notes,
      statusOldValue: season.status,
      statusNewValue: newStatus,
      readyToPublishOldValue: season.readyToPublish,
      readyToPublishNewValue: actualNewReadyToPublish,
      gateDetailOldValue: oldGateDetail,
      gateDetailNewValue,
    },
    { transaction },
  );

  // Write new PublishingStatus entries for the changed keys,
  // marking them as not yet published.
  await markChangesNotPublished({
    seasonId: season.id,
    changedKeys: [
      // Keys for changed date ranges
      ...changedDateKeys.map((key) => ({ isGateDetail: false, ...key })),
      // Key for changed gate detail (if it has changed)
      ...(gateChanged
        ? [{ isGateDetail: true, dateableId: null, dateTypeId: null }]
        : []),
    ],
    userId,
    seasonChangeLogId: seasonChangeLog.id,
    transaction,
  });

  // Update the season object with the new status and readyToPublish values
  const saveSeason = updateStatus(season.id, newStatus, savedWithErrors, {
    readyToPublish: newReadyToPublish,
    informationSvcApproved,
    reservationSvcApproved,
    transaction,
  });

  // Create date change logs for updated dateRanges
  const existingDateIds = filteredDateRanges
    .filter((date) => date.id)
    .map((date) => date.id);

  let createChangeLogs = Promise.resolve();

  if (existingDateIds.length > 0) {
    const existingDateRows = await DateRange.findAll({
      where: {
        id: {
          [Op.in]: existingDateIds,
        },
      },
      transaction,
    });

    const datesToUpdateById = _.keyBy(filteredDateRanges, "id");
    const changeLogsToCreate = existingDateRows.map((oldDateRange) => {
      const newDateRange = datesToUpdateById[oldDateRange.id];

      return {
        dateRangeId: oldDateRange.id,
        seasonChangeLogId: seasonChangeLog.id,
        startDateOldValue: oldDateRange.startDate,
        startDateNewValue: newDateRange.startDate,
        endDateOldValue: oldDateRange.endDate,
        endDateNewValue: newDateRange.endDate,
      };
    });

    createChangeLogs = DateChangeLog.bulkCreate(changeLogsToCreate, {
      transaction,
    });
  }

  // Update or create dateRanges
  let updateDates = Promise.resolve();

  if (filteredDateRanges.length > 0) {
    updateDates = DateRange.bulkCreate(filteredDateRanges, {
      updateOnDuplicate: ["startDate", "endDate", "updatedAt"],
      transaction,
    });
  }

  // Delete dateRanges removed by the user
  let deleteDates = Promise.resolve();

  if (deletedDateRangeIds.length > 0) {
    deleteDates = DateRange.destroy({
      where: {
        id: {
          [Op.in]: deletedDateRangeIds,
        },
      },
      transaction,
    });
  }

  const [updatedSeason] = await Promise.all([
    saveSeason,
    updateDates,
    createChangeLogs,
    deleteDates,
    saveDateRangeAnnuals,
  ]);

  return updatedSeason;
}
