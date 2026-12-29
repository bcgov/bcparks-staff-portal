import { Op } from "sequelize";
import { Router } from "express";
import _ from "lodash";
import sequelize from "../../db/connection.js";
import {
  Park,
  Season,
  FeatureType,
  ParkAreaType,
  DateRange,
  DateType,
  Feature,
  ParkArea,
  AccessGroup,
  GateDetail,
  User,
  UserAccessGroup,
  SeasonChangeLog,
} from "../../models/index.js";
import asyncHandler from "express-async-handler";
import checkUserRoles, {
  getRolesFromAuth,
} from "../../utils/checkUserRoles.js";
import {
  addRequiredApprovalFlagsToCurrentSeasons,
  fetchSeasonIdsWithGateHistory,
} from "../../utils/seasonApprovalHelpers.js";
import getCurrentSeasonIds from "../../utils/getCurrentSeasonIds.js";
import { getPublishedSeasonIds } from "../../utils/publishingStatus.js";
import * as DATE_TYPE from "../../constants/dateType.js";
import * as STATUS from "../../constants/seasonStatus.js";
import * as SEASON_TYPE from "../../constants/seasonType.js";
import * as USER_ROLES from "../../constants/userRoles.js";

// Constants
const router = Router();

// Functions

/**
 * Fetches active Features that collect dates, with their FeatureType, as plain objects.
 * @param {Object} where Additional Sequelize WHERE conditions for Features
 * @param {Array} order Sequelize order clause (sorting in SQL keeps the database's name collation)
 * @returns {Promise<Array<Object>>} Plain Feature objects with a nested featureType
 */
function fetchFeatures(where, order) {
  return Feature.findAll({
    attributes: [
      "id",
      "dateableId",
      "publishableId",
      "parkId",
      "parkAreaId",
      "name",
      "hasBackcountryPermits",
      "hasReservations",
      "hasWinterFeeDates",
      "inReservationSystem",
      "datesCanSpan2Years",
    ],
    where: { ...where, active: true, hasDates: true },
    include: [
      {
        model: FeatureType,
        as: "featureType",
        // Skip Features without a FeatureType. (With `nest`, a missing
        // optional include would come back as an object of nulls.)
        required: true,
        attributes: ["id", "featureTypeNumber", "name"],
      },
    ],
    order,
    raw: true,
    nest: true,
  });
}

/**
 * Fetches Seasons with their DateRanges and DateTypes as plain objects, grouped by publishableId.
 * @param {Array<number>} publishableIds Publishable IDs to fetch Seasons for
 * @param {number} minYear Minimum operating year to filter seasons by (inclusive)
 * @param {string|null} seasonStatus Optional status filter (e.g., 'published').
 *   Published seasons keep the "approved" status, so "published" and "approved"
 *   are told apart by their publish state.
 * @returns {Promise<Object<number, Array<Object>>>} publishableId -> Seasons, each with dateRanges
 */
