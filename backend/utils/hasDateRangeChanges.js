import _ from "lodash";
import { DateRange, DateType } from "../models/index.js";

/**
 * Returns the Dateable + DateType keys whose date ranges a season save
 * changes: new ranges, existing ranges with different dates, and
 * deleted ranges. Values are compared with the stored ones, so a range saved
 * with its stored values is unchanged.
 * @param {Object} params Parameters for date-range change detection
 * @param {number} params.seasonId Season ID being saved
 * @param {Array} params.dateRanges DateRanges from the request payload
 * @param {Array<number>} params.deletedDateRangeIds DateRange IDs marked for deletion
 * @param {Transaction} params.transaction Database transaction
 * @returns {Promise<Array<{dateableId: number, dateTypeId: number}>>} Distinct changed keys
 */
export async function getChangedDateRangeKeys({
  seasonId,
  dateRanges,
  deletedDateRangeIds,
  transaction,
}) {
  const existingRanges = await DateRange.findAll({
    attributes: ["id", "dateTypeId", "dateableId", "startDate", "endDate"],
    where: {
      seasonId,
    },
    transaction,
  });

  const existingById = new Map(
    existingRanges.map((range) => [range.id, range]),
  );

  const changedKeys = [];

  (dateRanges || []).forEach((dateRange) => {
    // New ranges (no ID) are always a change.
    if (!dateRange.id) {
      changedKeys.push({
        dateableId: dateRange.dateableId,
        dateTypeId: dateRange.dateTypeId,
      });
      return;
    }

    const existing = existingById.get(dateRange.id);

    // Skip IDs that aren't in this season
    if (!existing) return;

    // Updated ranges: same ID but different dates
    const incomingStart = dateRange.startDate ?? null;
    const incomingEnd = dateRange.endDate ?? null;
    const existingStart = existing.startDate ?? null;
    const existingEnd = existing.endDate ?? null;
    const datesChanged =
      incomingStart !== existingStart || incomingEnd !== existingEnd;

    // Add the changed range's key
    if (datesChanged) {
      changedKeys.push({
        dateableId: existing.dateableId,
        dateTypeId: existing.dateTypeId,
      });
    }
  });

  // Deleting an existing range is a change.
  (deletedDateRangeIds || []).forEach((id) => {
    const existing = existingById.get(id);

    if (existing) {
      changedKeys.push({
        dateableId: existing.dateableId,
        dateTypeId: existing.dateTypeId,
      });
    }
  });

  return _.uniqBy(
    changedKeys,
    ({ dateableId, dateTypeId }) => `${dateableId}-${dateTypeId}`,
  );
}

/**
 * Detects whether the request changes any date ranges for a given date type.
 * Checks both updated/created dateRanges and deleted dateRange IDs.
 * @param {Object} params Parameters for date-range change detection
 * @param {number} params.seasonId Season ID being saved
 * @param {number} params.dateTypeNumber DateType number to check (for example OPERATION)
 * @param {Array} params.dateRanges DateRanges from the request payload
 * @param {Array<number>} params.deletedDateRangeIds DateRange IDs marked for deletion
 * @param {Transaction} params.transaction Database transaction
 * @returns {Promise<boolean>} True when matching date ranges are changed
 */
export default async function hasDateRangeChanges({
  seasonId,
  dateTypeNumber,
  dateRanges,
  deletedDateRangeIds,
  transaction,
}) {
  const dateType = await DateType.findOne({
    attributes: ["id"],
    where: {
      dateTypeNumber,
    },
    transaction,
  });

  if (!dateType) {
    return false;
  }

  const changedKeys = await getChangedDateRangeKeys({
    seasonId,
    dateRanges,
    deletedDateRangeIds,
    transaction,
  });

  return changedKeys.some((key) => key.dateTypeId === dateType.id);
}
