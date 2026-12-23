import { Model, DataTypes } from "sequelize";

export default (sequelize) => {
  class ParkArea extends Model {
    // Helper method for defining associations.
    // This method is not a part of Sequelize lifecycle.
    // The `models/index` file will call this method automatically.
    // @param models
    static associate(models) {
      // define association here
      ParkArea.belongsTo(models.Park, {
        foreignKey: "parkId",
        as: "park",
      });

      ParkArea.belongsTo(models.Dateable, {
        foreignKey: "dateableId",
        as: "dateable",
      });

      ParkArea.belongsTo(models.Publishable, {
        foreignKey: "publishableId",
        as: "publishable",
      });

      ParkArea.hasMany(models.Feature, {
        foreignKey: "parkAreaId",
        as: "features",
      });

      ParkArea.hasMany(models.Season, {
        foreignKey: "publishableId",
        sourceKey: "publishableId",
        as: "seasons",
      });

      // A park area has an associated GateDetail record
      ParkArea.hasOne(models.GateDetail, {
        foreignKey: "publishableId",
        sourceKey: "publishableId",
        as: "gateDetails",
      });

      ParkArea.belongsTo(models.ParkAreaType, {
        foreignKey: "parkAreaTypeId",
        as: "parkAreaType",
      });
    }
  }
  ParkArea.init(
    {
      name: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      parkId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      publishableId: {
        type: DataTypes.INTEGER,
        unique: true,
      },
      dateableId: {
        type: DataTypes.INTEGER,
        unique: true,
      },
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },

      inReservationSystem: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },

      orcsAreaNumber: {
        type: DataTypes.STRING,
        allowNull: true,
        defaultValue: null,
        unique: true,
      },

      parkAreaTypeId: {
        type: DataTypes.INTEGER,
        allowNull: true,
      },
    },
    {
      sequelize,
      modelName: "ParkArea",
    },
  );
  return ParkArea;
};