async function fetchSeasonsByPublishableId(
  publishableIds,
  minYear,
  seasonStatus,
) {
  if (publishableIds.length === 0) return {};

  // Published seasons are stored as "approved"
  const queryStatus =
    seasonStatus === STATUS.PUBLISHED ? STATUS.APPROVED : seasonStatus;

  // DateTypes are a small lookup table, joined to DateRanges in JS below
  const [statusSeasons, dateTypes] = await Promise.all([
    Season.findAll({
      attributes: [
        "id",
        "publishableId",
        "status",
        "informationSvcApproved",
        "reservationSvcApproved",
        "seasonType",
        "readyToPublish",
        "operatingYear",
        "savedWithErrors",
      ],
      where: {
        publishableId: publishableIds,
        operatingYear: {
          [Op.gte]: minYear,
        },
        ...(queryStatus ? { status: queryStatus } : {}),
      },
      // Stable order for the response
      order: [["id", "ASC"]],
      raw: true,
    }),
    DateType.findAll({
      attributes: ["id", "dateTypeNumber", "name"],
      raw: true,
    }),
  ]);

  const publishedSeasonIds = await getPublishedSeasonIds(
    statusSeasons.map((season) => season.id),
  );

  // Match each status filter to the status the frontend shows
  let seasons = statusSeasons;

  if (seasonStatus === STATUS.PUBLISHED) {
    seasons = statusSeasons.filter((season) =>
      publishedSeasonIds.has(season.id),
    );
  } else if (seasonStatus === STATUS.APPROVED) {
    seasons = statusSeasons.filter(
      (season) => !publishedSeasonIds.has(season.id),
    );
  }

  // All DateRanges for these Seasons, including ranges for each Season's Features
  // (callers filter them by dateableId)
  const dateRanges =
    seasons.length > 0
      ? await DateRange.findAll({
          attributes: [
            "id",
            "seasonId",
            "dateableId",
            "dateTypeId",
            "startDate",
            "endDate",
          ],
          where: { seasonId: seasons.map((season) => season.id) },
          order: [["id", "ASC"]],
          raw: true,
        })
      : [];

  const dateTypesById = new Map(
    dateTypes.map((dateType) => [dateType.id, dateType]),
  );
  const dateRangesBySeasonId = _.groupBy(dateRanges, "seasonId");

  return _.groupBy(
    seasons.map((season) => ({
      ...season,
      // Published, and not edited since (the season status stays "approved")
      isPublished: publishedSeasonIds.has(season.id),
      // seasonId and dateTypeId are only lookup keys, so they're left out of the output
      dateRanges: (dateRangesBySeasonId[season.id] || []).map((dateRange) => ({
        id: dateRange.id,
        dateableId: dateRange.dateableId,
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
        dateType: dateTypesById.get(dateRange.dateTypeId) ?? null,
      })),
    })),
    "publishableId",
  );
}

/**
 * Removes winter Seasons unless the Feature or ParkArea has winter fee dates,
 * so the table doesn't show winter fee rows where they don't apply.
 * @param {Array<Object>} seasons Seasons to filter
 * @param {boolean} hasWinterFeeDates Whether winter Seasons should be kept
 * @returns {Array<Object>} Filtered Seasons
 */
function filterWinterSeasons(seasons, hasWinterFeeDates) {
  if (hasWinterFeeDates) return seasons;

  return seasons.filter((season) => season.seasonType !== SEASON_TYPE.WINTER);
}

/**
 * Returns a Feature with its Seasons added.
 * @param {Object} feature Plain Feature object
 * @param {Object<number, Array<Object>>} seasonsByPublishableId publishableId -> Seasons lookup
 * @returns {Object} Feature with a seasons array
 */
function addFeatureSeasons(feature, seasonsByPublishableId) {
  return {
    ...feature,
    seasons: filterWinterSeasons(
      seasonsByPublishableId[feature.publishableId] || [],
      feature.hasWinterFeeDates,
    ),
  };
}

/**
 * Fetches the Parks for the dates table, and their ParkAreas, as plain objects.
 * Each query reads one table (plus required lookups), and the results are
 * grouped into the nested Park/ParkArea/Feature/Season shape in JS.
 * @param {Object} options Query options
 * @param {number} options.operatingYear Minimum operating year to filter seasons by (inclusive)
 * @param {string|null} options.seasonStatus Optional season status filter
 * @param {boolean} options.hasAllParkAccess Whether the user can see all Parks
 * @param {string} [options.username] Username to filter Parks by access group
 * @returns {Promise<{parks: Array<Object>, parkAreas: Array<Object>}>} Parks with seasons and
 * features, and their ParkAreas with seasons and features
 */
