import { Model, DataTypes } from "sequelize";

export default (sequelize) => {
  class Feature extends Model {
    // Helper method for defining associations.
    // This method is not a part of Sequelize lifecycle.
    // The `models/index` file will call this method automatically.
    // @param models
    static associate(models) {
      // define association here
      Feature.belongsTo(models.Park, {
        foreignKey: "parkId",
        as: "park",
      });

      Feature.belongsTo(models.FeatureType, {
        foreignKey: "featureTypeId",
        as: "featureType",
      });

      Feature.belongsTo(models.ParkArea, {
        foreignKey: "parkAreaId",
        as: "parkArea",
      });

      Feature.belongsTo(models.Dateable, {
        foreignKey: "dateableId",
        as: "dateable",
      });

      Feature.belongsTo(models.Publishable, {
        foreignKey: "publishableId",
        as: "publishable",
      });

      Feature.hasMany(models.Season, {
        foreignKey: "publishableId",
        sourceKey: "publishableId",
        as: "seasons",
      });

      // A feature has an associated GateDetail record
      Feature.hasOne(models.GateDetail, {
        foreignKey: "publishableId",
        sourceKey: "publishableId",
        as: "gateDetails",
      });
    }
  }
  Feature.init(
    {
      name: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      parkId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      featureTypeId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        validate: {
          notNull: {
            msg: "Please select a feature type.",
          },
        },
      },
      publishableId: {
        type: DataTypes.INTEGER,
        unique: true,
      },
      dateableId: {
        type: DataTypes.INTEGER,
        unique: true,
      },
      hasReservations: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      parkAreaId: DataTypes.INTEGER,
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

      hasBackcountryPermits: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },

      hasDates: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },

      hasWinterFeeDates: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },

      datesCanSpan2Years: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },

      orcsFeatureNumber: {
        type: DataTypes.STRING,
        allowNull: true,
        defaultValue: null,
        unique: true,
      },
    },
    {
      sequelize,
      modelName: "Feature",
    },
  );
  return Feature;
};
