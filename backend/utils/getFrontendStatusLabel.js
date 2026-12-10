import * as STATUS from "../constants/seasonStatus.js";

// Season status labels shown in the frontend, keyed by status value.
// These match `labelByValue` in the frontend seasonStatus constants.
const FRONTEND_STATUS_LABELS = {
  [STATUS.REQUESTED]: "Requested by HQ",
  [STATUS.PENDING_REVIEW]: "Pending HQ review",
  [STATUS.APPROVED]: "Approved",
  [STATUS.PUBLISHED]: "Published",
  [STATUS.NOT_PROVIDED]: "Not provided",
};

/**
 * Returns the label the frontend shows for a Season status.
 * @param {string} status Season status database value (e.g., "pending review")
 * @returns {string} The frontend label, or the database value if it has no label
 */
export default function getFrontendStatusLabel(status) {
  return FRONTEND_STATUS_LABELS[status] ?? status;
}