async function fetchParksAndParkAreas({
  operatingYear,
  seasonStatus,
  hasAllParkAccess,
  username,
}) {
  const parkRows = await Park.findAll({
    attributes: [
      "id",
      "dateableId",
      "publishableId",
      "orcs",
      "name",
      "hasTier1Dates",
      "hasTier2Dates",
      "hasWinterFeeDates",
      "managementAreas",
      "inReservationSystem",
    ],
    where: { hasDates: true },
    // Without all-park access, users only see Parks in their access groups
    include: hasAllParkAccess
      ? []
      : [
          {
            model: AccessGroup,
            as: "accessGroups",
            attributes: [],
            through: { attributes: [] },
            required: true,
            include: [
              {
                model: User,
                as: "users",
                attributes: [],
                where: { username },
                through: {
                  model: UserAccessGroup,
                  attributes: [],
                },
                required: true,
              },
            ],
          },
        ],
    order: [["name", "ASC"]],
    raw: true,
  });

  // The access group join returns a Park once per matching group, so dedupe.
  // These are candidates: Parks without Seasons are removed below.
  const candidateParks = _.uniqBy(parkRows, "id");
  const candidateParkIds = candidateParks.map((park) => park.id);

  const [parkFeatures, parkAreaRows] = await Promise.all([
    // Publishable Features that aren't part of a ParkArea
    fetchFeatures(
      {
        parkId: candidateParkIds,
        parkAreaId: null,
        publishableId: {
          [Op.ne]: null,
        },
      },
      [["name", "ASC"]],
    ),
    // ParkAreas of the candidate Parks, filtered to the included Parks below
    ParkArea.findAll({
      attributes: [
        "id",
        "dateableId",
        "publishableId",
        "parkId",
        "name",
        "inReservationSystem",
      ],
      where: { parkId: candidateParkIds },
      include: [
        {
          model: ParkAreaType,
          as: "parkAreaType",
          attributes: ["id", "parkAreaTypeNumber", "name"],
          // Skip ParkAreas without a type (and avoid an object of nulls from `nest`)
          required: true,
        },
      ],
      order: [["name", "ASC"]],
      raw: true,
      nest: true,
    }),
  ]);

  // Features that are part of a ParkArea, in display order: by FeatureType rank, then name
  const areaFeatures = await fetchFeatures(
    { parkAreaId: parkAreaRows.map((parkArea) => parkArea.id) },
    [
      [{ model: FeatureType, as: "featureType" }, "rank", "ASC"],
      ["name", "ASC"],
    ],
  );

  // One Season query for every Park, ParkArea and Feature.
  // _.compact drops records without a publishableId (they can't have Seasons).
  const seasonsByPublishableId = await fetchSeasonsByPublishableId(
    _.compact(
      [
        ...candidateParks,
        ...parkFeatures,
        ...parkAreaRows,
        ...areaFeatures,
      ].map((record) => record.publishableId),
    ),
    operatingYear,
    seasonStatus,
  );

  const parkFeaturesByParkId = _.groupBy(parkFeatures, "parkId");

  // Only include Parks with at least one Season in the requested years (and status)
  const parks = candidateParks
    .filter((park) => seasonsByPublishableId[park.publishableId])
    .map((park) => ({
      ...park,
      seasons: seasonsByPublishableId[park.publishableId],
      features: (parkFeaturesByParkId[park.id] || []).map((feature) =>
        addFeatureSeasons(feature, seasonsByPublishableId),
      ),
    }));

  const parkIds = new Set(parks.map((park) => park.id));
  const areaFeaturesByParkAreaId = _.groupBy(areaFeatures, "parkAreaId");

  // Only include ParkAreas of included Parks that have at least one active Feature with dates
  const parkAreas = parkAreaRows
    .filter(
      (parkArea) =>
        parkIds.has(parkArea.parkId) && areaFeaturesByParkAreaId[parkArea.id],
    )
    .map((parkArea) => {
      const features = areaFeaturesByParkAreaId[parkArea.id].map((feature) =>
        addFeatureSeasons(feature, seasonsByPublishableId),
      );

      return {
        ...parkArea,
        features,
        // ParkArea winter fee dates come from its Features, so keep
        // winter Seasons only if a Feature has winter fee dates
        seasons: filterWinterSeasons(
          seasonsByPublishableId[parkArea.publishableId] || [],
          features.some((feature) => feature.hasWinterFeeDates),
        ),
      };
    });

  return { parks, parkAreas };
}

