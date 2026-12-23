import _ from "lodash";
import { Op } from "sequelize";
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
import * as SEASON_TYPE from "../constants/seasonType.js";
import { addRevisions } from "./addRevisions.js";

/**
 * A row that can be flagged "do not publish": a date type of a Park or
 * Feature, or the season's gate hours.
 * @typedef {Object} FlagKey
 * @property {boolean} isGateDetail True for the gate hours row
 * @property {number|null} dateableId Dateable ID; null for gate hours
 * @property {number|null} dateTypeId DateType ID; null for gate hours
 */

/**
 * Returns a string that identifies a FlagKey, for lookups.
 * @param {FlagKey} key Flag key, or a DoNotPublishFlag or PublishingStatus row
 * @returns {string} "gate" or "dateableId-dateTypeId"
 */
function keyString({ isGateDetail, dateableId, dateTypeId }) {
  return isGateDetail ? "gate" : `${dateableId}-${dateTypeId}`;
}

/**
 * Returns the rows of a season's form that can be flagged "do not publish".
 * Each season gets a DateRange (blank if needed) for every date type it
 * collects, so its Dateable + DateType pairs come from its DateRanges.
 * @param {Season} season Season with id and seasonType
 * @param {Transaction} [transaction] Optional Sequelize transaction
 * @returns {Promise<Array<FlagKey>>} The season's flag keys
 */
export async function getSeasonFlagKeys(season, transaction = null) {
  const dateRanges = await DateRange.findAll({
    attributes: ["dateableId", "dateTypeId"],
    where: {
      seasonId: season.id,
      dateableId: { [Op.ne]: null },
      dateTypeId: { [Op.ne]: null },
    },
    raw: true,
    transaction,
  });

  // Park area dateables aren't published, so they can't be flagged
  const parkAreas = await ParkArea.findAll({
    attributes: ["dateableId"],
    where: { dateableId: _.uniq(dateRanges.map((range) => range.dateableId)) },
    raw: true,
    transaction,
  });
  const parkAreaDateableIds = new Set(parkAreas.map((area) => area.dateableId));

  const keys = _.uniqBy(
    dateRanges
      // Filter out any date ranges that belong to park areas, since they can't be flagged
      .filter((range) => !parkAreaDateableIds.has(range.dateableId))
      .map(({ dateableId, dateTypeId }) => ({
        isGateDetail: false,
        dateableId,
        dateTypeId,
      })),
    keyString,
  );

  // Only regular seasons have gate hours
  if (season.seasonType === SEASON_TYPE.REGULAR) {
    keys.push({ isGateDetail: true, dateableId: null, dateTypeId: null });
  }

  return keys;
}

/**
 * Returns the automatic note text for a "do not publish" change, e.g.
 * "'Campground: Operation' marked 'Do not publish'".
 * @param {FlagKey|null} key The changed key, or null when all dates changed
 * @param {boolean} doNotPublish The new value
 * @param {Transaction} [transaction] Optional Sequelize transaction
 * @returns {Promise<string>} Note text
 */
async function getNoteText(key, doNotPublish, transaction = null) {
  const state = doNotPublish
    ? "marked 'Do not publish'"
    : "marked 'Ready to publish'";

  // All dates changed at once
  if (!key) return `All dates ${state}`;

  // Gate hours have no Dateable or DateType
  if (key.isGateDetail) return `'Gate hours' ${state}`;

  const [dateType, feature] = await Promise.all([
    DateType.findByPk(key.dateTypeId, { attributes: ["name"], transaction }),
    // Park dateables have no Feature, so their label is just the date type
    Feature.findOne({
      attributes: ["name"],
      where: { dateableId: key.dateableId },
      transaction,
    }),
  ]);
  const label = feature ? `${feature.name}: ${dateType.name}` : dateType.name;

  return `'${label}' ${state}`;
}

