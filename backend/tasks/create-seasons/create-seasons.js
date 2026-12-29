// This script creates new blank regular seasons for upcoming years in the DOOT database.
// It will skip creating a season if one already exists for the given operating year and publishable.
// Also creates Group Camping and Picnic Shelter seasons for the year after the operating year.
// Note: Winter seasons are created separately by the create-winter-seasons script.

import "../../env.js";

import { Op } from "sequelize";

import {
  DateRange,
  DateType,
  Feature,
  FeatureType,
  Park,
  ParkArea,
  Season,
} from "../../models/index.js";
import * as SEASON_TYPE from "../../constants/seasonType.js";
import * as FEATURE_TYPE from "../../constants/featureType.js";
import { populateAnnualDateRangesForYear } from "../populate-date-ranges/populate-annual-date-ranges.js";
import { populateBlankDateRangesForYear } from "../populate-date-ranges/populate-blank-date-ranges.js";
import resolveSeasonCreationStatus from "../../utils/resolveSeasonCreationStatus.js";
import {
  createPublishableId,
  createDateableId,
} from "../../utils/seasonHelpers.js";
import { getCurrentDateCollectionYear } from "../../utils/operatingYearHelper.js";

export default async function createSeasons(operatingYear, transaction = null) {
  if (!Number.isInteger(operatingYear)) {
    console.info("Usage example: npm run create-seasons 2027");
    throw new Error("Missing operating year");
  }

  const currentRegularCollectionYear = await getCurrentDateCollectionYear(
    SEASON_TYPE.REGULAR,
    transaction,
  );

  const currentWinterCollectionYear = await getCurrentDateCollectionYear(
    SEASON_TYPE.WINTER,
    transaction,
  );

  // only the current date collection year, the previous year, and the next year are
  // valid for season creation
  if (
    operatingYear < currentRegularCollectionYear - 1 ||
    operatingYear > currentRegularCollectionYear + 1
  ) {
    throw new Error(
      `Invalid operating year ${operatingYear}. Must be between ${
        currentRegularCollectionYear - 1
      } and ${currentRegularCollectionYear + 1}`,
    );
  }

  // the regular collection year can only be one more than the winter collection year
  if (operatingYear > currentWinterCollectionYear + 1) {
    throw new Error(
      `Invalid operating year ${operatingYear}. Regular seasons cannot be created beyond ${
        currentWinterCollectionYear + 1
      } (current winter collection year is ${currentWinterCollectionYear})`,
    );
  }

  console.log(`STARTING CREATE-SEASONS FOR OPERATING YEAR ${operatingYear}\n`);

  // Track the number of rows inserted
  let publishablesAdded = 0;
  let dateablesAdded = 0;
  let seasonsAdded = 0;

  /**
   * Creates a new Publishable ID and associates it with the given record, if it doesn't already have one.
   * @param {Park|ParkArea|Feature} record The record to check and update
   * @returns {Promise<number>} The record's Publishable ID
   */
  async function createPublishable(record) {
    const { key, added } = await createPublishableId(record, transaction);

    if (added) publishablesAdded++;
    return key;
  }

  /**
   * Creates a new Dateable ID and associates it with the given record, if it doesn't already have one.
   * @param {Park|ParkArea|Feature} record The record to check and update
   * @returns {Promise<number>} The record's Dateable ID
   */
  async function createDateable(record) {
    const { key, added } = await createDateableId(record, transaction);

    if (added) dateablesAdded++;
    return key;
  }

  /**
   * Creates a new regular Season for the given Publishable ID and operating year, if it doesn't already exist.
   * @param {number} publishableId The Publishable ID to check
   * @param {number} year The operating year for the season
   * @returns {Promise<number>} The ID of the created or existing regular Season
   */
  async function createSeason(publishableId, year) {
    // Create a regular (non-winter) season for this Publishable ID and Operating Year, if it doesn't exist
    const season = await Season.findOne({
      where: {
        publishableId,
        operatingYear: year,
        seasonType: SEASON_TYPE.REGULAR,
      },

      transaction,
    });

    if (season) return season.id;

    // Determine the status of the new season based on annual dates
    const status = await resolveSeasonCreationStatus(
      publishableId,
      SEASON_TYPE.REGULAR,
      transaction,
    );

    const newSeason = await Season.create(
      {
        publishableId,
        operatingYear: year,
        status,
        // New seasons get no DoNotPublishFlags rows: a missing row means allowed to publish
        readyToPublish: true,
        seasonType: SEASON_TYPE.REGULAR,
      },

      { transaction },
    );

    seasonsAdded++;
    return newSeason.id;
  }

  /**
   * Creates blank Tier 2 dates for the given park if it had Tier 2 dates in the previous year.
   * @param {number} dateableId The Park's Dateable ID for the new Season
   * @param {number} seasonId The ID of the Park's new Season
   * @param {Park} park Park record to check and create dates for
   * @param {number} year The operating year for the current season
   * @param {number} tier2DateTypeId The ID of the Tier 2 date type
   * @returns {Promise<DateRange[]>} Returns a Promise that resolves to an array of created DateRanges
   */
  async function createTier2Dates(
    dateableId,
    seasonId,
    park,
    year,
    tier2DateTypeId,
  ) {
    if (!park.hasTier2Dates) return [];

    // If the Park had Tier 2 dates in the previous year,
    // create the same number of blank Tier 2 dates for the new season

    // If any Date Ranges already exist for this season, skip creating new ones
    const existingRanges = await DateRange.findAll({
      where: {
        seasonId,
        dateTypeId: tier2DateTypeId,
      },
      transaction,
    });

    if (existingRanges.length > 0) {
      // Found existing Date Ranges for Season: Skipping creation of new Tier 2 dates
      return [];
    }

    // Check if the park's Dateable ID has any Tier 2 dates in the previous year's regular seasons
    const previousYear = year - 1;
    const previousParkSeasons = await Season.findAll({
      where: {
        publishableId: park.publishableId,
        operatingYear: previousYear,
        seasonType: SEASON_TYPE.REGULAR,
      },

      include: [
        {
          model: DateRange,
          as: "dateRanges",
          required: true,
          where: { dateTypeId: tier2DateTypeId },
        },
      ],

      transaction,
    });

    // Create DateRange records for each Season's Tier 2 dates
    let numCreated = 0;
    const insertQueries = previousParkSeasons.map(async (oldSeason) => {
      if (!oldSeason.dateRanges.length) return null;

      // Create a new blank DateRange for each Tier 2 date in the old season
      const createData = oldSeason.dateRanges.map(() => ({
        seasonId,
        dateableId,
        dateTypeId: tier2DateTypeId,
        startDate: null,
        endDate: null,
      }));

      // Create the DateRange records in bulk
      numCreated += createData.length;
      return DateRange.bulkCreate(createData, { transaction });
    });

    const allDone = await Promise.all(insertQueries);

    console.log(
      `Created ${numCreated} blank Tier 2 dates for park ${park.name} (Publishable ${park.publishableId})`,
    );

    return allDone;
  }

  console.log(`Creating regular Seasons for ${operatingYear}`);

  // Step 1: Create new regular Seasons for every Park

  // Get all active Parks
  const parks = await Park.findAll({
    attributes: ["id", "name", "publishableId", "dateableId", "hasTier2Dates"],
    where: { hasDates: true },
    transaction,
  });

  console.log(`Found ${parks.length} active Parks`);

  // Get the Tier 2 DateType
  const tier2DateType = await DateType.findOne({
    where: {
      name: "Tier 2",
    },
    transaction,
  });

  if (!tier2DateType) {
    console.warn(`Tier 2 DateType not found. Skipping Tier 2 dates creation.`);
  }

  const parksQueries = parks.map(async (park) => {
    // If the park doesn't have a publishableId, add one and associate it
    await createPublishable(park);

    // If the park doesn't have a dateableId, add one and associate it
    const dateableId = await createDateable(park);

    // Create a season for this park's Publishable ID and Operating Year, if it doesn't exist
    const seasonId = await createSeason(park.publishableId, operatingYear);

    if (tier2DateType) {
      // Create blank Tier 2 dates for the park, if applicable
      await createTier2Dates(
        dateableId,
        seasonId,
        park,
        operatingYear,
        tier2DateType.id,
      );
    }
  });

  await Promise.all(parksQueries);

  console.log(`Added ${publishablesAdded} missing Park Publishables`);
  console.log(`Added ${dateablesAdded} missing Park Dateables`);
  console.log(`Added ${seasonsAdded} new Park Seasons\n`);

  // Step 2: Create new regular seasons for every ParkArea with Features in it

  publishablesAdded = 0;
  dateablesAdded = 0;
  seasonsAdded = 0;

  const parkAreaFeatures = await Feature.findAll({
    where: { active: true, hasDates: true },

    include: [
      {
        model: ParkArea,
        as: "parkArea",
        required: true,
        attributes: ["id", "name", "publishableId", "dateableId"],
      },
    ],

    transaction,
  });

  // Get all the ParkAreas with Features
  const parkAreasMap = new Map(
    parkAreaFeatures.map((feature) => [feature.parkArea.id, feature.parkArea]),
  );
  const parkAreasWithFeatures = Array.from(parkAreasMap.values());

  console.log(`Found ${parkAreasWithFeatures.length} ParkAreas with Features`);

  /**
   * Creates new regular Seasons for each ParkArea in the provided array for the given year.
   * Also ensures all Features within each ParkArea have a dateableId.
   * @param {Array<ParkArea>} parkAreas Array of ParkArea records to process.
   * @param {number} year The operating year for which to create seasons.
   * @returns {Promise<void>}
   */
  async function createSeasonsForParkAreas(parkAreas, year) {
    for (const parkArea of parkAreas) {
      // If the parkArea doesn't have a publishableId, add one and associate it
      await createPublishable(parkArea);

      // If the parkArea doesn't have a dateableId, add one and associate it
      await createDateable(parkArea);

      // Create a season for this parkArea's Publishable ID and Operating Year, if it doesn't exist
      await createSeason(parkArea.publishableId, year);

      // Get all active features requiring dates for this parkArea and ensure they have a dateableId
      const features = await Feature.findAll({
        where: {
          parkAreaId: parkArea.id,
          active: true,
          hasDates: true,
        },
        transaction,
      });

      for (const feature of features) {
        // If the feature doesn't have a dateableId, add one and associate it
        await createDateable(feature);
      }
    }
  }

  await createSeasonsForParkAreas(parkAreasWithFeatures, operatingYear);

  console.log(`Added ${publishablesAdded} missing ParkArea Publishables`);
  console.log(`Added ${dateablesAdded} missing ParkArea Dateables`);
  console.log(`Added ${seasonsAdded} new ParkArea Seasons\n`);

  // Step 3: Create new regular seasons for every Feature that doesn't belong to a ParkArea

  publishablesAdded = 0;
  dateablesAdded = 0;
  seasonsAdded = 0;

  const featuresWithoutParkArea = await Feature.findAll({
    where: {
      active: true,
      hasDates: true,
      // Find Features with null parkAreaId
      parkAreaId: null,
    },

    transaction,
  });

  console.log(
    `Found ${featuresWithoutParkArea.length} Features with no ParkArea`,
  );

  /**
   * Creates new regular Seasons for each Feature in the provided array for the given year.
   * @param {Array<Feature>} features Array of Feature records to process.
   * @param {number} year The operating year for which to create seasons.
   * @returns {Promise<void>}
   */
  async function createSeasonsForFeatures(features, year) {
    for (const feature of features) {
      // If the feature doesn't have a publishableId, add one and associate it
      await createPublishable(feature);

      // If the feature doesn't have a dateableId, add one and associate it
      await createDateable(feature);

      // Create a season for this feature's Publishable ID and Operating Year, if it doesn't exist
      await createSeason(feature.publishableId, year);
    }
  }

  await createSeasonsForFeatures(featuresWithoutParkArea, operatingYear);

  console.log(`Added ${publishablesAdded} missing Feature Publishables`);
  console.log(`Added ${dateablesAdded} missing Feature Dateables`);
  console.log(`Added ${seasonsAdded} new Feature Seasons\n`);

  // Step 4: Create new regular seasons for the following year for every Group Camping or Picnic Shelter Feature
  const nextYear = operatingYear + 1;

  console.log(
    `Creating Group Camping and Picnic Shelter regular seasons for ${nextYear}`,
  );

  publishablesAdded = 0;
  dateablesAdded = 0;
  seasonsAdded = 0;

  // Find all features that need to request dates for next year
  const nextYearFeatures = await Feature.findAll({
    // Only active features requiring dates in the BC Parks reservation system
    where: {
      active: true,
      hasDates: true,
      inReservationSystem: true,
    },

    include: {
      model: FeatureType,
      as: "featureType",
      required: true,

      where: {
        featureTypeNumber: {
          [Op.in]: [FEATURE_TYPE.GROUP_CAMPGROUND, FEATURE_TYPE.PICNIC_SHELTER],
        },
      },
    },

    transaction,
  });

  console.log(
    `Found ${nextYearFeatures.length} Group Camping/Picnic Shelter Features`,
  );

  // Collect unique parkAreaIds from Group Camping/Picnic Shelter features that belong to a ParkArea
  const uniqueParkAreaIds = [
    ...new Set(
      nextYearFeatures
        .filter((feature) => feature.parkAreaId)
        .map((feature) => feature.parkAreaId),
    ),
  ];

  const nextYearParkAreas = await ParkArea.findAll({
    where: { id: uniqueParkAreaIds },
    transaction,
  });

  // Create seasons for each unique ParkArea
  await createSeasonsForParkAreas(nextYearParkAreas, nextYear);

  // For Group Camping/Picnic Shelter features that do NOT belong to a ParkArea, create seasons for the feature itself
  const independentFeatures = nextYearFeatures.filter(
    (feature) => !feature.parkAreaId,
  );

  await createSeasonsForFeatures(independentFeatures, nextYear);

  console.log(
    `Added ${publishablesAdded} missing Group Camping/Picnic Shelter Feature Publishables`,
  );
  console.log(
    `Added ${dateablesAdded} missing Group Camping/Picnic Shelter Feature Dateables`,
  );
  console.log(
    `Added ${seasonsAdded} new Group Camping/Picnic Shelter Feature Seasons\n`,
  );

  // Populate DateRanges for the new seasons based on previous year if isDateRangeAnnual is TRUE
  await populateAnnualDateRangesForYear(operatingYear, transaction);

  // Populate blank DateRanges for the new seasons
  await populateBlankDateRangesForYear(operatingYear, transaction);

  // Populate blank DateRanges for the next year (which was just created for Group Camping)
  await populateBlankDateRangesForYear(nextYear, transaction);

  console.log(`Done creating seasons for ${operatingYear}\n`);
}

// Run directly:
if (process.argv[1] === new URL(import.meta.url).pathname) {
  // Get the operating year from command line arguments
  const operatingYear = Number(process.argv[2]);

  // Run all queries in a transaction
  const transaction = await Season.sequelize.transaction();

  try {
    await createSeasons(operatingYear, transaction);
    await transaction.commit();
    console.log("\nTransaction committed successfully");
  } catch (err) {
    await transaction.rollback();
    console.error("Transaction rolled back due to error:", err);
    throw err;
  }
}
