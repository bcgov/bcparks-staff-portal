import { Router } from "express";
import asyncHandler from "express-async-handler";
import { Op } from "sequelize";
import { format } from "date-fns";
import _ from "lodash";

import sequelize from "../../db/connection.js";
import {
  DateRange,
  DateRangeAnnual,
  DateType,
  Feature,
  FeatureType,
  GateDetail,
  Park,
  ParkArea,
  Season,
  SeasonChangeLog,
} from "../../models/index.js";

import { checkPermissions } from "../../middleware/permissions.js";
import * as USER_ROLES from "../../constants/userRoles.js";

import * as STATUS from "../../constants/seasonStatus.js";
import * as FEATURE_TYPE from "../../constants/featureType.js";
import * as SEASON_TYPE from "../../constants/seasonType.js";
import splitArray from "../../utils/splitArray.js";
import { GATE_DETAIL_ATTRIBUTES } from "../../utils/seasonDataHelpers.js";
import { queueStrapiTask } from "../../utils/strapi/strapiTaskQueue.js";
import {
  addPublishingRevisions,
  getPublishedSeasonIds,
  lockSeasonsForPublish,
  retireUnsentKeys,
} from "../../utils/publishingStatus.js";

const router = Router();

const FEATURE_ATTRIBUTES = [
  "id",
  "publishableId",
  "dateableId",
  "orcsFeatureNumber",
];

// ensures non-feature rows appear before features
const NON_FEATURE_SORT_INDEX = -1;

/**
 * Returns the sort index for the given feature type ID.
 * @param {number} featureTypeNumber the human-assigned identifier from Strapi for the feature type
 * @returns {number} the sort index
 */
