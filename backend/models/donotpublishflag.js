import { Model, DataTypes } from "sequelize";

// "Do not publish" flag for a Season + Dateable + DateType, or for a regular
// season's gate hours. A gate row is still keyed by seasonId (which gives the
// park and year), with isGateDetail = true and null dateableId and dateTypeId.
// Each change adds a revision, and the current state is the row with
// isLatestRevision = true; after insert, only isLatestRevision changes, when a
// newer revision is added. A key with no row is allowed to publish.
export default (sequelize) => {
  class DoNotPublishFlag extends Model {
    // Helper method for defining associations.
    // This method is not a part of Sequelize lifecycle.
    // The `models/index` file will call this method automatically.
    // @param models
    static associate(models) {
      DoNotPublishFlag.belongsTo(models.Season, {
        foreignKey: "seasonId",
        as: "season",
      });
      DoNotPublishFlag.belongsTo(models.Dateable, {
        foreignKey: "dateableId",
        as: "dateable",
      });
      DoNotPublishFlag.belongsTo(models.DateType, {
        foreignKey: "dateTypeId",
        as: "dateType",
      });
      // The user who made this revision.
      // userId 0 is the System user; it's falsy, so don't check it with ||.
      DoNotPublishFlag.belongsTo(models.User, {
        foreignKey: "userId",
        as: "user",
      });
      // The SeasonChangeLog that holds the note for this change, if any
      DoNotPublishFlag.belongsTo(models.SeasonChangeLog, {
        foreignKey: "seasonChangeLogId",
        as: "seasonChangeLog",
      });
    }
  }

  DoNotPublishFlag.init(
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
      doNotPublish: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
      },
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
      modelName: "DoNotPublishFlag",
      tableName: "DoNotPublishFlags",
      // Only isLatestRevision changes after insert, so there's no updatedAt
      timestamps: false,
    },
  );

  return DoNotPublishFlag;
};
