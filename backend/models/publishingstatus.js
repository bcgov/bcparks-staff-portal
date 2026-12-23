import { Model, DataTypes } from "sequelize";

// Publish state per Season + Dateable + DateType, or per regular season's gate
// hours (isGateDetail). Each change adds a revision; the current one has
// isLatestRevision = true.
export default (sequelize) => {
  class PublishingStatus extends Model {
    // Helper method for defining associations.
    // This method is not a part of Sequelize lifecycle.
    // The `models/index` file will call this method automatically.
    // @param models
    static associate(models) {
      PublishingStatus.belongsTo(models.Season, {
        foreignKey: "seasonId",
        as: "season",
      });
      PublishingStatus.belongsTo(models.Dateable, {
        foreignKey: "dateableId",
        as: "dateable",
      });
      PublishingStatus.belongsTo(models.DateType, {
        foreignKey: "dateTypeId",
        as: "dateType",
      });
      // The user who made this revision (the publisher, when isPublished).
      // userId 0 is the System user; it's falsy, so don't check it with ||.
      PublishingStatus.belongsTo(models.User, {
        foreignKey: "userId",
        as: "user",
      });
      // The SeasonChangeLog that holds the note for this change, if any
      PublishingStatus.belongsTo(models.SeasonChangeLog, {
        foreignKey: "seasonChangeLogId",
        as: "seasonChangeLog",
      });
    }
  }

  PublishingStatus.init(
    {
      id: {
        type: DataTypes.INTEGER,
        primaryKey: true,
        autoIncrement: true,
        allowNull: false,
      },
      seasonId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      isGateDetail: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
      },
      dateableId: DataTypes.INTEGER,
      dateTypeId: DataTypes.INTEGER,
      revisionNumber: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      isLatestRevision: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
      },
      // false: edited since it was last published and waiting to be published
      // again. The last published values stay live in Strapi.
      isPublished: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
      },
      // What was sent to the API on a publish revision; null otherwise.
      // Gate rows: formatGateInfo() output. Date-type rows: the key's date
      // ranges in the formatDateRanges format. Seeded rows are [] or {}.
      publishedData: DataTypes.JSONB,
      userId: {
        type: DataTypes.INTEGER,
        allowNull: false,
      },
      seasonChangeLogId: DataTypes.INTEGER,
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW,
      },
    },
    {
      sequelize,
      modelName: "PublishingStatus",
      tableName: "PublishingStatuses",
      timestamps: false,
    },
  );

  return PublishingStatus;
};
