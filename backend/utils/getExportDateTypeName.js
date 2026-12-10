import * as DATE_TYPE from "../constants/dateType.js";

// Date type labels for the CSV and Excel exports, keyed by dateTypeNumber.
// HQ staff use the exports, so these use backend terms instead of the
// user-facing labels shown in the DOOT UI.
const EXPORT_DATE_TYPE_NAMES = {
  [DATE_TYPE.OPERATION]: "Operating",
  [DATE_TYPE.PARK_GATE_OPEN]: "Gate open",
};

/**
 * Returns the date type label to use in the CSV and Excel exports.
 * @param {Object} dateType DateType with `dateTypeNumber` and `name`
 * @returns {string} The export label, or the DateType name if it has no export label
 */
export default function getExportDateTypeName(dateType) {
  return EXPORT_DATE_TYPE_NAMES[dateType.dateTypeNumber] ?? dateType.name;
}
