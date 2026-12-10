import * as STATUS from "../constants/seasonStatus.js";

// Season status labels for the Excel export, keyed by status value.
// These match the labels seen in the frontend.
const EXPORT_STATUS_NAMES = {
  [STATUS.REQUESTED]: "Requested by HQ",
  [STATUS.PENDING_REVIEW]: "Pending HQ review",
  [STATUS.APPROVED]: "Approved",
  [STATUS.PUBLISHED]: "Published",
  [STATUS.NOT_PROVIDED]: "Not provided",
};

/**
 * Returns the Season status to show in the export.
 * The Excel export shows the label seen in the frontend, and the CSV keeps the database value.
 * @param {string} status Season status database value (e.g., "pending review")
 * @param {string} exportFormat "xlsx" or "csv"
 * @returns {string} The status label for xlsx, or the database value for CSV
 */
export default function getExportStatusName(status, exportFormat) {
  // CSV export: pass through the database value unchanged
  if (exportFormat !== "xlsx") return status;

  return EXPORT_STATUS_NAMES[status] ?? status;
}
