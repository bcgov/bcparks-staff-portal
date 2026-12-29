import { Router } from "express";
import { Sequelize } from "sequelize";
import asyncHandler from "express-async-handler";
import { writeToString } from "@fast-csv/format";
import writeExcelFile, { getSheetData } from "write-excel-file/node";
import _ from "lodash";
import { format, parse as parseDate } from "date-fns";
import { TZDate } from "@date-fns/tz";

import {
  Park,
  Season,
  FeatureType,
  Feature,
  ParkArea,
  DateType,
  DateRange,
  SeasonChangeLog,
  User,
  DateRangeAnnual,
  GateDetail,
} from "../../models/index.js";
import * as DATE_TYPE from "../../constants/dateType.js";
import * as STATUS from "../../constants/seasonStatus.js";
import { getPublishedSeasonIds } from "../../utils/publishingStatus.js";
import getExportDateTypeName from "../../utils/getExportDateTypeName.js";
import getFrontendStatusLabel from "../../utils/getFrontendStatusLabel.js";
import {
  getSeasonApprovalRequirements,
  getSeasonReservationCoverage,
  hasGateHistory,
  isFeatureWinterSeason,
  isWinterSeason,
} from "../../utils/seasonApprovalHelpers.js";

const router = Router();

// Define the column names as constants.
// Use this to match values to columns and print the column header row.
const colNames = {
  SECTION: "Section",
  MGMT_AREA: "Management area",
  ORCS: "ORCS",
  PARK_NAME: "Park name",
  AREA: "Area",
  FEATURE: "Feature",
  ORCS_FEATURE_NUMBER: "ORCS feature number",
  FEATURE_TYPE: "Feature type",
  OPERATING_YEAR: "Operating year",
  DATE_TYPE: "Date type",
  START_DATE: "Start date",
  END_DATE: "End date",
  SAME_EVERY_YEAR: "Same every year",
  HAS_GATE: "Has Gate",
  GATE_START_TIME: "Gate start time",
  GATE_END_TIME: "Gate end time",
  IN_BCP_RESERVATION_SYSTEM: "In BC Parks Reservation system",
  IS_TEAM_APPROVED: "Information Services team approved",
  RS_TEAM_APPROVED: "Reservation Services team approved",
  STATUS: "Status",
  READY_TO_PUBLISH: "Ready to publish",
  UPDATE_TIME: "Last updated",
  UPDATE_USER: "Last updated by",
  INTERNAL_NOTES: "Internal notes",
};

// Get options for the export form
router.get(
  "/options",
  asyncHandler(async (req, res) => {
    const years = (
      await Season.findAll({
        attributes: [
          [
            Sequelize.fn("DISTINCT", Sequelize.col("operatingYear")),
            "operatingYear",
          ],
        ],

        order: [[Sequelize.col("operatingYear"), "ASC"]],
        raw: true,
      })
    ).map((year) => ({
      label: year.operatingYear.toString(),
      value: year.operatingYear,
    }));

    res.json({
      years,
      featureTypes: [],
      dateTypes: [],
    });
  }),
);

/**
 * Returns a string with the note, author and email address
 * @param {Object} changeLog A change log object
 * @param {Object} changeLog.user The user who made the change with name string
 * @param {string} changeLog.notes The notes associated with the change
 * @returns {string} Formatted change log string
 */
function formatChangeLog(changeLog) {
  const user = changeLog.user;
  const notes = changeLog.notes;
  const formatted = `${user.name}: ${notes}`;

  return formatted;
}

/**
 * Formats a date string as "Mon Day, Year" (e.g., "Jan 1, 2026")
 * @param {string} date parseable date string (e.g., "2023-07-15")
 * @returns {string} Formatted date string, or empty string if date is falsy
 */
function formatDate(date) {
  if (!date) return "";
  return format(date, "MMM d, yyyy");
}

/**
 * Formats a changelog date in BC timezone with a date format suitable for Excel (yyyy-MM-dd HH:mm:ss)
 * @param {string|Date} date parseable date string (ISO 8601)
 * @returns {string} Formatted date string, or empty string if date is falsy
 */
