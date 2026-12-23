/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      // Users_username_unique already indexes Users.username
      await queryInterface.removeIndex("Users", "users_username", {
        transaction,
      });

      // Notes are filtered with TRIM(notes), which can't use this index, and
      // indexing a varchar(2000) can fail inserts with long notes.
      // idx_SeasonChangeLogs_seasonId still covers the seasonId lookups.
      await queryInterface.removeIndex(
        "SeasonChangeLogs",
        "idx_SeasonChangeLogs_seasonId_notes",
        { transaction },
      );

      // Duplicates of AccessGroupParks_parkId_fkey and
      // UserAccessGroups_userId_fkey, with identical definitions.
      // IF EXISTS so environments without the duplicates don't fail.
      await queryInterface.sequelize.query(
        'ALTER TABLE "AccessGroupParks" DROP CONSTRAINT IF EXISTS "AccessGroupParks_parkId_fkey1"',
        { transaction },
      );
      await queryInterface.sequelize.query(
        'ALTER TABLE "UserAccessGroups" DROP CONSTRAINT IF EXISTS "UserAccessGroups_userId_fkey1"',
        { transaction },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addIndex("Users", ["username"], {
        name: "users_username",
        transaction,
      });

      await queryInterface.addIndex("SeasonChangeLogs", ["seasonId", "notes"], {
        name: "idx_SeasonChangeLogs_seasonId_notes",
        transaction,
      });

      await queryInterface.addConstraint("AccessGroupParks", {
        fields: ["parkId"],
        type: "foreign key",
        name: "AccessGroupParks_parkId_fkey1",
        references: {
          table: "Parks",
          field: "id",
        },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        transaction,
      });
      await queryInterface.addConstraint("UserAccessGroups", {
        fields: ["userId"],
        type: "foreign key",
        name: "UserAccessGroups_userId_fkey1",
        references: {
          table: "Users",
          field: "id",
        },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        transaction,
      });
    });
  },
};
