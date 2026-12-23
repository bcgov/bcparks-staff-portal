// Seeds DoNotPublishFlags from seasons with readyToPublish = false, following
// the CMS-2143 seeding rules. readyToPublish itself is left unchanged.

// Each not-ready season with its most recent SeasonChangeLog. Seeded rows are
// recorded as the System user (id 0) at the migration time, and link to that
// log through seasonChangeLogId (null when the season has no log).
const NOT_READY_SEASONS_CTE = `
  WITH "notReadySeasons" AS (
    SELECT
      s.id AS "seasonId",
      s."seasonType",
      "latestLog".id AS "seasonChangeLogId"
    FROM "Seasons" s
    LEFT JOIN LATERAL (
      SELECT scl.id
      FROM "SeasonChangeLogs" scl
      WHERE scl."seasonId" = s.id
      ORDER BY scl."createdAt" DESC, scl.id DESC
      LIMIT 1
    ) "latestLog" ON TRUE
    WHERE s."readyToPublish" = FALSE
  )
`;

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    // NOW() is the transaction's start time, so every seeded row gets the
    // same createdAt
    await queryInterface.sequelize.transaction(async (transaction) => {
      // Date types: one flagged row per Dateable + DateType with date ranges
      // in the season, including inactive features. Park area dateables were
      // never published, so skip them.
      await queryInterface.sequelize.query(
        `
        ${NOT_READY_SEASONS_CTE}
        INSERT INTO "DoNotPublishFlags" (
          "seasonId", "isGateDetail", "dateableId", "dateTypeId",
          "revisionNumber", "isLatestRevision", "doNotPublish",
          "userId", "seasonChangeLogId", "createdAt"
        )
        SELECT DISTINCT
          nrs."seasonId", FALSE, dr."dateableId", dr."dateTypeId",
          1, TRUE, TRUE,
          0, nrs."seasonChangeLogId", NOW()
        FROM "notReadySeasons" nrs
        JOIN "DateRanges" dr ON dr."seasonId" = nrs."seasonId"
        WHERE dr."dateableId" IS NOT NULL
          AND dr."dateTypeId" IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM "ParkAreas" pa WHERE pa."dateableId" = dr."dateableId"
          );
        `,
        { transaction },
      );

      // Gate hours: one flagged row for each regular season
      await queryInterface.sequelize.query(
        `
        ${NOT_READY_SEASONS_CTE}
        INSERT INTO "DoNotPublishFlags" (
          "seasonId", "isGateDetail", "dateableId", "dateTypeId",
          "revisionNumber", "isLatestRevision", "doNotPublish",
          "userId", "seasonChangeLogId", "createdAt"
        )
        SELECT
          nrs."seasonId", TRUE, NULL, NULL,
          1, TRUE, TRUE,
          0, nrs."seasonChangeLogId", NOW()
        FROM "notReadySeasons" nrs
        WHERE nrs."seasonType" = 'regular';
        `,
        { transaction },
      );
    });
  },

  async down(queryInterface) {
    // Delete only the seeded rows, so flags set in the app after this
    // migration ran are kept
    await queryInterface.bulkDelete("DoNotPublishFlags", {
      userId: 0,
      revisionNumber: 1,
      doNotPublish: true,
    });
  },
};