function formatChangeLogDate(date) {
  if (!date) return "";

  // Convert to BC time zone
  const bcDate = new TZDate(date, "America/Vancouver");

  return format(bcDate, "yyyy-MM-dd HH:mm:ss");
}

/**
 * Converts a "yyyy-MM-dd" or "yyyy-MM-dd HH:mm:ss" string to a Date at that wall-clock time in UTC.
 * write-excel-file writes Dates as UTC serials, so the cell shows exactly this date/time with no timezone shift.
 * @param {string|null} value Date-only (DATEONLY) or BC-local datetime string
 * @returns {Date|null} Date for an xlsx cell, or null if value is empty
 */
function toExcelDate(value) {
  if (!value) return null;
  const [date, time = "00:00:00"] = value.split(" ");

  return new Date(`${date}T${time}Z`);
}

/**
 * Converts a 24-hour time string to 12-hour format with AM/PM.
 * @param {string|undefined} time24Hour A time string in "HH:mm:ss" format (e.g., "22:00:00")
 * @returns {string} Formatted time string in 12-hour format (e.g., "10:00 PM") or empty string if undefined
 */
function formatTime(time24Hour) {
  if (!time24Hour) return "";

  const parsedTime = parseDate(time24Hour, "HH:mm:ss", new Date());

  return format(parsedTime, "h:mm a");
}

/**
 * Formats a boolean value for display as "Yes" or "No".
 * Return an empty string for non-boolean inputs.
 * @param {boolean|undefined} value The value to format
 * @returns {string} The formatted boolean string
 */
function formatBoolean(value) {
  // Return an empty string if the value is undefined or other non-boolean
  if (typeof value !== "boolean") return "";

  return value ? "Yes" : "No";
}

/**
 * Returns the park associated with a date range from
 * its Feature, ParkArea, or direct Park association.
 * @param {Season} season The season to get the park for
 * @returns {Park|null} the park associated with the date range, or null if not found
 */
function getPark(season) {
  // ParkArea seasons: return the ParkArea's Park details
  if (season.parkArea) return season.parkArea.park;

  // Feature seasons: return the Feature's Park details
  if (season.feature) return season.feature.park;

  // Park seasons: return the Park details directly
  return season.park;
}

/**
 * Returns whether a season is in the reservation system.
 * @param {Season} season The season to check,
 * with its associated publishable Park, ParkArea, or Feature details
 * @returns {boolean} true if the season is in the reservation system, false otherwise
 */
function getInReservationSystem(season) {
  // ParkArea seasons: check area and all its features, consistent with "RS approval required" logic
  if (season.parkArea)
    return getSeasonReservationCoverage(season).anyInReservationSystem;

  // Feature seasons: return the Feature's inReservationSystem value
  if (season.feature) return season.feature.inReservationSystem;

  // Park seasons: use special logic to determine the value
  // If inReservationSystem is false in the database,
  // fall back to checking for Winter/T1/T2 dates as a workaround for incomplete data.
  // (Same logic as the "BC Parks Reservations" box on the frontend Park season form)
  const {
    inReservationSystem,
    hasTier1Dates,
    hasTier2Dates,
    hasWinterFeeDates,
  } = season.park;

  return (
    inReservationSystem || hasTier1Dates || hasTier2Dates || hasWinterFeeDates
  );
}

/**
 * Returns a Map of all DateRangeAnnual records from the DB,
 * keyed by dateableId and dateTypeId for lookups in a DateRange loop.
 * @returns {Promise<Map<string, DateRangeAnnual>>} - Promise resolving to a Map of DateRangeAnnual records
 */
async function getDateRangeAnnualsMap() {
  const dateRangeAnnuals = await DateRangeAnnual.findAll({ raw: true });

  return new Map(
    dateRangeAnnuals.map((dateRangeAnnual) => [
      `${dateRangeAnnual.dateableId}-${dateRangeAnnual.dateTypeId}`,
      dateRangeAnnual,
    ]),
  );
}

/**
 * Gets the feature type for a given season.
 * @param {Season} season The season to get the feature type for,
 * with its associated Feature or ParkArea details
 * @returns {string} The name of the feature type or an empty string
 */