/**
 * Groups date ranges hierarchically by type name and year.
 * Optionally filters out PARK_GATE_OPEN type if hasGate is false.
 * @param {Array<Object>} dateRanges Array of date range objects with dateType
 * @param {boolean|null} [hasGate=null] If false, filter out PARK_GATE_OPEN type
 * @returns {Object} Nested map: {dateTypeName: {year: [ranges]}}
 * @example
 * {"Operation": {2024: [...], 2025: [...]}, "Winter": {2024: [...]}}
 *
 */
function groupDateRangesByTypeAndYear(dateRanges, hasGate = null) {
  // filter out invalid dateRanges
  let validRanges = dateRanges.filter((dateRange) => dateRange.dateType);

  // filter out "Park gate open" dateType if hasGate is explicitly false at the park level
  if (hasGate === false) {
    validRanges = validRanges.filter(
      (dateRange) =>
        dateRange.dateType.dateTypeNumber !== DATE_TYPE.PARK_GATE_OPEN,
    );
  }

  // group by dateType name
  return _.mapValues(
    _.groupBy(validRanges, (dateRange) => dateRange.dateType.name),
    (ranges) => {
      const byYear = _.groupBy(ranges, "operatingYear");

      return byYear;
    },
  );
}

/**
 * Creates standardized date range output object.
 * @param {Object} dateRange Raw date range from database
 * @param {number} operatingYear Operating year for context
 * @param {boolean} readyToPublish Whether the season is ready to publish
 * @returns {Object} Formatted date range with id, dates, type, and year
 */
function buildDateRangeObject(dateRange, operatingYear, readyToPublish) {
  return {
    id: dateRange.id,
    dateableId: dateRange.dateableId,
    startDate: dateRange.startDate,
    endDate: dateRange.endDate,
    dateType: dateRange.dateType
      ? {
          id: dateRange.dateType.id,
          dateTypeNumber: dateRange.dateType.dateTypeNumber,
          name: dateRange.dateType.name,
        }
      : null,
    readyToPublish,
    // Add the Season's operating year for grouping
    operatingYear,
  };
}

/**
 * Extracts most recent season for each season type (REGULAR and WINTER).
 * @param {Array<Object>|null} seasons Array of season objects
 * @returns {Object} {regular: season|null, winter: season|null} - Most recent of each type
 */
function buildCurrentSeasonOutput(seasons) {
  if (!seasons || seasons.length === 0) return { regular: null, winter: null };

  // group seasons by seasonType
  const seasonsByType = _.groupBy(seasons, "seasonType");

  // find the most recent season (highest operatingYear) for each type
  const regularSeason = seasonsByType.regular
    ? _.maxBy(seasonsByType.regular, "operatingYear")
    : null;

  const winterSeason = seasonsByType.winter
    ? _.maxBy(seasonsByType.winter, "operatingYear")
    : null;

  return {
    regular: regularSeason,
    winter: winterSeason,
  };
}

/**
 * Flattens nested season.dateRanges into single array with season context.
 * @param {Array<Object>} seasons Array of season objects containing dateRanges
 * @returns {Array<Object>} Flattened array of standardized date range objects
 */
function getAllDateRanges(seasons) {
  return _.flatMap(seasons, (season) =>
    (season.dateRanges || []).map((dateRange) =>
      buildDateRangeObject(
        dateRange,
        season.operatingYear,
        season.readyToPublish,
      ),
    ),
  );
}

/**
 * Returns a shallow copy of a season, so metadata added to one copy
 * (e.g. hasNotes on a currentSeason) doesn't appear in other outputs.
 * @param {Object} season Plain season object
 * @returns {Object} Copy of the season
 */
function getPlainSeason(season) {
  return { ...season };
}

/**
 * Queries SeasonChangeLogs table to check for non-empty notes and returns a lookup map.
 * @param {Array<number>} seasonIds Array of season IDs to check
 * @returns {Promise<Map<number, boolean>>} Map of seasonId -> hasNotes (boolean)
 */
