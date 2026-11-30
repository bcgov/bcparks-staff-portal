/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    // ParkAreas.hasWinterFeeDates was imported from Strapi parkArea.hasWinterFee,
    // which now means something different. Winter fee dates are driven by
    // Parks.hasWinterFeeDates and Features.hasWinterFeeDates only.
    await queryInterface.removeColumn("ParkAreas", "hasWinterFeeDates");
  },

  async down(queryInterface, Sequelize) {
    // Restores the column only; the dropped values are not recovered.
    await queryInterface.addColumn("ParkAreas", "hasWinterFeeDates", {
      type: Sequelize.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    });
  },
};