/**
 * Sets the "do not publish" flag for some of a season's keys, adding a new
 * DoNotPublishFlag revision for each key whose value changes. Writes one
 * SeasonChangeLog for the change (unless logChange is false), and keeps
 * Season.readyToPublish in step (true when no key is flagged).
 * @param {Object} params Parameters
 * @param {Season} params.season Season model instance
 * @param {Array<FlagKey>} params.keys Keys to set
 * @param {boolean} params.doNotPublish New value
 * @param {boolean} params.allDates True when keys is every key of the season
 *   ("mark all"), false for a single key. It changes how published keys are
 *   handled when flagging: with allDates they're skipped and the rest are
 *   flagged; without it, a published key is refused with a 409. It also makes
 *   the note say "All dates" instead of naming the key.
 * @param {string} [params.notes=""] Optional user note, added after the automatic note
 * @param {boolean} [params.logChange=true] False to skip the SeasonChangeLog,
 *   for changes copied to derived dates rather than made by a user on the form
 * @param {number} params.userId ID of the user making the change
 * @param {Transaction} params.transaction Sequelize transaction
 * @returns {Promise<{readyToPublish: boolean}>} The season's new readyToPublish value
 * @throws {Error} 409 when flagging a single key that's already published
 */
export async function setDoNotPublishFlags({
  season,
  keys,
  doNotPublish,
  allDates,
  notes = "",
  logChange = true,
  userId,
  transaction,
}) {
  let keysToSet = keys;

  // Published dates are already public, so they can't be held back
  if (doNotPublish) {
    const published = await PublishingStatus.findAll({
      attributes: ["isGateDetail", "dateableId", "dateTypeId"],
      where: {
        seasonId: season.id,
        isLatestRevision: true,
        isPublished: true,
      },
      raw: true,
      transaction,
    });
    const publishedKeys = new Set(published.map(keyString));

    keysToSet = keys.filter((key) => !publishedKeys.has(keyString(key)));

    // "Mark all" goes ahead without the published keys; a single published
    // key is refused so the user knows the flag wasn't set
    if (!allDates && keysToSet.length < keys.length) {
      const error = new Error(
        "Conflict: Published dates can't be marked do not publish",
      );

      error.status = 409;
      throw error;
    }
  }

  // Current flags for the whole season, to find what changes and to work out
  // readyToPublish afterwards
  const currentFlags = await DoNotPublishFlag.findAll({
    where: { seasonId: season.id, isLatestRevision: true },
    transaction,
  });
  const currentByKey = _.keyBy(currentFlags, keyString);

  // A key with no row is allowed to publish
  const changedKeys = keysToSet.filter(
    (key) =>
      (currentByKey[keyString(key)]?.doNotPublish ?? false) !== doNotPublish,
  );

  // The season is ready when no key is flagged after this change: start from
  // the keys flagged now, then add or remove the changed keys
  const flaggedKeys = new Set(
    currentFlags.filter((flag) => flag.doNotPublish).map(keyString),
  );

  changedKeys.forEach((key) =>
    doNotPublish
      ? flaggedKeys.add(keyString(key))
      : flaggedKeys.delete(keyString(key)),
  );

  const readyToPublish = flaggedKeys.size === 0;

  const userNote = notes.trim();

  // Nothing changed and there's nothing to log
  if (changedKeys.length === 0 && !userNote) return { readyToPublish };

  // Revisions link to the change log entry, when there is one
  let seasonChangeLogId = null;

  if (logChange) {
    const noteText = await getNoteText(
      allDates ? null : keys[0],
      doNotPublish,
      transaction,
    );

    // Create a season change log entry with the note and the old and new readyToPublish status
    const seasonChangeLog = await SeasonChangeLog.create(
      {
        seasonId: season.id,
        userId,
        notes: userNote ? `${noteText}\n${userNote}` : noteText,
        statusOldValue: season.status,
        statusNewValue: season.status,
        readyToPublishOldValue: season.readyToPublish,
        readyToPublishNewValue: readyToPublish,
      },
      { transaction },
    );

    seasonChangeLogId = seasonChangeLog.id;
  }

  // Add revisions for the changed keys
  await addRevisions(
    DoNotPublishFlag,
    changedKeys.map((key) => ({
      key: { seasonId: season.id, ...key },
      data: { doNotPublish, userId, seasonChangeLogId },
    })),
    transaction,
  );

  // Update the season's readyToPublish column if it has changed
  if (season.readyToPublish !== readyToPublish) {
    await Season.update(
      { readyToPublish },
      { where: { id: season.id }, transaction },
    );
  }

  return { readyToPublish };
}