async function fetchAndMapSeasonNotes(seasonIds) {
  if (seasonIds.length === 0) {
    return new Map();
  }

  // Query the SeasonChangeLogs table for the given season IDs to check for notes
  const notesResult = await sequelize.query(
    `SELECT DISTINCT "s"."id" as "seasonId",
      EXISTS(
        SELECT 1 FROM "SeasonChangeLogs" scl
        WHERE scl."seasonId" = s."id" AND TRIM(scl."notes") != ''
      ) as "hasNotes"
    FROM "Seasons" s
    WHERE s."id" IN (${seasonIds.map(() => "?").join(",")})`,
    {
      replacements: seasonIds,
      type: sequelize.QueryTypes.SELECT,
    },
  );

  const seasonNotesMap = new Map();

  notesResult.forEach((row) => {
    seasonNotesMap.set(row.seasonId, row.hasNotes);
  });

  return seasonNotesMap;
}

/**
 * Formats feature output with filtered seasons and optional currentSeason.
 * @param {Object} feature Feature with id, dateableId, seasons, etc.
 * @param {Array<Object>} seasons Parent seasons array to filter from
 * @param {boolean} [includeCurrentSeason=true] Whether to include computed currentSeason
 * @param {Map<number, boolean|null>} [hasGateByPublishableId=new Map()] Publishable ID -> hasGate lookup map
 * @returns {Object} Formatted feature with id, name, seasons, groupedDateRanges, etc.
 */
function buildFeatureOutput(
  feature,
  seasons,
  includeCurrentSeason = true,
  hasGateByPublishableId = new Map(),
) {
  // filter seasons if dateRange's dateableId matches feature's dateableId
  const filteredSeasons = (seasons || [])
    // first, filter seasons that have at least one matching dateRange
    .filter((season) =>
      (getPlainSeason(season).dateRanges || []).some(
        (dateRange) => dateRange.dateableId === feature.dateableId,
      ),
    )
    .map((season) => {
      const plainSeason = getPlainSeason(season);

      return {
        ...plainSeason,
        dateRanges: (plainSeason.dateRanges || [])
          .filter((dateRange) => dateRange.dateableId === feature.dateableId)
          // Remove reservation date ranges if hasReservations is false
          .filter(
            (dateRange) =>
              feature.hasReservations ||
              dateRange.dateType?.name !== "Reservation",
          ),
      };
    });

  // get date ranges for park.feature
  const featureDateRanges = getAllDateRanges(filteredSeasons);

  const output = {
    id: feature.id,
    dateableId: feature.dateableId,
    publishableId: feature.publishableId,
    parkAreaId: feature.parkAreaId,
    name: feature.name,
    hasBackcountryPermits: feature.hasBackcountryPermits,
    hasReservations: feature.hasReservations,
    hasWinterFeeDates: feature.hasWinterFeeDates,
    inReservationSystem: feature.inReservationSystem,
    datesCanSpan2Years: feature.datesCanSpan2Years,
    hasGate: hasGateByPublishableId.get(feature.publishableId) ?? null,
    featureType: {
      id: feature.featureType.id,
      name: feature.featureType.name,
      featureTypeNumber: feature.featureType.featureTypeNumber,
    },
    seasons: filteredSeasons,
    groupedDateRanges: groupDateRangesByTypeAndYear(featureDateRanges),
  };

  if (includeCurrentSeason) {
    const currentSeason = buildCurrentSeasonOutput(feature.seasons);

    // Convert current season objects to plain objects (metadata will be added later)
    if (currentSeason.regular) {
      currentSeason.regular = getPlainSeason(currentSeason.regular);
    }
    if (currentSeason.winter) {
      currentSeason.winter = getPlainSeason(currentSeason.winter);
    }
    output.currentSeason = currentSeason;
  }

  return output;
}

/**
 * Adds hasNotes and lastUpdated metadata to current seasons.
 * Returns the parks array with metadata added to season objects at all levels.
 * @param {Array<Object>} parks Array of park objects with seasons, parkAreas, features
 * @param {Set<number>} currentSeasonIds Set of current season IDs to update
 * @param {Map<number, boolean>} seasonNotesMap seasonId -> hasNotes lookup
 * @param {Map<number, Object>} lastUpdatedMap seasonId -> lastUpdated lookup
 * @returns {Array<Object>} Parks array with metadata added to current seasons
 */