function getFeatureTypeForSeason(season) {
  // For Feature Seasons, return the Feature's type
  if (season.feature) {
    return season.feature.featureType.name;
  }

  // For ParkArea Seasons, return the type of the first Feature in the ParkArea
  if (season.parkArea?.features?.length) {
    return season.parkArea.features[0].featureType.name;
  }

  // Return an empty string if not applicable (e.g., Park seasons)
  return "";
}

/**
 * Returns the Feature associated with a DateRange, or null if not applicable.
 * @param {DateRange} dateRange The DateRange with its season details
 * @returns {Feature|null} The Feature or null if not applicable
 */
function getFeatureForDateRange(dateRange) {
  // For Feature Seasons, return the Feature
  if (dateRange.season.feature) {
    return dateRange.season.feature;
  }

  // For ParkArea Seasons, find the Feature that this DateRange applies to
  if (dateRange.season.parkArea?.features?.length) {
    // Return Feature in the ParkArea with the matching Dateable ID for this DateRange
    const dateRangeFeature = dateRange.season.parkArea.features.find(
      (feature) => feature.dateableId === dateRange.dateableId,
    );

    if (dateRangeFeature) {
      return dateRangeFeature;
    }
  }

  // Return null if not applicable (e.g., Park seasons)
  return null;
}

/**
 * Returns true if a ParkArea Season's DateRange belongs to a Feature that isn't
 * active (or has no dates), so it isn't in the ParkArea's included Features.
 * DateRanges on the ParkArea's own Dateable are not Feature dates.
 * @param {DateRange} dateRange The DateRange with its season details
 * @returns {boolean} True if the DateRange belongs to an excluded Feature
 */
function isExcludedFeatureDateRange(dateRange) {
  const { parkArea } = dateRange.season;

  if (!parkArea) return false;
  if (dateRange.dateableId === parkArea.dateableId) return false;

  return !getFeatureForDateRange(dateRange);
}

/**
 * Calculates the GateDetail display values for a DateRange.
 * @param {DateRange} dateRange The DateRange object
 * @param {Object} gateDetail The GateDetail object from the season
 * @param {DateRangeAnnual|undefined} annualData The DateRangeAnnual for this DateRange
 * @returns {Object} Object containing gate start time, end time, and same every year values
 */
function getGateDisplayValues(dateRange, gateDetail, annualData) {
  const isGateType =
    dateRange.dateType.dateTypeNumber === DATE_TYPE.PARK_GATE_OPEN;
  const hasGate = gateDetail?.hasGate === true;

  let gateStartTime = "";
  let gateEndTime = "";
  let sameEveryYear = "";

  if (hasGate) {
    gateStartTime = gateDetail?.gateOpensAtDawn
      ? "Opens at dawn"
      : formatTime(gateDetail?.gateOpenTime);

    gateEndTime = gateDetail?.gateClosesAtDusk
      ? "Closes at dusk"
      : formatTime(gateDetail?.gateCloseTime);

    // Only show isDateRangeAnnual if hasGate is true AND it's a gate type
    if (isGateType) {
      sameEveryYear = formatBoolean(annualData?.isDateRangeAnnual);
    }
  }

  return {
    isGateType,
    hasGate,
    gateStartTime,
    gateEndTime,
    sameEveryYear,
  };
}

/**
 * Formats the Information Services team approval status for CSV display.
 * Returns "Yes" if approved, "N/A" if not required, or empty string if pending.
 * @param {Season} season Season with informationSvcApproved loaded
 * @param {boolean} requiresApproval Whether IS team approval is required
 * @returns {string} Display value for the IS team approved column
 */
function formatInformationSvcApprovalStatus(season, requiresApproval) {
  // The season is approved by the Info Services team: return "Yes"
  if (season.informationSvcApproved) return formatBoolean(true);

  // If the season is not approved by the IS team, check if it requires IS team approval
  if (requiresApproval) {
    // Requires IS approval, but not approved yet: return an empty string
    return "";
  }

  // No IS approval required: return "N/A"
  return "N/A";
}

