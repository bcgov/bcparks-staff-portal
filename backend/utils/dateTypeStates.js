// Publish state and owning team for each date type row on the Submit table.
// Rows are keyed by dateTypeNumber (constants/dateType.js).

import { Op } from "sequelize";
import { PublishingStatus } from "../models/index.js";
import getCurrentSeasonIds from "./getCurrentSeasonIds.js";
import { getDateTypeOwner } from "./seasonApprovalHelpers.js";
import * as DATE_TYPE from "../constants/dateType.js";
import * as SEASON_TYPE from "../constants/seasonType.js";

/**
 * Returns the lookup key for one date type of one Dateable in one Season.
 * @param {number} seasonId Season ID
 * @param {number} dateableId Dateable ID
 * @param {number} dateTypeId DateType ID
 * @returns {string} Lookup key
 */
export function getPublishStateKey(seasonId, dateableId, dateTypeId) {
  return `${seasonId}:${dateableId}:${dateTypeId}`;
}

/**
 * Fetches the latest date type publish state for some seasons.
 * Gate hours rows are left out: they aren't a date type.
 * @param {Array<number>} seasonIds Season IDs
 * @returns {Promise<Map<string, boolean>>} getPublishStateKey() -> isPublished.
 * A key with no entry has never been published.
 */
export async function fetchDateTypePublishStates(seasonIds) {
  if (seasonIds.length === 0) return new Map();

  const rows = await PublishingStatus.findAll({
    attributes: ["seasonId", "dateableId", "dateTypeId", "isPublished"],
    where: {
      seasonId: { [Op.in]: seasonIds },
      isLatestRevision: true,
      isGateDetail: false,
    },
    raw: true,
  });

  return new Map(
    rows.map((row) => [
      getPublishStateKey(row.seasonId, row.dateableId, row.dateTypeId),
      row.isPublished,
    ]),
  );
}

/**
 * Returns the DateType of the first date range in a groupedDateRanges entry.
 * @param {Object<number, Array<Object>>} yearsObj Operating year -> date ranges
 * @returns {Object|null} DateType with id and dateTypeNumber, or null if there are no ranges
 */
function getGroupDateType(yearsObj) {
  const firstRange = Object.values(yearsObj || {}).find(
    (ranges) => Array.isArray(ranges) && ranges.length > 0,
  )?.[0];

  return firstRange?.dateType ?? null;
}

/**
 * Builds the publish state and owner of each date type row.
 * Winter fee dates belong to the current winter season, and other date types to
 * the current regular season.
 * @param {Object} params Inputs for the rows
 * @param {Object|null} params.groupedDateRanges Date type name -> operating year -> date ranges
 * @param {{regular: Object|null, winter: Object|null}} params.currentSeason Current season of each type
 * @param {number} params.dateableId Dateable ID of the Park or Feature that owns the dates
 * @param {Object} params.ownerSeason Season context for getDateTypeOwner ({ park }, { parkArea } or { feature })
 * @param {Object} params.dateable Park or Feature that owns the dates, for getDateTypeOwner
 * @param {Map<string, boolean>} params.publishStates Lookup from fetchDateTypePublishStates()
 * @returns {Object<number, {dateTypeId: number, dateTypeNumber: number, owner: string|null, isPublished: boolean|null}>}
 * dateTypeNumber -> state. isPublished is true when published, false when edited
 * since it was last published, and null when it has never been published.
 */
export function buildDateTypeStates({
  groupedDateRanges,
  currentSeason,
  dateableId,
  ownerSeason,
  dateable,
  publishStates,
}) {
  const states = {};

  Object.values(groupedDateRanges || {}).forEach((yearsObj) => {
    const dateType = getGroupDateType(yearsObj);

    if (!dateType) return;

    const season =
      dateType.dateTypeNumber === DATE_TYPE.WINTER_FEE
        ? currentSeason?.winter
        : currentSeason?.regular;
    const isPublished = season
      ? (publishStates.get(
          getPublishStateKey(season.id, dateableId, dateType.id),
        ) ?? null)
      : null;

    states[dateType.dateTypeNumber] = {
      dateTypeId: dateType.id,
      dateTypeNumber: dateType.dateTypeNumber,
      owner: getDateTypeOwner({
        dateTypeNumber: dateType.dateTypeNumber,
        season: ownerSeason,
        dateable,
      }),
      isPublished,
    };
  });

  return states;
}

/**
 * Returns the current regular and winter season from a Park's seasons array.
 * @param {Array<Object>} seasons Park seasons
 * @returns {{regular: Object|null, winter: Object|null}} Current season of each type
 */
function getParkCurrentSeason(seasons) {
  const currentSeasonIds = new Set(getCurrentSeasonIds(seasons));
  const currentSeasons = seasons.filter((season) =>
    currentSeasonIds.has(season.id),
  );

  return {
    regular:
      currentSeasons.find(
        (season) => season.seasonType === SEASON_TYPE.REGULAR,
      ) ?? null,
    winter:
      currentSeasons.find(
        (season) => season.seasonType === SEASON_TYPE.WINTER,
      ) ?? null,
  };
}

/**
 * Adds date type publish state and owner to the Submit table output:
 * dateTypeStates and winterDateTypeStates on each Park, and dateTypeStates on
 * each Park Feature and ParkArea Feature.
 * @param {Array<Object>} parks Parks output array
 * @param {Map<string, boolean>} publishStates Lookup from fetchDateTypePublishStates()
 * @returns {Array<Object>} Parks array with date type states added
 */
export function addDateTypeStatesToParks(parks, publishStates) {
  parks.forEach((park) => {
    const parkRows = {
      currentSeason: getParkCurrentSeason(park.seasons || []),
      dateableId: park.dateableId,
      ownerSeason: { park },
      dateable: park,
      publishStates,
    };

    park.dateTypeStates = buildDateTypeStates({
      ...parkRows,
      groupedDateRanges: park.groupedDateRanges,
    });
    park.winterDateTypeStates = buildDateTypeStates({
      ...parkRows,
      groupedDateRanges: park.winterGroupedDateRanges,
    });

    (park.features || []).forEach((feature) => {
      feature.dateTypeStates = buildDateTypeStates({
        groupedDateRanges: feature.groupedDateRanges,
        currentSeason: feature.currentSeason,
        dateableId: feature.dateableId,
        ownerSeason: { feature },
        dateable: feature,
        publishStates,
      });
    });

    // ParkArea Features share the ParkArea's seasons
    (park.parkAreas || []).forEach((parkArea) => {
      parkArea.features.forEach((feature) => {
        feature.dateTypeStates = buildDateTypeStates({
          groupedDateRanges: feature.groupedDateRanges,
          currentSeason: parkArea.currentSeason,
          dateableId: feature.dateableId,
          ownerSeason: { parkArea },
          dateable: feature,
          publishStates,
        });
      });
    });
  });

  return parks;
}