function addSeasonChangelogMetadata(
  parks,
  currentSeasonIds,
  seasonNotesMap,
  lastUpdatedMap,
) {
  // Adds hasNotes and lastUpdated metadata to a season object if it is a current season.
  function addMetadataToSeason(season) {
    if (currentSeasonIds.has(season.id)) {
      season.hasNotes = !!seasonNotesMap.get(season.id);
      season.lastUpdated = lastUpdatedMap.get(season.id) ?? null;
    }
  }

  parks.forEach((park) => {
    // Park-level seasons
    park.seasons.forEach(addMetadataToSeason);

    // ParkArea-level seasons
    park.parkAreas.forEach((parkArea) => {
      // ParkArea-level currentSeason
      if (parkArea.currentSeason?.regular)
        addMetadataToSeason(parkArea.currentSeason.regular);
      if (parkArea.currentSeason?.winter)
        addMetadataToSeason(parkArea.currentSeason.winter);
    });

    // Features (not part of a parkArea)
    park.features.forEach((feature) => {
      // Feature-level currentSeason
      if (feature.currentSeason?.regular)
        addMetadataToSeason(feature.currentSeason.regular);
      if (feature.currentSeason?.winter)
        addMetadataToSeason(feature.currentSeason.winter);
    });
  });

  return parks;
}

/**
 * Formats park area output with features, seasons, and current-season data.
 * @param {Object} parkArea ParkArea with seasons, features, parkAreaType
 * @param {Map<number, boolean|null>} [hasGateByPublishableId=new Map()] Publishable ID -> hasGate lookup map
 * @returns {Object} Formatted park area with id, name, features, seasons, currentSeason, etc.
 */
