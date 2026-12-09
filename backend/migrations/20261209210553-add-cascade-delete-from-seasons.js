// Foreign keys whose rows belong to the referenced row, so deleting a Season
// also deletes its DateRanges and change logs
const CASCADE_FOREIGN_KEYS = [
  {
    table: "DateRanges",
    field: "seasonId",
    name: "DateRanges_seasonId_fkey",
    references: { table: "Seasons", field: "id" },
  },
  {
    table: "SeasonChangeLogs",
    field: "seasonId",
    name: "SeasonChangeLogs_seasonId_fkey",
    references: { table: "Seasons", field: "id" },
  },
  {
    table: "DateChangeLogs",
    field: "seasonChangeLogId",
    name: "DateChangeLogs_seasonChangeLogId_fkey",
    references: { table: "SeasonChangeLogs", field: "id" },
  },
];

/**
 * Replaces each foreign key with one that has the given delete rule.
 * @param {Object} queryInterface Sequelize QueryInterface
 * @param {Object} transaction Transaction to run the changes in
 * @param {string} onDelete Delete rule, such as "CASCADE" or "NO ACTION"
 * @returns {Promise<void>}
 */
async function replaceForeignKeys(queryInterface, transaction, onDelete) {
  for (const { table, field, name, references } of CASCADE_FOREIGN_KEYS) {
    await queryInterface.removeConstraint(table, name, { transaction });

    await queryInterface.addConstraint(table, {
      fields: [field],
      type: "foreign key",
      name,
      references,
      onDelete,
      transaction,
    });
  }
}

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await replaceForeignKeys(queryInterface, transaction, "CASCADE");
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await replaceForeignKeys(queryInterface, transaction, "NO ACTION");
    });
  },
};
