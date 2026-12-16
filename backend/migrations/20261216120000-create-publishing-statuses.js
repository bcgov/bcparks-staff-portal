/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      // System user for rows written by scripts, tasks and seeds without a
      // real user, so PublishingStatuses.userId can be NOT NULL.
      // Real usernames always have an identity-provider suffix (e.g. @idir),
      // so no login can match "system". Inserting an explicit id doesn't move
      // the Users id sequence.
      await queryInterface.bulkInsert(
        "Users",
        [
          {
            id: 0,
            username: "system",
            name: "System",
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ],
        { transaction },
      );

      // Publish state for each Season + Dateable + DateType, and for the gate
      // hours of each regular season (null dateableId and dateTypeId).
      // Rows are never updated: each change adds a revision, and the current
      // state is the row with isLatestRevision = true.
      await queryInterface.createTable(
        "PublishingStatuses",
        {
          id: {
            type: Sequelize.INTEGER,
            autoIncrement: true,
            primaryKey: true,
            allowNull: false,
          },
          seasonId: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: {
              model: "Seasons",
              key: "id",
            },
          },
          isGateDetail: {
            type: Sequelize.BOOLEAN,
            allowNull: false,
          },
          dateableId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: {
              model: "Dateables",
              key: "id",
            },
          },
          dateTypeId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: {
              model: "DateTypes",
              key: "id",
            },
          },
          revisionNumber: {
            type: Sequelize.INTEGER,
            allowNull: false,
          },
          isLatestRevision: {
            type: Sequelize.BOOLEAN,
            allowNull: false,
          },
          isPublished: {
            type: Sequelize.BOOLEAN,
            allowNull: false,
          },
          publishedData: {
            type: Sequelize.JSONB,
            allowNull: true,
          },
          userId: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: {
              model: "Users",
              key: "id",
            },
          },
          seasonChangeLogId: {
            type: Sequelize.INTEGER,
            allowNull: true,
            references: {
              model: "SeasonChangeLogs",
              key: "id",
            },
          },
          createdAt: {
            type: Sequelize.DATE,
            allowNull: false,
            defaultValue: Sequelize.literal("NOW()"),
          },
        },
        { transaction },
      );

      // Gate rows have no Dateable or DateType; date-type rows have both
      await queryInterface.sequelize.query(
        `
        ALTER TABLE "PublishingStatuses"
          ADD CONSTRAINT "PublishingStatuses_gate_detail_key_check" CHECK (
            ("isGateDetail" AND "dateableId" IS NULL AND "dateTypeId" IS NULL)
            OR (NOT "isGateDetail" AND "dateableId" IS NOT NULL AND "dateTypeId" IS NOT NULL)
          ),
          ADD CONSTRAINT "PublishingStatuses_published_data_check" CHECK (
            "isPublished" = ("publishedData" IS NOT NULL)
          );
        `,
        { transaction },
      );

      // NULLS NOT DISTINCT (Postgres 15+) so gate rows, which have null
      // dateableId and dateTypeId, can't be duplicated
      await queryInterface.sequelize.query(
        `
        CREATE UNIQUE INDEX "publishing_statuses_key_revision_unique"
          ON "PublishingStatuses" ("seasonId", "dateableId", "dateTypeId", "revisionNumber")
          NULLS NOT DISTINCT;
        `,
        { transaction },
      );

      // At most one current row per key. If two revisions are written at once,
      // the second one fails instead of leaving two current rows.
      await queryInterface.sequelize.query(
        `
        CREATE UNIQUE INDEX "publishing_statuses_key_latest_unique"
          ON "PublishingStatuses" ("seasonId", "dateableId", "dateTypeId")
          NULLS NOT DISTINCT
          WHERE "isLatestRevision";
        `,
        { transaction },
      );

      // Find a note's revisions from the SeasonChangeLog history
      await queryInterface.addIndex(
        "PublishingStatuses",
        ["seasonChangeLogId"],
        {
          name: "publishing_statuses_season_change_log_id_idx",
          transaction,
        },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.dropTable("PublishingStatuses", { transaction });

      await queryInterface.bulkDelete("Users", { id: 0 }, { transaction });
    });
  },
};