function buildParkAreaOutput(parkArea, hasGateByPublishableId = new Map()) {
  // get date ranges for parkArea
  const parkAreaDateRanges = getAllDateRanges(parkArea.seasons);

  // Get a distinct list of feature types in the park area for filtering purposes
  const featureTypes = _.uniqBy(
    parkArea.features.map((feature) => feature.featureType),
    "id",
  );

  // get a current season
  const currentSeason = buildCurrentSeasonOutput(parkArea.seasons);

  // Convert current season objects to plain objects (metadata will be added later)
  if (currentSeason.regular) {
    currentSeason.regular = getPlainSeason(currentSeason.regular);
  }
  if (currentSeason.winter) {
    currentSeason.winter = getPlainSeason(currentSeason.winter);
  }

  return {
    id: parkArea.id,
    dateableId: parkArea.dateableId,
    publishableId: parkArea.publishableId,
    name: parkArea.name,
    inReservationSystem: parkArea.inReservationSystem,
    hasGate: hasGateByPublishableId.get(parkArea.publishableId) ?? null,
    features: parkArea.features.map((feature) =>
      buildFeatureOutput(
        feature,
        parkArea.seasons,
        false,
        hasGateByPublishableId,
      ),
    ),
    featureTypes,
    parkAreaType: parkArea.parkAreaType,
    // Build parkArea seasons array without metadata. Metadata (hasNotes, lastUpdated)
    // will be added in `addSeasonChangelogMetadata` for current seasons only.
    seasons: parkArea.seasons.map((season) => getPlainSeason(season)),
    currentSeason,
    groupedDateRanges: groupDateRangesByTypeAndYear(parkAreaDateRanges),
  };
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    // Constants
    const currentYear = new Date().getFullYear();
    const requestedOperatingYear = Number.parseInt(req.query.operatingYear, 10);
    const minAllowedOperatingYear = currentYear - 1;

    // Default to the previous operating year so the response includes both the prior and current seasons.
    // If an operatingYear is explicitly requested, clamp to a safe lower bound.
    const operatingYear = Number.isNaN(requestedOperatingYear)
      ? minAllowedOperatingYear
      : Math.max(requestedOperatingYear, minAllowedOperatingYear);
    const seasonStatus =
      typeof req.query.seasonStatus === "string"
        ? req.query.seasonStatus
        : null;
    const hasAllParkAccess = checkUserRoles(getRolesFromAuth(req.auth), [
      USER_ROLES.DOOT_ALL_PARK_ACCESS,
    ]);

    // Fetch Parks and ParkAreas (with their Features and Seasons) and hasGate values in parallel.
    // hasGate is fetched for all GateDetails; records for other entities are never looked up.
    const [{ parks, parkAreas }, hasGateRows] = await Promise.all([
      fetchParksAndParkAreas({
        operatingYear,
        seasonStatus,
        hasAllParkAccess,
        username: req.user?.username,
      }),
      GateDetail.findAll({
        attributes: ["publishableId", "hasGate"],
        raw: true,
      }),
    ]);

    // Attach each Park's ParkAreas
    const parkAreasByParkId = _.groupBy(parkAreas, "parkId");

    parks.forEach((park) => {
      park.parkAreas = parkAreasByParkId[park.id] || [];
    });

    // Compute current season IDs across all levels (parks, parkAreas, and their features)
    // so lastUpdated can be populated for every current season in the response.
    // parkAreas must be fetched before this can run.
    // "Current season" is the highest operatingYear per seasonType.
    const currentSeasonIds = new Set([
      // Park-level current seasons
      ...parks.flatMap((park) => getCurrentSeasonIds(park.seasons)),

      // Park Feature current seasons
      ...parks.flatMap((park) =>
        park.features.flatMap((feature) =>
          getCurrentSeasonIds(feature.seasons),
        ),
      ),

      // ParkArea current seasons
      ...parkAreas.flatMap((parkArea) => getCurrentSeasonIds(parkArea.seasons)),

      // ParkArea Feature current seasons
      ...parkAreas.flatMap((parkArea) =>
        parkArea.features.flatMap((feature) =>
          getCurrentSeasonIds(feature.seasons),
        ),
      ),
    ]);

    // Fetch season notes for current seasons only
    const seasonNotesQuery = fetchAndMapSeasonNotes(
      Array.from(currentSeasonIds),
    );

    // Fetch last updated info for current seasons (if any)
    const lastUpdatedQuery =
      currentSeasonIds.size > 0
        ? SeasonChangeLog.findAll({
            attributes: ["id", "seasonId", "createdAt"],
            where: {
              seasonId: { [Op.in]: [...currentSeasonIds] },
            },
            include: [
              {
                model: User,
                as: "user",
                attributes: ["name"],
                required: false,
              },
            ],
            order: [
              ["seasonId", "ASC"],
              ["createdAt", "DESC"],
            ],
            raw: true,
            nest: true,
          })
        : Promise.resolve([]);

    // Fetch season notes and last updated info in parallel
    const [seasonNotesMap, lastUpdatedResult] = await Promise.all([
      seasonNotesQuery,
      lastUpdatedQuery,
    ]);

    // Fetch gate history for all current seasons in one query so the approval
    // calculation below remains synchronous.
    const seasonIdsWithGateHistory =
      await fetchSeasonIdsWithGateHistory(currentSeasonIds);

    // Build hasGate lookup map by publishableId.
    const hasGateByPublishableId = new Map();

    hasGateRows.forEach(({ publishableId, hasGate }) => {
      hasGateByPublishableId.set(publishableId, hasGate);
    });

    // Build lookup map for lastUpdated by seasonId
    // Take only first result per seasonId (most recent due to sorting in query)
    const lastUpdatedMap = new Map();

    lastUpdatedResult.forEach((row) => {
      if (!lastUpdatedMap.has(row.seasonId)) {
        lastUpdatedMap.set(row.seasonId, {
          createdAt: row.createdAt,
          createdBy: row.user?.name ?? "Unknown",
        });
      }
    });

    let output = parks.map((park) => {
      const [regularSeasons, winterSeasons] = _.partition(
        park.seasons,
        (season) => season.seasonType === SEASON_TYPE.REGULAR,
      );
      // Get date ranges for park
      // For regular seasons, exclude Winter fee dates
      const parkDateRanges = getAllDateRanges(regularSeasons).filter(
        (dateRange) =>
          dateRange.dateType?.dateTypeNumber !== DATE_TYPE.WINTER_FEE,
      );
      // For winter seasons, only include Winter fee dates
      const parkWinterDateRanges = getAllDateRanges(winterSeasons).filter(
        (dateRange) =>
          dateRange.dateType?.dateTypeNumber === DATE_TYPE.WINTER_FEE,
      );
      // Get hasGate for park
      const parkHasGate =
        hasGateByPublishableId.get(park.publishableId) ?? null;

      return {
        id: park.id,
        dateableId: park.dateableId,
        publishableId: park.publishableId,
        name: park.name,
        orcs: park.orcs,
        hasGate: parkHasGate,
        hasTier1Dates: park.hasTier1Dates,
        hasTier2Dates: park.hasTier2Dates,
        hasWinterFeeDates: park.hasWinterFeeDates,
        inReservationSystem: park.inReservationSystem,
        groupedDateRanges: groupDateRangesByTypeAndYear(
          parkDateRanges,
          parkHasGate,
        ),
        winterGroupedDateRanges:
          groupDateRangesByTypeAndYear(parkWinterDateRanges),
        features: park.features.map((feature) =>
          buildFeatureOutput(
            feature,
            feature.seasons,
            true,
            hasGateByPublishableId,
          ),
        ),
        parkAreas: park.parkAreas.map((parkArea) =>
          buildParkAreaOutput(parkArea, hasGateByPublishableId),
        ),
        // Build park-level seasons array with all seasons. Metadata (hasNotes, lastUpdated)
        // will be added in post-processing for current seasons only.
        seasons: park.seasons.map((season) => ({
          id: season.id,
          publishableId: season.publishableId,
          operatingYear: season.operatingYear,
          status: season.status,
          isPublished: season.isPublished,
          informationSvcApproved: season.informationSvcApproved,
          reservationSvcApproved: season.reservationSvcApproved,
          readyToPublish: season.readyToPublish,
          dateRanges: season.dateRanges.map((dateRange) =>
            buildDateRangeObject(
              dateRange,
              season.operatingYear,
              season.readyToPublish,
            ),
          ),
          seasonType: season.seasonType,
        })),
      };
    });

    output = addSeasonChangelogMetadata(
      output,
      currentSeasonIds,
      seasonNotesMap,
      lastUpdatedMap,
    );

    output = addRequiredApprovalFlagsToCurrentSeasons(
      output,
      seasonIdsWithGateHistory,
    );

    res.json(output);
  }),
);

