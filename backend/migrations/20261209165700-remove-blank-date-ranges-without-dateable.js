/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    // Delete blank DateRanges that have no Dateable. They hold no dates and
    // don't belong to a Park or Feature, and add-not-null-constraints fails if
    // any DateRange has a null dateableId.
    // Rows with a date or a change log are kept, so that migration still fails
    // on them and they can be reviewed manually.
    // QueryTypes.SELECT returns the RETURNING rows as a plain array.
    const deletedDateRanges = await queryInterface.sequelize.query(
      `DELETE FROM "DateRanges"
      WHERE "dateableId" IS NULL
        AND "startDate" IS NULL
        AND "endDate" IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM "DateChangeLogs"
          WHERE "DateChangeLogs"."dateRangeId" = "DateRanges"."id"
        )
      RETURNING "id", "seasonId", "dateTypeId", "createdAt"`,
      { type: Sequelize.QueryTypes.SELECT },
    );

    // Log the count, even when there is nothing to delete
    console.log(
      `Deleted ${deletedDateRanges.length} blank DateRanges with no dateableId`,
    );

    // Log the rows, because the down migration can't restore them
    if (deletedDateRanges.length > 0) {
      console.log(JSON.stringify(deletedDateRanges));
    }
  },

  async down() {
    // The deleted rows held no dates, so there is nothing to restore
    console.log("Can't restore the deleted blank DateRanges: nothing to undo");
  },
};
