/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      // "Do not publish" flag for each Season + Dateable + DateType, and for
      // the gate hours of each regular season. A gate row is still keyed by
      // seasonId (which gives the park and year), with isGateDetail = true
      // and null dateableId and dateTypeId.
      // A key with no row is allowed to publish. Each change adds a revision,
      // and the current state is the row with isLatestRevision = true; after
      // insert, only isLatestRevision changes, when a newer revision is added.
      await queryInterface.createTable(
        "DoNotPublishFlags",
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
          doNotPublish: {
            type: Sequelize.BOOLEAN,
            allowNull: false,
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
        ALTER TABLE "DoNotPublishFlags"
          ADD CONSTRAINT "DoNotPublishFlags_gate_detail_key_check" CHECK (
            ("isGateDetail" AND "dateableId" IS NULL AND "dateTypeId" IS NULL)
            OR (NOT "isGateDetail" AND "dateableId" IS NOT NULL AND "dateTypeId" IS NOT NULL)
          );
        `,
        { transaction },
      );

      // NULLS NOT DISTINCT (Postgres 15+) so gate rows, which have null
      // dateableId and dateTypeId, can't be duplicated
      await queryInterface.sequelize.query(
        `
        CREATE UNIQUE INDEX "do_not_publish_flags_key_revision_unique"
          ON "DoNotPublishFlags" ("seasonId", "dateableId", "dateTypeId", "revisionNumber")
          NULLS NOT DISTINCT;
        `,
        { transaction },
      );

      // At most one current row per key. To add a revision, set the current
      // row's isLatestRevision to false before inserting the new one.
      await queryInterface.sequelize.query(
        `
        CREATE UNIQUE INDEX "do_not_publish_flags_key_latest_unique"
          ON "DoNotPublishFlags" ("seasonId", "dateableId", "dateTypeId")
          NULLS NOT DISTINCT
          WHERE "isLatestRevision";
        `,
        { transaction },
      );

      // Find a note's revisions from the SeasonChangeLog history
      await queryInterface.addIndex(
        "DoNotPublishFlags",
        ["seasonChangeLogId"],
        {
          name: "do_not_publish_flags_season_change_log_id_idx",
          transaction,
        },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("DoNotPublishFlags");
  },
};
