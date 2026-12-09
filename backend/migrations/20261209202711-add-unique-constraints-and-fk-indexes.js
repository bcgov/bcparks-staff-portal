// Unique constraints, each with the columns that must be unique together
const UNIQUE_CONSTRAINTS = [
  // One regular and one winter Season per Publishable per year
  {
    table: "Seasons",
    fields: ["publishableId", "operatingYear", "seasonType"],
    name: "Seasons_publishableId_operatingYear_seasonType_unique",
  },
  // One annual setting per Publishable, Dateable and date type
  {
    table: "DateRangeAnnuals",
    fields: ["publishableId", "dateableId", "dateTypeId"],
    name: "DateRangeAnnuals_publishableId_dateableId_dateTypeId_unique",
  },
  // Each Publishable and Dateable belongs to one record
  {
    table: "Parks",
    fields: ["publishableId"],
    name: "Parks_publishableId_unique",
  },
  {
    table: "Parks",
    fields: ["dateableId"],
    name: "Parks_dateableId_unique",
  },
  {
    table: "ParkAreas",
    fields: ["publishableId"],
    name: "ParkAreas_publishableId_unique",
  },
  {
    table: "ParkAreas",
    fields: ["dateableId"],
    name: "ParkAreas_dateableId_unique",
  },
  {
    table: "Features",
    fields: ["publishableId"],
    name: "Features_publishableId_unique",
  },
  // A Park or User is added to an access group only once
  {
    table: "AccessGroupParks",
    fields: ["accessGroupId", "parkId"],
    name: "AccessGroupParks_accessGroupId_parkId_unique",
  },
  {
    table: "UserAccessGroups",
    fields: ["accessGroupId", "userId"],
    name: "UserAccessGroups_accessGroupId_userId_unique",
  },
];

// Indexes for foreign key columns that are joined or filtered on,
// and checked when the referenced row is deleted
const INDEXES = [
  // DateRange lookups for a set of Seasons
  {
    table: "DateRanges",
    fields: ["seasonId"],
    name: "idx_DateRanges_seasonId",
  },
  // Covers dateableId on its own, and lookups across Seasons by Dateable
  // and date type, such as in winter fee propagation
  {
    table: "DateRanges",
    fields: ["dateableId", "dateTypeId"],
    name: "idx_DateRanges_dateableId_dateTypeId",
  },
  {
    table: "DateChangeLogs",
    fields: ["dateRangeId"],
    name: "idx_DateChangeLogs_dateRangeId",
  },
  {
    table: "DateChangeLogs",
    fields: ["seasonChangeLogId"],
    name: "idx_DateChangeLogs_seasonChangeLogId",
  },
  {
    table: "Features",
    fields: ["parkAreaId"],
    name: "idx_Features_parkAreaId",
  },
  {
    table: "ParkAreas",
    fields: ["parkId"],
    name: "idx_ParkAreas_parkId",
  },
  {
    table: "AccessGroupParks",
    fields: ["parkId"],
    name: "idx_AccessGroupParks_parkId",
  },
  {
    table: "UserAccessGroups",
    fields: ["userId"],
    name: "idx_UserAccessGroups_userId",
  },
];

// Indexes that are a prefix of one of the new unique constraints,
// so the constraint's own index replaces them
const REPLACED_INDEXES = [
  {
    table: "Seasons",
    fields: ["publishableId", "operatingYear"],
    name: "idx_Seasons_publishableId_operatingYear",
  },
  {
    table: "AccessGroupParks",
    fields: ["accessGroupId"],
    name: "access_group_parks_access_group_id",
  },
  {
    table: "UserAccessGroups",
    fields: ["accessGroupId"],
    name: "user_access_groups_access_group_id",
  },
];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      // Check every constraint first so the error lists all duplicates.
      // Nulls are skipped because Postgres allows repeated nulls in a
      // unique constraint.
      const duplicates = [];

      for (const { table, fields, name } of UNIQUE_CONSTRAINTS) {
        const columns = fields.map((field) => `"${field}"`).join(", ");
        const notNull = fields
          .map((field) => `"${field}" IS NOT NULL`)
          .join(" AND ");

        const [result] = await queryInterface.sequelize.query(
          `SELECT COUNT(*) AS count FROM (
            SELECT 1 FROM "${table}"
            WHERE ${notNull}
            GROUP BY ${columns}
            HAVING COUNT(*) > 1
          ) AS duplicates`,
          { type: Sequelize.QueryTypes.SELECT, transaction },
        );

        if (Number(result.count) > 0) {
          duplicates.push(`${name} (${result.count})`);
        }
      }

      if (duplicates.length > 0) {
        throw new Error(
          `Cannot add unique constraints. These have duplicate values: ${duplicates.join(", ")}. ` +
            "Merge or remove the duplicate rows before running this migration.",
        );
      }

      for (const { table, fields, name } of UNIQUE_CONSTRAINTS) {
        await queryInterface.addConstraint(table, {
          fields,
          type: "unique",
          name,
          transaction,
        });
      }

      for (const { table, fields, name } of INDEXES) {
        await queryInterface.addIndex(table, fields, { name, transaction });
      }

      for (const { table, name } of REPLACED_INDEXES) {
        await queryInterface.removeIndex(table, name, { transaction });
      }
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      for (const { table, fields, name } of REPLACED_INDEXES) {
        await queryInterface.addIndex(table, fields, { name, transaction });
      }

      for (const { table, name } of INDEXES) {
        await queryInterface.removeIndex(table, name, { transaction });
      }

      for (const { table, name } of UNIQUE_CONSTRAINTS) {
        await queryInterface.removeConstraint(table, name, { transaction });
      }
    });
  },
};