/**
 * Formats the Reservation Services team approval status for CSV display.
 * Returns "Yes" if approved, "N/A" if not required, or empty string if pending.
 * @param {Season} season Season with reservationSvcApproved loaded
 * @param {boolean} requiresApproval Whether RS team approval is required
 * @returns {string} Display value for the RS team approved column
 */
function formatReservationSvcApprovalStatus(season, requiresApproval) {
  // The season is approved by the Reservation Services team: return "Yes"
  if (season.reservationSvcApproved) return formatBoolean(true);

  // If the season is not approved by the RS team, check if it requires RS team approval
  if (requiresApproval) {
    // Requires RS approval, but not approved yet: return an empty string
    return "";
  }

  // No RS approval required: return "N/A"
  return "N/A";
}

// Export all dates for a given operatingYear to CSV
router.get(
  "/csv",
  asyncHandler(async (req, res) => {
    // Cast query param values as numbers
    const operatingYear = Number(req.query.year);
    const exportFormat = req.query.format === "xlsx" ? "xlsx" : "csv";

    if (isNaN(operatingYear)) {
      const error = new Error("Invalid operating year");

      error.status = 400;
      throw error;
    }

    const PARK_ATTRIBUTES = [
      "id",
      "name",
      "orcs",
      "managementAreas",
      "inReservationSystem",
      "hasTier1Dates",
      "hasTier2Dates",
      "hasWinterFeeDates",
    ];

    // Query for all DateRanges for the given operating year
    const dateRangesPromise = DateRange.findAll({
      attributes: ["id", "startDate", "endDate", "dateableId", "dateTypeId"],

      include: [
        // Only include dates in a season for the given year
        {
          model: Season,
          as: "season",
          attributes: [
            "id",
            "operatingYear",
            "status",
            "readyToPublish",
            "seasonType",
            "informationSvcApproved",
            "reservationSvcApproved",
          ],

          where: { operatingYear },
          required: true,

          include: [
            // Direct park association
            {
              model: Park,
              as: "park",
              attributes: PARK_ATTRIBUTES,
              required: false,
            },

            // ParkArea with its park and features
            {
              model: ParkArea,
              as: "parkArea",
              attributes: ["id", "name", "dateableId", "inReservationSystem"],
              required: false,
              where: {
                active: true,
              },

              include: [
                {
                  model: Park,
                  as: "park",
                  attributes: PARK_ATTRIBUTES,
                  required: true,
                },

                // Include the feature types to display as the "parkArea type"
                {
                  model: Feature,
                  as: "features",
                  attributes: [
                    "id",
                    "name",
                    "dateableId",
                    "orcsFeatureNumber",
                    "hasReservations",
                    "inReservationSystem",
                  ],
                  required: false,
                  where: { active: true, hasDates: true },

                  include: [
                    {
                      model: FeatureType,
                      as: "featureType",
                      attributes: ["id", "name"],
                      required: true,
                    },
                  ],
                },
              ],
            },

            // Feature with its park
            {
              model: Feature,
              as: "feature",
              attributes: [
                "id",
                "name",
                "orcsFeatureNumber",
                "hasReservations",
                "inReservationSystem",
              ],
              required: false,

              where: {
                active: true,
                hasDates: true,
                parkAreaId: null, // Only get Features not in a Park Area
              },

              include: [
                {
                  model: Park,
                  as: "park",
                  attributes: PARK_ATTRIBUTES,
                  required: true,
                },

                {
                  model: FeatureType,
                  as: "featureType",
                  attributes: ["id", "name"],
                  required: true,
                },
              ],
            },

            // Gate details for this Publishable
            {
              model: GateDetail,
              as: "gateDetail",
              attributes: [
                "id",
                "hasGate",
                "gateOpenTime",
                "gateCloseTime",
                "gateOpensAtDawn",
                "gateClosesAtDusk",
              ],
              required: false,
            },

            // All Season changelogs with User details and any "internal notes"
            {
              model: SeasonChangeLog,
              as: "changeLogs",
              attributes: [
                "id",
                "notes",
                "createdAt",
                "gateDetailOldValue",
                "gateDetailNewValue",
              ],

              required: false,

              include: [
                {
                  model: User,
                  as: "user",
                  attributes: ["id", "name", "email"],
                },
              ],
            },
          ],
        },
        // dateType with name
        {
          model: DateType,
          as: "dateType",
          attributes: ["id", "dateTypeNumber", "name"],
          required: true,
        },
      ],

      order: [
        // Sort the included season.changeLogs by createdAt to show newest notes first
        [
          { model: Season, as: "season" },
          { model: SeasonChangeLog, as: "changeLogs" },
          "createdAt",
          "DESC",
        ],
      ],
    });

    // Run queries in parallel to improve performance
    const [dateRanges, dateRangeAnnuals] = await Promise.all([
      dateRangesPromise,
      // Query for all DateRangeAnnual records to get the isDateRangeAnnual value for each DateRange
      getDateRangeAnnualsMap(),
    ]);

    // Published seasons keep the "approved" status, so export them as
    // "published" from their publish state, as the Submit page shows them
    const publishedSeasonIds = await getPublishedSeasonIds(
      _.uniq(dateRanges.map((dateRange) => dateRange.season.id)),
    );

    const rows = dateRanges
      // Format into a flat array for CSV output
      .map((dateRange) => {
        const { season } = dateRange;
        const { gateDetail } = season;

        // Skip area- or feature-level winter fee dates.
        // These are system-derived and not relevant for the export.
        if (isFeatureWinterSeason(season)) {
          return null;
        }

        const park = getPark(season);

        // Skip this row if park is null.
        // This can happen if the Season's Dateable entity is inactive
        if (!park) {
          return null;
        }

        // Skip dates for inactive Features in a ParkArea
        if (isExcludedFeatureDateRange(dateRange)) {
          return null;
        }

        const annualData = dateRangeAnnuals.get(
          `${dateRange.dateableId}-${dateRange.dateTypeId}`,
        );

        // Get the most recent changelog entry for update time
        const latestChangeLog = season.changeLogs.at(0);

        const displayedStatus = publishedSeasonIds.has(season.id)
          ? STATUS.PUBLISHED
          : season.status;

        // Calculate IS/RS team approval requirements from reservation-system coverage,
        // current gate details, and any historical gate information in the change logs.
        const {
          requiresInformationSvcApproval,
          requiresReservationSvcApproval,
        } = getSeasonApprovalRequirements({
          season,
          gateDetail,
          hadGate: hasGateHistory(season.changeLogs),
        });

        // Get the Feature for this DateRange, if there is one
        const feature = getFeatureForDateRange(dateRange);

        // Get the GateDetail display values
        const {
          isGateType,
          hasGate,
          gateStartTime,
          gateEndTime,
          sameEveryYear: gateSameEveryYear,
        } = getGateDisplayValues(dateRange, gateDetail, annualData);

        // Get the final sameEveryYear value
        // For gate (operating) date type, use the value from getGateDisplayValues
        // For other date types, always show the isDateRangeAnnual value
        const sameEveryYear = isGateType
          ? gateSameEveryYear
          : formatBoolean(annualData?.isDateRangeAnnual);

        // Skip this row if this is a gate type and hasGate is false
        if (isGateType && !hasGate) {
          return null;
        }

        // Skip reservation dates if feature has hasReservations=false
        if (
          dateRange.dateType.name === "Reservation" &&
          feature?.hasReservations === false
        ) {
          return null;
        }

        // Skip non-winter fee dates for winter seasons
        if (
          isWinterSeason(season) &&
          dateRange.dateType.dateTypeNumber !== DATE_TYPE.WINTER_FEE
        ) {
          return null;
        }

        return {
          // Get park management area and section names from jsonb field
          [colNames.SECTION]: park.managementAreas
            .map(({ section }) => section.name)
            .join(", "),
          [colNames.MGMT_AREA]: park.managementAreas
            .map(({ mgmtArea }) => mgmtArea.name)
            .join(", "),

          [colNames.ORCS]: park.orcs,
          [colNames.PARK_NAME]: park.name,
          [colNames.AREA]: season.parkArea?.name ?? "",
          [colNames.FEATURE]: feature?.name ?? "",
          [colNames.ORCS_FEATURE_NUMBER]: feature?.orcsFeatureNumber ?? "",
          [colNames.FEATURE_TYPE]: getFeatureTypeForSeason(season),
          [colNames.OPERATING_YEAR]: season.operatingYear,
          [colNames.DATE_TYPE]: getExportDateTypeName(dateRange.dateType),
          [colNames.START_DATE]: formatDate(dateRange.startDate),
          [colNames.END_DATE]: formatDate(dateRange.endDate),
          [colNames.SAME_EVERY_YEAR]: sameEveryYear,
          [colNames.HAS_GATE]: formatBoolean(hasGate),
          [colNames.GATE_START_TIME]: gateStartTime,
          [colNames.GATE_END_TIME]: gateEndTime,
          [colNames.IN_BCP_RESERVATION_SYSTEM]: formatBoolean(
            getInReservationSystem(season),
          ),
          [colNames.IS_TEAM_APPROVED]: formatInformationSvcApprovalStatus(
            season,
            requiresInformationSvcApproval,
          ),
          [colNames.RS_TEAM_APPROVED]: formatReservationSvcApprovalStatus(
            season,
            requiresReservationSvcApproval,
          ),
          // Excel shows the frontend label; CSV keeps the database value
          [colNames.STATUS]:
            exportFormat === "xlsx"
              ? getFrontendStatusLabel(displayedStatus)
              : displayedStatus,
          [colNames.READY_TO_PUBLISH]: formatBoolean(season.readyToPublish),
          [colNames.UPDATE_TIME]: formatChangeLogDate(
            latestChangeLog?.createdAt,
          ),
          [colNames.UPDATE_USER]: latestChangeLog?.user.name ?? "",

          // Show the internal notes from changeLogs, if any
          // Filter out changelogs with no notes and concatenate the rest with line breaks
          [colNames.INTERNAL_NOTES]: season.changeLogs
            .filter((changeLog) => changeLog.notes?.trim())
            .map(formatChangeLog)
            .join("\n"),

          // Raw date values for xlsx date cells (not a CSV column; fast-csv only writes the listed headers)
          xlsxDates: {
            [colNames.START_DATE]: dateRange.startDate,
            [colNames.END_DATE]: dateRange.endDate,
            [colNames.UPDATE_TIME]: formatChangeLogDate(
              latestChangeLog?.createdAt,
            ),
          },
        };
      })
      .filter(Boolean);

    // Sort results
    const sortedRows = _.sortBy(rows, [
      "Park name",
      "Area",
      "Feature",
      "Date type",
      "Start date",
    ]);

    // Optional xlsx output: text cells stay text (e.g. ORCS feature number "41-2"), and dates are real date cells
    if (exportFormat === "xlsx") {
      const dateFormats = {
        [colNames.START_DATE]: "mmm d, yyyy",
        [colNames.END_DATE]: "mmm d, yyyy",
        [colNames.UPDATE_TIME]: "yyyy-mm-dd hh:mm:ss",
      };

      const columns = Object.values(colNames).map((header) => ({
        header,
        // Date columns need a width, or Excel shows "#####"
        width: dateFormats[header] ? 20 : null,
        cell: (row) =>
          header in row.xlsxDates
            ? {
                value: toExcelDate(row.xlsxDates[header]),
                type: Date,
                format: dateFormats[header],
              }
            : { value: row[header] },
      }));

      // getSheetData keeps the header row even when there are no rows
      const xlsx = await writeExcelFile(getSheetData(sortedRows, columns), {
        columns,
      }).toBuffer();

      res.type("xlsx").send(xlsx);
      return;
    }

    // Convert to CSV string
    const csv = await writeToString(sortedRows, {
      headers: Object.values(colNames),
      // Write the header row, even if there's no data
      alwaysWriteHeaders: true,
    });

    // Send CSV string as response
    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Length", Buffer.byteLength(csv));
    res.send(csv);
  }),
);

export default router;
