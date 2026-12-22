import { Model, DataTypes } from "sequelize";

export default (sequelize) => {
  class SeasonChangeLog extends Model {
    // Helper method for defining associations.
    // This method is not a part of Sequelize lifecycle.
    // The `models/index` file will call this method automatically.
    // @param models
    static associate(models) {
      // define association here
      SeasonChangeLog.belongsTo(models.Season, {
        foreignKey: "seasonId",
        as: "season",
      });
      SeasonChangeLog.belongsTo(models.User, {
        foreignKey: "userId",
        as: "user",
      });
      SeasonChangeLog.hasMany(models.DateChangeLog, {
        foreignKey: "seasonChangeLogId",
        as: "seasonChangeLogs",
        onDelete: "CASCADE",
      });
      SeasonChangeLog.hasMany(models.PublishingStatus, {
        foreignKey: "seasonChangeLogId",
        as: "publishingStatuses",
      });
      SeasonChangeLog.hasMany(models.DoNotPublishFlag, {
        foreignKey: "seasonChangeLogId",
        as: "doNotPublishFlags",
      });
    }
  }
  SeasonChangeLog.init(
    {
      seasonId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      userId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      notes: {
        type: DataTypes.STRING(2000),
        validate: {
          len: [0, 2000],
        },
      },
      statusOldValue: DataTypes.STRING,
      statusNewValue: DataTypes.STRING,
      readyToPublishOldValue: DataTypes.BOOLEAN,
      readyToPublishNewValue: DataTypes.BOOLEAN,
      gateDetailOldValue: DataTypes.JSONB,
      gateDetailNewValue: DataTypes.JSONB,
    },
    {
      sequelize,
      modelName: "SeasonChangeLog",
    },
  );
  return SeasonChangeLog;
};