function getSortIndex(featureTypeNumber) {
  const index = FEATURE_TYPE.SORT_ORDER.indexOf(featureTypeNumber);

  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

/**
 * Flattens the seasons into a simple array for easier sorting.
 * @param {Array} seasons the array of season objects
 * @returns {Array} the flattened array of season objects
 */
function flattenSeasons(seasons) {
  return seasons.flatMap((season) => {
    const baseRow = {
      id: season.id,
      parkName: season.parkName,
      operatingYear: season.operatingYear,
      displayOperatingYear: season.displayOperatingYear,
      parkAreaName: season.parkAreaName,
      readyToPublish: season.readyToPublish,
      publishableType: season.publishableType,
      seasonType: season.seasonType,
    };

    if (season.publishableType === "feature") {
      return [
        {
          ...baseRow,
          featureName: season.publishable.name,
          sortIndex: getSortIndex(
            season.publishable.featureType.featureTypeNumber,
          ),
        },
      ];
    }

    // If publishable has features array, create a row for each feature
    if (
      season.publishable?.features &&
      season.publishable.features.length > 0
    ) {
      return season.publishable.features.map((feature) => ({
        ...baseRow,
        featureName: feature.name,
        sortIndex: getSortIndex(feature.featureType.featureTypeNumber),
      }));
    }

    // Otherwise, create a single row without feature data
    return [
      {
        ...baseRow,
        featureName: "",
        sortIndex: NON_FEATURE_SORT_INDEX,
      },
    ];
  });
}

/**
 * Sorts the flattened list of seasons.
 * @param {Array} seasons the flattened array of season objects
 * @returns {Array} the sorted array of season objects
 */
function sortFlattenedSeasons(seasons) {
  // Sort the flattened list
  return _.sortBy(seasons, [
    (item) => item.parkName.toLowerCase(),
    "sortIndex",
    (item) => item.parkAreaName.toLowerCase(),
    "operatingYear",
    (item) => item.featureName.toLowerCase(),
  ]);
}

/**
 * Groups the sorted flattened seasons into rows with featureNames arrays.
 * Each row is one season, so every row's id can be published.
 * @param {Array} flattened the sorted flattened array of season objects
 * @returns {Array} the grouped array of season objects
 */
function groupSeasons(flattened) {
  const groupedSeasons = [];

  const seasonMap = new Map();

  flattened.forEach((item) => {
    // Park Area seasons flatten into one item per Feature with the same season id,
    // so grouping by id rebuilds those rows without merging separate seasons
    const key = item.id;

    if (seasonMap.has(key)) {
      if (item.featureName) {
        seasonMap.get(key).featureNames.push(item.featureName);
      }
    } else {
      seasonMap.set(key, {
        id: item.id,
        parkName: item.parkName,
        operatingYear: item.operatingYear,
        displayOperatingYear: item.displayOperatingYear,
        parkAreaName: item.parkAreaName,
        readyToPublish: item.readyToPublish,
        featureNames: item.featureName ? [item.featureName] : [],
        publishableType: item.publishableType,
        seasonType: item.seasonType,
        sortIndex: item.sortIndex,
      });
    }
  });

  groupedSeasons.push(...seasonMap.values());

  return groupedSeasons;
}

/**
 * Returns Winter fee Features that should appear in ParkArea rows on the publish table.
 * @param {Array} features ParkArea Features from the publishable payload
 * @returns {Array} Filtered Features applicable to the row
 */
function getWinterFeeFeatures(features = []) {
  return features.filter((feature) => feature.hasWinterFeeDates);
}

/**
 * Returns true when any Feature can span two years.
 * @param {Array} features Feature list to inspect
 * @returns {boolean} True when at least one Feature spans two years
 */
function hasAnyTwoYearFeature(features = []) {
  return features.some((feature) => feature.datesCanSpan2Years);
}

router.get(
  "/ready-to-publish",
  asyncHandler(async (req, res) => {
    // Get all seasons that are approved
    const allApprovedSeasons = await Season.findAll({
      where: {
        status: STATUS.APPROVED,
      },
      attributes: [
        "id",
        "publishableId",
        "operatingYear",
        "readyToPublish",
        "seasonType",
      ],
      raw: true,
    });

    // Leave out seasons that are already published and haven't changed since
    const publishedSeasonIds = await getPublishedSeasonIds(
      allApprovedSeasons.map((season) => season.id),
    );
    const approvedSeasons = allApprovedSeasons.filter(
      (season) => !publishedSeasonIds.has(season.id),
    );

    // Return if no seasons found
    if (!approvedSeasons || approvedSeasons.length === 0) {
      return res.send({ seasons: [] });
    }

    // Get all publishableIds and build a lookup
    const publishableIds = approvedSeasons.map((s) => s.publishableId);
    const publishableMap = new Map();

    // Return if no valid publishableIds
    if (publishableIds.length === 0) {
      return res.send({ seasons: [] });
    }

    // Find all parks, parkAreas, and features with matching publishableId
    const [parks, parkAreas, features] = await Promise.all([
      Park.findAll({
        where: { publishableId: { [Op.in]: publishableIds } },
        attributes: ["id", "publishableId", "name"],
        raw: true,
      }),
      ParkArea.findAll({
        where: { publishableId: { [Op.in]: publishableIds } },
        attributes: ["id", "publishableId", "name"],
        include: [
          { model: Park, as: "park", attributes: ["id", "name"] },
          {
            model: Feature,
            as: "features",
            attributes: [
              "id",
              "name",
              "hasDates",
              "hasWinterFeeDates",
              "datesCanSpan2Years",
            ],
            // Match the Features that formatParkAreaData publishes to Strapi
            where: { active: true, hasDates: true },
            required: false,
            include: [
              {
                model: FeatureType,
                as: "featureType",
                attributes: ["featureTypeNumber"],
              },
            ],
          },
        ],
      }),
      Feature.findAll({
        where: { publishableId: { [Op.in]: publishableIds } },
        attributes: ["id", "publishableId", "name", "datesCanSpan2Years"],
        include: [
          { model: Park, as: "park", attributes: ["id", "name"] },
          { model: ParkArea, as: "parkArea", attributes: ["id", "name"] },
          {
            model: FeatureType,
            as: "featureType",
            attributes: ["featureTypeNumber"],
          },
        ],
      }),
    ]);

    parks.forEach((park) =>
      publishableMap.set(park.publishableId, {
        type: "park",
        ...park,
      }),
    );
    parkAreas.forEach((parkArea) =>
      publishableMap.set(parkArea.publishableId, {
        type: "parkArea",
        ...parkArea.toJSON(),
      }),
    );
    features.forEach((feature) =>
      publishableMap.set(feature.publishableId, {
        type: "feature",
        ...feature.toJSON(),
      }),
    );

    // Build output
    const output = approvedSeasons.map((season) => {
      let publishable = publishableMap.get(season.publishableId);

      // Determine displayOperatingYear based on publishable type and season type
      let displayOperatingYear = season.operatingYear;

      const operatingYear = Number(season.operatingYear);
      const nextYear = operatingYear + 1;

      // Show a display name for the operating year
      if (publishable?.type === "park") {
        displayOperatingYear =
          season.seasonType === SEASON_TYPE.WINTER
            ? `${operatingYear} – ${nextYear} Winter fee`
            : `${operatingYear} Tiers and gate`;
      } else if (publishable?.type === "feature") {
        // If Feature season dates can span 2 years, show both years
        if (publishable.datesCanSpan2Years) {
          displayOperatingYear = `${operatingYear} – ${nextYear}`;
        }
      } else if (publishable?.type === "parkArea") {
        const applicableFeatures =
          season.seasonType === SEASON_TYPE.WINTER
            ? getWinterFeeFeatures(publishable.features)
            : publishable.features;

        // If any Feature in the ParkArea has dates that can span 2 years, show both years
        const canSpan2Years = hasAnyTwoYearFeature(applicableFeatures);

        if (canSpan2Years) {
          displayOperatingYear = `${operatingYear} – ${nextYear}`;
        }

        publishable = {
          ...publishable,
          features: applicableFeatures,
        };
      }

      if (!publishable) {
        console.warn(
          `No publishable entity found for publishableId: ${season.publishableId}`,
        );
      }

      // Extract names based on publishable type
      let parkName = "-";
      let parkAreaName = "-";

      if (publishable?.type === "park") {
        parkName = publishable.name || "-";
      } else if (publishable?.type === "parkArea") {
        parkName = publishable.park?.name || "-";
        parkAreaName = publishable.name || "-";
      } else if (publishable?.type === "feature") {
        parkName = publishable.park?.name || "-";
        parkAreaName = publishable.parkArea?.name || "-";
      }

      return {
        id: season.id,
        operatingYear: season.operatingYear,
        displayOperatingYear,
        readyToPublish: season.readyToPublish,
        publishableType: publishable?.type ?? null,
        publishable: publishable ?? null,
        parkName,
        parkAreaName,
        seasonType: season.seasonType,
      };
    });

    // Flatten, sort, and group the seasons for output
    const flattenedSeasons = flattenSeasons(output);
    const sortedFlattenedSeasons = sortFlattenedSeasons(flattenedSeasons);
    const groupedSeasons = groupSeasons(sortedFlattenedSeasons);

    return res.send({ seasons: groupedSeasons });
  }),
);

/**
 * Returns the publishable entity (park, park area, or feature) for a given season.
 * @param {Season} season The season object to check
 * @returns {Object|null} Object with the type and publishable entity, or null if not found
 */
function getPublishableEntity(season) {
  if (season?.feature) {
    return {
      type: "feature",
      feature: season.feature,
    };
  }

  if (season?.parkArea) {
    return {
      type: "parkArea",
      parkArea: season.parkArea,
    };
  }

  if (season?.park) {
    return {
      type: "park",
      park: season.park,
    };
  }

  return null;
}

/**
 * Formats a Date object to 'YYYY-MM-DD' string format.
 * @param {Date} date The date to format
 * @returns {string} The formatted date string
 */
function formatDate(date) {
  return format(date, "yyyy-MM-dd");
}

/**
 * Fetches date ranges for an entity and season, and formats them for publishing.
 * @param {Object} entity The entity object (e.g., Park, Feature)
 * @param {Season} season The season object
 * @param {Transaction} [transaction] Sequelize transaction for the queries,
 *   so a publish reads with the connection that holds its season locks
 * @returns {Promise<{dateRanges: Array, publishedDateTypes: Array}>} The formatted
 *   DateRange objects (may be empty, e.g. hasGate=false with no tiers), and the
 *   same ranges grouped into one publish state entry per date type
 */
async function formatDateRanges(entity, season, transaction = null) {
  // Fetch all date ranges for this season
  const dateRangesRows = await DateRange.findAll({
    attributes: ["id", "startDate", "endDate", "dateTypeId"],

    where: {
      seasonId: season.id,
      dateableId: entity.dateableId,
    },

    include: [
      {
        model: DateType,
        as: "dateType",
        attributes: ["id", "dateTypeNumber"],
      },
    ],

    transaction,
  });

  // No date ranges is a valid state (e.g. a park with hasGate=false and
  // no tiers has no applicable date types), so publish an empty array rather
  // than blocking the entity's whole publish (gate info, etc).
  if (dateRangesRows.length === 0) {
    return { dateRanges: [], publishedDateTypes: [] };
  }

  // Get all the DateRangeAnnual data for this season/entity
  const dateRangeAnnualsRows = await DateRangeAnnual.findAll({
    where: {
      dateableId: entity.dateableId,
      publishableId: season.publishableId,
    },
    raw: true,
    transaction,
  });

  // Create a map to look up dateRangeAnnual by dateTypeId
  const dateRangeAnnualsByDateType = new Map(
    dateRangeAnnualsRows.map((dateRangeAnnual) => [
      dateRangeAnnual.dateTypeId,
      dateRangeAnnual,
    ]),
  );

  // Transform date ranges to API format
  const formattedRows = dateRangesRows.map((dateRange) => {
    const hasStartDate = Boolean(dateRange.startDate);
    const hasEndDate = Boolean(dateRange.endDate);

    if (hasStartDate !== hasEndDate) {
      throw new Error(
        `Cannot publish partial DateRange ${dateRange.id} for season ${season.id}.`,
      );
    }

    // Look for a matching DateRangeAnnual entry for this date type
    let isDateAnnual = false;
    const dateRangeAnnualData = dateRangeAnnualsByDateType.get(
      dateRange.dateTypeId,
    );

    if (dateRangeAnnualData) {
      isDateAnnual = dateRangeAnnualData.isDateRangeAnnual;
    }

    return {
      dateTypeId: dateRange.dateTypeId,
      formatted: {
        id: dateRange.id,
        isActive: true, // Must be true if the entity has dates being published
        isDateAnnual,
        // null (a blank date) means the date was intentionally cleared in DOOT,
        // Strapi removes it rather than keeping a stale value.
        startDate: hasStartDate ? formatDate(dateRange.startDate) : null,
        endDate: hasEndDate ? formatDate(dateRange.endDate) : null,
        dateTypeNumber: dateRange.dateType.dateTypeNumber,
      },
    };
  });

  // One publish state entry per date type, holding what was sent for it
  const rowsByDateTypeId = _.groupBy(formattedRows, "dateTypeId");
  const publishedDateTypes = Object.values(rowsByDateTypeId).map((rows) => ({
    dateableId: entity.dateableId,
    dateTypeId: rows[0].dateTypeId,
    publishedData: rows.map((row) => row.formatted),
  }));

  return {
    dateRanges: formattedRows.map((row) => row.formatted),
    publishedDateTypes,
  };
}

/**
 * Formats gate details with default values for missing fields.
 * @param {GateDetail} [gateDetails={}] The gate details object (or null, if not found)
 * @returns {Object} Formatted gate info with all required fields
 */
function formatGateInfo(gateDetails = {}) {
  return {
    hasGate: gateDetails?.hasGate ?? false,
    gateOpenTime: gateDetails?.gateOpenTime ?? null,
    gateCloseTime: gateDetails?.gateCloseTime ?? null,
    gateOpensAtDawn: gateDetails?.gateOpensAtDawn ?? false,
    gateClosesAtDusk: gateDetails?.gateClosesAtDusk ?? false,
    gateOpen24Hours: gateDetails?.gateOpen24Hours ?? false,
    gateNote: "", // Currently no note field in GateDetails
  };
}

/**
 * Returns whether gate info should be published with a season's data.
 * Winter fee seasons don't manage gate details, so their items omit gateInfo
 * rather than repeating the gate times already sent with the regular season.
 * @param {Season} season The season object
 * @returns {boolean} True if gate info should be included
 */
function shouldPublishGateInfo(season) {
  return season.seasonType !== SEASON_TYPE.WINTER;
}

/**
 * A season's formatted publish data.
 * @typedef {Object} FormattedSeason
 * @property {Array<Object>} items Items for the publish payload
 * @property {Array<Object>} publishedDateTypes One entry per Dateable + DateType sent,
 *   with its formatted date ranges (see formatDateRanges)
 * @property {Object|null} gateInfo The season's gate info that was sent, or null if none
 */

/**
 * Fetches and formats Park-level data for publishing.
 * @param {Park} park The Park object for the season
 * @param {Season} season The season object
 * @param {Transaction} [transaction] Sequelize transaction for the queries,
 *   so a publish reads with the connection that holds its season locks
 * @returns {Promise<FormattedSeason|null>} Formatted park data for publishing, or null to skip publishing
 */
async function formatParkData(park, season, transaction = null) {
  // Return null to skip publishing if the ORCS code is missing
  // We can't connect to anything in Strapi without this key
  if (!park.orcs) return null;

  try {
    const { dateRanges, publishedDateTypes } = await formatDateRanges(
      park,
      season,
      transaction,
    );

    // Return formatted Park data
    const parkData = {
      // Strapi expects the ORCS code as a number
      orcs: Number(park.orcs),
      operatingYear: season.operatingYear,
      seasonType: season.seasonType,
      dateRanges,
    };

    if (shouldPublishGateInfo(season)) {
      parkData.gateInfo = formatGateInfo(park.gateDetails);
    }

    return {
      items: [parkData],
      publishedDateTypes,
      gateInfo: parkData.gateInfo ?? null,
    };
  } catch (error) {
    console.error("Error formatting date ranges for park:", error);
    return null;
  }
}

/**
 * Fetches and formats Feature-level data for publishing.
 * @param {Feature} feature The Feature object for the season
 * @param {Season} season The season object
 * @param {boolean} includeGateInfo Whether to include gate info (default: false).
 *   Ignored for winter fee seasons, which never include gate info.
 * @param {Transaction} [transaction] Sequelize transaction for the queries,
 *   so a publish reads with the connection that holds its season locks
 * @returns {Promise<FormattedSeason|null>} Formatted feature data for publishing, or null to skip publishing
 */
async function formatFeatureData(
  feature,
  season,
  includeGateInfo = false,
  transaction = null,
) {
  // Return null to skip publishing if the ORCS Feature Number is missing
  // We can't connect to anything in Strapi without this key
  if (!feature.orcsFeatureNumber) return null;

  try {
    const { dateRanges, publishedDateTypes } = await formatDateRanges(
      feature,
      season,
      transaction,
    );

    // Return formatted Feature data
    const featureData = {
      orcsFeatureNumber: feature.orcsFeatureNumber,
      operatingYear: season.operatingYear,
      seasonType: season.seasonType,
      dateRanges,
    };

    // Only include gate info for independent features (not in park area)
    if (includeGateInfo && shouldPublishGateInfo(season)) {
      featureData.gateInfo = formatGateInfo(feature.gateDetails);
    }

    return {
      items: [featureData],
      publishedDateTypes,
      gateInfo: featureData.gateInfo ?? null,
    };
  } catch (error) {
    console.error("Error formatting date ranges for feature:", error);
    return null;
  }
}

/**
 * Formats ParkArea data for publishing, including all Features within the ParkArea.
 * @param {ParkArea} parkArea The ParkArea object
 * @param {Season} season The season object
 * @param {Transaction} [transaction] Sequelize transaction for the queries,
 *   so a publish reads with the connection that holds its season locks
 * @returns {Promise<FormattedSeason|null>} Formatted data for the Area and its Features, or null to skip publishing
 */
async function formatParkAreaData(parkArea, season, transaction = null) {
  // Return null to skip publishing if the ORCS Area Number is missing
  // We can't connect to anything in Strapi without this key
  if (!parkArea.orcsAreaNumber) return null;

  // Format ParkArea data
  const formattedParkArea = {
    orcsAreaNumber: parkArea.orcsAreaNumber,
    operatingYear: season.operatingYear,
    seasonType: season.seasonType,
  };

  if (shouldPublishGateInfo(season)) {
    formattedParkArea.gateInfo = formatGateInfo(parkArea.gateDetails);
  }

  // Get all Features in this ParkArea
  const features = await parkArea.getFeatures({
    attributes: FEATURE_ATTRIBUTES,
    where: {
      active: true,
      hasDates: true,
      ...(season.seasonType === SEASON_TYPE.WINTER
        ? { hasWinterFeeDates: true }
        : {}),
    },
    transaction,
  });

  // Fetch and format data for each applicable Feature in the ParkArea
  const formattedFeatures = [];
  const publishedDateTypes = [];

  for (const feature of features) {
    // Features in park areas should not have gate info
    const featureData = await formatFeatureData(
      feature,
      season,
      false,
      transaction,
    );

    // If the formatting function returned null for any reason,
    // return null to skip publishing this entire Area and its Features
    if (!featureData) return null;

    formattedFeatures.push(...featureData.items);
    publishedDateTypes.push(...featureData.publishedDateTypes);
  }

  return {
    items: [formattedParkArea, ...formattedFeatures],
    publishedDateTypes,
    gateInfo: formattedParkArea.gateInfo ?? null,
  };
}

/**
 * Builds the publish revisions to record for one published season: one per
 * date type sent, plus one for the gate hours when gate info was sent.
 * @param {Season} season The published season
 * @param {FormattedSeason} formattedSeason What was sent for the season
 * @param {number} seasonChangeLogId The SeasonChangeLog recording the publish
 * @returns {Array<Object>} Revision values for addPublishingRevisions
 */
function getPublishRevisions(season, formattedSeason, seasonChangeLogId) {
  const revisions = formattedSeason.publishedDateTypes.map((dateType) => ({
    seasonId: season.id,
    isGateDetail: false,
    dateableId: dateType.dateableId,
    dateTypeId: dateType.dateTypeId,
    isPublished: true,
    publishedData: dateType.publishedData,
    seasonChangeLogId,
  }));

  if (formattedSeason.gateInfo) {
    revisions.push({
      seasonId: season.id,
      isGateDetail: true,
      isPublished: true,
      publishedData: formattedSeason.gateInfo,
      seasonChangeLogId,
    });
  }

  return revisions;
}

// Send data to the API
// For a list of season IDs, fetch the season data from our DB and send it to Strapi
router.post(
  "/publish-to-api/",
  checkPermissions([USER_ROLES.DOOT_APPROVER]),
  asyncHandler(async (req, res) => {
    const seasonIds = req.body.seasonIds;

    // Lock the requested seasons before checking which can be published, and
    // hold the lock until the publish is recorded. A save that commits after
    // the payload is read then waits, and marks its edits unpublished after
    // this publish, instead of having them recorded as published here.
    // The locks are taken without waiting while holding others, so this can't
    // deadlock with a save that locks the same seasons in another order.
    const error = await sequelize.transaction(async (transaction) => {
      await lockSeasonsForPublish(seasonIds, transaction);

      // Fetch all approved seasons that are ready to publish
      const approvedSeasons = await Season.findAll({
        where: {
          id: { [Op.in]: seasonIds },
          status: STATUS.APPROVED,
          readyToPublish: true,
        },

        include: [
          // Entity details for park/area/feature
          {
            model: Park,
            as: "park",

            attributes: ["id", "orcs", "publishableId", "dateableId"],

            include: [
              {
                model: GateDetail,
                as: "gateDetails",
                attributes: GATE_DETAIL_ATTRIBUTES,
              },
            ],
          },

          {
            model: ParkArea,
            as: "parkArea",

            attributes: ["id", "publishableId", "orcsAreaNumber"],

            include: [
              {
                model: GateDetail,
                as: "gateDetails",
                attributes: GATE_DETAIL_ATTRIBUTES,
              },
            ],
          },

          {
            model: Feature,
            as: "feature",

            attributes: FEATURE_ATTRIBUTES,

            include: [
              {
                model: GateDetail,
                as: "gateDetails",
                attributes: GATE_DETAIL_ATTRIBUTES,
              },
            ],
          },
        ],

        transaction,
      });

      // Skip seasons that are already published and haven't changed since
      const alreadyPublishedSeasonIds = await getPublishedSeasonIds(
        approvedSeasons.map((season) => season.id),
        { transaction },
      );
      const seasons = approvedSeasons.filter(
        (season) => !alreadyPublishedSeasonIds.has(season.id),
      );

      // Create a map of gate details by season ID for lookup when creating change logs
      const gateDetailsBySeasonId = new Map(
        seasons.map((season) => {
          const entity = getPublishableEntity(season);
          const gateDetails = entity?.[entity.type]?.gateDetails;

          return [
            season.id,
            shouldPublishGateInfo(season)
              ? (gateDetails?.toJSON() ?? null)
              : null,
          ];
        }),
      );

      // Build array of details for each season to be published
      const publishData = [];

      // Keep the processed seasons and what was sent for each, to record their publish state
      const publishedSeasons = [];

      if (seasons.length === 0) {
        // Skip sending to Strapi if there are no seasons to publish
        return "No seasons found to publish.";
      }

      for (const season of seasons) {
        const publishableEntity = getPublishableEntity(season);

        if (!publishableEntity) {
          console.warn(
            `No publishable entity found for publishableId: ${season.publishableId} (season ID: ${season.id})`,
          );
          continue;
        }

        let formattedSeason = null;

        if (publishableEntity.type === "park") {
          // If the Season is for a Park, fetch the Park-level dates and format the data
          formattedSeason = await formatParkData(
            publishableEntity.park,
            season,
            transaction,
          );
        } else if (publishableEntity.type === "feature") {
          // If the season is for a Feature, fetch the Feature's dates and format the data
          // Independent features (not in park area) should include gate info
          formattedSeason = await formatFeatureData(
            publishableEntity.feature,
            season,
            true,
            transaction,
          );
        } else if (publishableEntity.type === "parkArea") {
          // If the season is for a Park Area, fetch the Park Area's feature dates and format the data
          formattedSeason = await formatParkAreaData(
            publishableEntity.parkArea,
            season,
            transaction,
          );
        }

        // If the formatting function returned null for any reason,
        // skip publishing this Park, Feature, or Park Area and its Features
        if (!formattedSeason) continue;

        // Add the formatted data to the publishing payload
        publishData.push(...formattedSeason.items);
        publishedSeasons.push({ season, formattedSeason });
      }

      // If there are some seasons, but they can't be published due to incomplete data
      // (Missing ORCS codes, etc), then quit and return an error
      if (publishData.length === 0) {
        return "No valid publishable data could be generated for the selected seasons.";
      }

      // Split publishData into chunks of ~500KB to avoid exceeding Strapi API limits
      const publishDataChunks = splitArray(publishData, 500 * 1024);

      // Use the first item's operating year as numericData for all chunks
      const numericData = publishData[0].operatingYear;

      // The training environment shares its CMS with dev, so don't send data to Strapi
      if (process.env.BCPARKS_ENVIRONMENT === "training") {
        console.log(
          "Training environment: skipping Strapi publish queue. No data was sent to Strapi.",
        );
      } else {
        // Send each chunk to the Strapi API with a brief delay
        for (const [index, chunk] of publishDataChunks.entries()) {
          // Send chunk of publish data to Strapi API
          await queueStrapiTask({
            action: "doot publish",
            numericData,
            jsonData: chunk,
          });

          // Sleep if there are more chunks remaining
          if (index < publishDataChunks.length - 1) {
            await new Promise((resolve) => setTimeout(resolve, 100)); // 100ms
          }
        }
      }

      // Record the publish. The season status stays "approved": publish state
      // lives in PublishingStatuses, one revision per date type and gate sent.
      // Strapi tasks are already queued, so a failure from here on rolls back
      // only the record, as before.

      // Create a season change log for each published season. Publishing
      // doesn't change the season status or readyToPublish.
      const changeLogs = await SeasonChangeLog.bulkCreate(
        publishedSeasons.map(({ season }) => {
          const gateDetailValue = gateDetailsBySeasonId.get(season.id) ?? null;

          return {
            seasonId: season.id,
            userId: req.user.id,
            notes: "",
            statusOldValue: season.status,
            statusNewValue: season.status,
            readyToPublishOldValue: season.readyToPublish,
            readyToPublishNewValue: season.readyToPublish,
            gateDetailOldValue: gateDetailValue,
            gateDetailNewValue: gateDetailValue,
          };
        }),
        { transaction, returning: true },
      );

      const changeLogIdBySeasonId = new Map(
        changeLogs.map((changeLog) => [changeLog.seasonId, changeLog.id]),
      );

      const revisions = publishedSeasons.flatMap(
        ({ season, formattedSeason }) =>
          getPublishRevisions(
            season,
            formattedSeason,
            changeLogIdBySeasonId.get(season.id),
          ),
      );

      // Publishing covers the whole form, so anything the form no longer
      // sends (e.g. Gate dates after hasGate was turned off, or an inactive
      // Feature) is retired rather than left unpublished forever
      await retireUnsentKeys(
        publishedSeasons.map(({ season }) => season.id),
        revisions,
        { transaction },
      );

      // Mark each date type and gate that was sent as published
      await addPublishingRevisions(revisions, {
        userId: req.user.id,
        transaction,
      });

      return null;
    });

    if (error) {
      console.error(error);
      res.status(400).json({ error });
      return;
    }

    // Send 200 OK response with empty body
    res.send();
  }),
);

export default router;
