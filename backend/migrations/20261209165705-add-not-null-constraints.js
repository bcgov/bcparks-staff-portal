// Columns that always have a value. Each table maps to its columns.
const NOT_NULL_COLUMNS = {
  Seasons: ["operatingYear", "status", "publishableId", "editable"],
  DateRanges: ["seasonId", "dateTypeId", "dateableId"],
  Features: ["name", "parkId", "active", "hasReservations"],
  ParkAreas: ["name", "parkId"],
  Parks: ["name", "orcs"],
  DateRangeAnnuals: ["publishableId", "dateableId", "dateTypeId"],
  DateTypes: ["name"],
  FeatureTypes: ["name"],
  AccessGroups: ["name"],
};

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      // Check every column first so the error lists all columns with nulls
      const columnsWithNulls = [];

      for (const [table, columns] of Object.entries(NOT_NULL_COLUMNS)) {
        for (const column of columns) {
          const [result] = await queryInterface.sequelize.query(
            `SELECT COUNT(*) AS count FROM "${table}" WHERE "${column}" IS NULL`,
            { type: Sequelize.QueryTypes.SELECT, transaction },
          );

          if (Number(result.count) > 0) {
            columnsWithNulls.push(`${table}.${column} (${result.count})`);
          }
        }
      }

      if (columnsWithNulls.length > 0) {
        throw new Error(
          `Cannot add NOT NULL constraints. These columns have nulls: ${columnsWithNulls.join(", ")}. ` +
            "Fill in or remove those rows before running this migration.",
        );
      }

      // Raw SQL instead of changeColumn: changeColumn on a foreign key column
      // adds a second, duplicate FK constraint.
      for (const [table, columns] of Object.entries(NOT_NULL_COLUMNS)) {
        for (const column of columns) {
          await queryInterface.sequelize.query(
            `ALTER TABLE "${table}" ALTER COLUMN "${column}" SET NOT NULL`,
            { transaction },
          );
        }
      }
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const [table, columns] of Object.entries(NOT_NULL_COLUMNS)) {
        for (const column of columns) {
          await queryInterface.sequelize.query(
            `ALTER TABLE "${table}" ALTER COLUMN "${column}" DROP NOT NULL`,
            { transaction },
          );
        }
      }
    });
  },
};
