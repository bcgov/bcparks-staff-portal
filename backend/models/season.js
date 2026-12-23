import { Model, DataTypes } from "sequelize";

export default (sequelize) => {
  class Season extends Model {
    // Helper method for defining associations.
    // This method is not a part of Sequelize lifecycle.
    // The `models/index` file will call this method automatically.
    // @param models
    static associate(models) {
      // define association here
      Season.belongsTo(models.Park, {
        foreignKey: "publishableId",
        targetKey: "publishableId",
        as: "park",
      });

      Season.belongsTo(models.ParkArea, {
        foreignKey: "publishableId",
        targetKey: "publishableId",
        as: "parkArea",
      });

      Season.belongsTo(models.Feature, {
        foreignKey: "publishableId",
        targetKey: "publishableId",
        as: "feature",
      });

      Season.belongsTo(models.Publishable, {
        foreignKey: "publishableId",
        as: "publishable",
      });

      Season.hasOne(models.GateDetail, {
        foreignKey: "publishableId",
        sourceKey: "publishableId",
        as: "gateDetail",
      });

      Season.hasMany(models.SeasonChangeLog, {
        foreignKey: "seasonId",
        as: "changeLogs",
        onDelete: "CASCADE",
      });

      Season.hasMany(models.DateRange, {
        foreignKey: "seasonId",
        as: "dateRanges",
        onDelete: "CASCADE",
      });

      Season.hasMany(models.PublishingStatus, {
        foreignKey: "seasonId",
        as: "publishingStatuses",
      });

      Season.hasMany(models.DoNotPublishFlag, {
        foreignKey: "seasonId",
        as: "doNotPublishFlags",
      });
    }
  }

  Season.init(
    {
      operatingYear: {
        type: DataTypes.INTEGER,
        allowNull: false,
        unique: "Seasons_publishableId_operatingYear_seasonType_unique",
      },
      publishableId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        unique: "Seasons_publishableId_operatingYear_seasonType_unique",
      },
      status: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      savedWithErrors: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      informationSvcApproved: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      reservationSvcApproved: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false,
      },
      readyToPublish: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      editable: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true,
      },
      seasonType: {
        type: DataTypes.ENUM("winter", "regular"),
        allowNull: false,
        defaultValue: "regular",
        unique: "Seasons_publishableId_operatingYear_seasonType_unique",
      },
      // NOT NULL in the DB, but allowNull is left unset here.
      // The beforeCreate hook below sets createdAt, but Sequelize runs
      // validation before beforeCreate, so a required createdAt would fail.
      createdAt: DataTypes.DATE,
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: true,
      },
    },
    {
      sequelize,
      modelName: "Season",
      timestamps: false,
      hooks: {
        beforeCreate(season) {
          season.updatedAt = null;
          season.createdAt = new Date();
        },
        beforeBulkUpdate(seasons) {
          // set updatedAt to current date
          // updatedAt timeStamp will only be updated with bulkUpdate
          // we need to use individual save() for when we want to set it to null
          seasons.fields.push("updatedAt");
          seasons.attributes.updatedAt = new Date();
        },
      },
    },
  );
  return Season;
};
