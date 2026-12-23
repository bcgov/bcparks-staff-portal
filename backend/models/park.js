import { Model, DataTypes } from "sequelize";

export default (sequelize) => {
  class Park extends Model {
    // Helper method for defining associations.
    // This method is not a part of Sequelize lifecycle.
    // The `models/index` file will call this method automatically.
    // @param models
    static associate(models) {
      // define association here
      Park.belongsTo(models.Dateable, {
        foreignKey: "dateableId",
        as: "dateable",
      });

      Park.belongsTo(models.Publishable, {
        foreignKey: "publishableId",
        as: "publishable",
      });

      Park.hasMany(models.Feature, {
        foreignKey: "parkId",
        as: "features",
      });

      Park.hasMany(models.ParkArea, {
        foreignKey: "parkId",
        as: "parkAreas",
      });

      Park.hasMany(models.Season, {
        foreignKey: "publishableId",
        sourceKey: "publishableId",
        as: "seasons",
      });

      // Each Park can have many AccessGroupParks associations to associate with many AccessGroups
      Park.hasMany(models.AccessGroupPark, {
        foreignKey: "parkId",
        sourceKey: "id",
        as: "accessGroupParks",
      });

      // Each Park can associate with many AccessGroups through AccessGroupParks
      Park.belongsToMany(models.AccessGroup, {
        through: models.AccessGroupPark,
        foreignKey: "parkId",
        otherKey: "accessGroupId",
        sourceKey: "id",
        as: "accessGroups",
      });

      // A park has an associated GateDetail record
      Park.hasOne(models.GateDetail, {
        foreignKey: "publishableId",
        sourceKey: "publishableId",
        as: "gateDetails",
      });
    }
  }
  Park.init(
    {
      name: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      orcs: {
        type: DataTypes.STRING,
        allowNull: false,
        unique: true,
      },
      publishableId: {
        type: DataTypes.INTEGER,
        unique: true,
      },
      dateableId: {
        type: DataTypes.INTEGER,
        unique: true,
      },
      // store raw json for Management Area and Section names,
      // since they're only needed for display in the CSV export
      managementAreas: DataTypes.JSONB,

      inReservationSystem: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },

      hasTier1Dates: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },

      hasTier2Dates: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },

      hasWinterFeeDates: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },

      hasDates: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
    },
    {
      sequelize,
      modelName: "Park",
    },
  );
  return Park;
};
