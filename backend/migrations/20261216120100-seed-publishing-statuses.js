// Seeds PublishingStatuses from "published" seasons, then sets
// those seasons back to "approved". Seeded rows use the System user and the
// migration time.

// Published seasons with their most recent SeasonChangeLog
const PUBLISHED_SEASONS_CTE = `
  WITH "publishedSeasons" AS (
    SELECT
      s.id AS "seasonId",
      s."seasonType",
      "latestLog".id AS "seasonChangeLogId",
      "latestLog"."gateDetailNewValue"
    FROM "Seasons" s
    LEFT JOIN LATERAL (
      SELECT scl.id, scl."gateDetailNewValue"
      FROM "SeasonChangeLogs" scl
      WHERE scl."seasonId" = s.id
      ORDER BY scl."createdAt" DESC, scl.id DESC
      LIMIT 1
    ) "latestLog" ON TRUE
    WHERE s.status = 'published'
  )
`;

// Matches only the rows this seed writes
const SEEDED_ROWS_CONDITION = `
  "revisionNumber" = 1
  AND "userId" = 0
  AND "publishedData" IN ('[]'::jsonb, '{}'::jsonb)
`;

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      // Date types: one published row per Dateable + DateType with date ranges
      // in the season, including blank and partial ranges and inactive
      // features. Park area dateables were never published, so skip them.
      // What was sent isn't rebuilt, so publishedData is an empty array.
      await queryInterface.sequelize.query(
        `
        ${PUBLISHED_SEASONS_CTE}
        INSERT INTO "PublishingStatuses" (
          "seasonId", "isGateDetail", "dateableId", "dateTypeId",
          "revisionNumber", "isLatestRevision", "isPublished", "publishedData",
          "userId", "seasonChangeLogId", "createdAt"
        )
        SELECT DISTINCT
          ps."seasonId", FALSE, dr."dateableId", dr."dateTypeId",
          1, TRUE, TRUE, '[]'::jsonb,
          0, ps."seasonChangeLogId", NOW()
        FROM "publishedSeasons" ps
        JOIN "DateRanges" dr ON dr."seasonId" = ps."seasonId"
        WHERE dr."dateableId" IS NOT NULL
          AND dr."dateTypeId" IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM "ParkAreas" pa WHERE pa."dateableId" = dr."dateableId"
          );
        `,
        { transaction },
      );

      // Gate hours: regular seasons only, and only when the most recent
      // SeasonChangeLog records the gate values. publishedData is an empty
      // object because what was sent isn't rebuilt.
      await queryInterface.sequelize.query(
        `
        ${PUBLISHED_SEASONS_CTE}
        INSERT INTO "PublishingStatuses" (
          "seasonId", "isGateDetail", "dateableId", "dateTypeId",
          "revisionNumber", "isLatestRevision", "isPublished", "publishedData",
          "userId", "seasonChangeLogId", "createdAt"
        )
        SELECT
          ps."seasonId", TRUE, NULL, NULL,
          1, TRUE, TRUE, '{}'::jsonb,
          0, ps."seasonChangeLogId", NOW()
        FROM "publishedSeasons" ps
        WHERE ps."seasonType" = 'regular'
          AND ps."gateDetailNewValue" IS NOT NULL
          AND jsonb_typeof(ps."gateDetailNewValue") <> 'null';
        `,
        { transaction },
      );

      // Publish state now lives in PublishingStatuses, so the season status
      // only records approval. No SeasonChangeLog row is written for this.
      await queryInterface.bulkUpdate(
        "Seasons",
        { status: "approved" },
        { status: "published" },
        { transaction },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      // Mark seasons published again if they have a published row, or if
      // their most recent SeasonChangeLog is a publish. A published season
      // that got no rows and whose last log wasn't a publish (for example,
      // one with no date ranges) can't be told apart and stays "approved".
      await queryInterface.sequelize.query(
        `
        UPDATE "Seasons" s
        SET status = 'published'
        WHERE s.status = 'approved'
          AND (
            EXISTS (
              SELECT 1 FROM "PublishingStatuses"
              WHERE "seasonId" = s.id AND ${SEEDED_ROWS_CONDITION}
            )
            OR (
              SELECT scl."statusNewValue"
              FROM "SeasonChangeLogs" scl
              WHERE scl."seasonId" = s.id
              ORDER BY scl."createdAt" DESC, scl.id DESC
              LIMIT 1
            ) = 'published'
          );
        `,
        { transaction },
      );

      // Keep revisions written after the seed
      await queryInterface.sequelize.query(
        `DELETE FROM "PublishingStatuses" WHERE ${SEEDED_ROWS_CONDITION};`,
        { transaction },
      );
    });
  },
};