// GET /parks/metadata
// Returns supplemental park data needed for table filtering.
// Separated from main `/parks` payload so data can be lazy-loaded.
// Frontend merges this into parks array by park id once resolved, then enables filters.
router.get(
  "/metadata",
  asyncHandler(async (req, res) => {
    const hasAllParkAccess = checkUserRoles(getRolesFromAuth(req.auth), [
      USER_ROLES.DOOT_ALL_PARK_ACCESS,
    ]);

    const parks = await Park.findAll({
      attributes: ["id", "managementAreas"],
      where: { hasDates: true },
      include: [
        {
          model: AccessGroup,
          as: "accessGroups",
          attributes: ["id"],
          through: {
            attributes: [],
          },
          required: !hasAllParkAccess,
          include: hasAllParkAccess
            ? []
            : [
                {
                  model: User,
                  as: "users",
                  attributes: [],
                  where: { username: req.user?.username },
                  through: {
                    model: UserAccessGroup,
                    attributes: [],
                  },
                  required: true,
                },
              ],
        },
      ],
    });

    const output = parks.map((park) => ({
      id: park.id,
      section: park.managementAreas.map((area) => area.section),
      managementArea: park.managementAreas.map((area) => area.mgmtArea),
      accessGroups: park.accessGroups,
    }));

    res.json(output);
  }),
);

export default router;
