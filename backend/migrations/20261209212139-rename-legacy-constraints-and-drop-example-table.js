// Constraints still named after the old Campgrounds table and Strapi columns.
// Renaming a primary key or unique constraint also renames its index.
const CONSTRAINT_RENAMES = [
  { table: "ParkAreas", from: "Campgrounds_pkey", to: "ParkAreas_pkey" },
  {
    table: "ParkAreas",
    from: "Campgrounds_parkId_fkey",
    to: "ParkAreas_parkId_fkey",
  },
  {
    table: "FeatureTypes",
    from: "FeatureTypes_strapiId_key",
    to: "FeatureTypes_featureTypeNumber_key",
  },
  {
    table: "ParkAreas",
    from: "ParkAreas_strapiOrcsAreaNumber_key",
    to: "ParkAreas_orcsAreaNumber_key",
  },
  {
    table: "Features",
    from: "Features_strapiOrcsFeatureNumber_key",
    to: "Features_orcsFeatureNumber_key",
  },
];

/**
 * Renames each constraint that has its old name, and skips the rest,
 * so an environment with different names doesn't fail.
 * @param {Object} queryInterface Sequelize QueryInterface
 * @param {Object} transaction Transaction to run the changes in
 * @param {Array<{table: string, from: string, to: string}>} renames Constraints to rename
 * @returns {Promise<void>}
 */
async function renameConstraints(queryInterface, transaction, renames) {
  for (const { table, from, to } of renames) {
    const [constraint] = await queryInterface.sequelize.query(
      "SELECT 1 FROM pg_constraint WHERE conname = :from",
      {
        replacements: { from },
        type: queryInterface.sequelize.QueryTypes.SELECT,
        transaction,
      },
    );

    if (!constraint) {
      console.log(`Skipping ${from}: no constraint with that name`);
      continue;
    }

    await queryInterface.sequelize.query(
      `ALTER TABLE "${table}" RENAME CONSTRAINT "${from}" TO "${to}"`,
      { transaction },
    );
  }
}

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await renameConstraints(queryInterface, transaction, CONSTRAINT_RENAMES);

      // ParkAreas.id's default refers to the sequence by OID, so it still
      // works after the rename
      await queryInterface.sequelize.query(
        'ALTER SEQUENCE IF EXISTS "Campgrounds_id_seq" RENAME TO "ParkAreas_id_seq"',
        { transaction },
      );

      // Sample table from the original database scaffold, never used by the app
      await queryInterface.sequelize.query(
        "DROP TABLE IF EXISTS example_table",
        { transaction },
      );
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      // Recreated empty, without the sample rows
      await queryInterface.sequelize.query(
        `CREATE TABLE IF NOT EXISTS example_table (
          id SERIAL PRIMARY KEY,
          name VARCHAR(100) NOT NULL
        )`,
        { transaction },
      );

      await queryInterface.sequelize.query(
        'ALTER SEQUENCE IF EXISTS "ParkAreas_id_seq" RENAME TO "Campgrounds_id_seq"',
        { transaction },
      );

      await renameConstraints(
        queryInterface,
        transaction,
        CONSTRAINT_RENAMES.map(({ table, from, to }) => ({
          table,
          from: to,
          to: from,
        })),
      );
    });
  },
};
