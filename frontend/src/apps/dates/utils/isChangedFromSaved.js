import { isEqual } from "lodash-es";

/**
 * Returns true if a date range on the form differs from its saved version.
 * @param {Object} dateRange Date range from the form data
 * @param {Object} [savedDateRange] The same date range from the API, or null if it isn't saved yet
 * @returns {boolean} True if the date range is new or its start or end date differs from the saved one
 */
export function isDateRangeChanged(dateRange, savedDateRange) {
  // New date ranges (with a tempId) aren't saved yet
  if (!savedDateRange) return true;

  return (
    !isEqual(dateRange.startDate, savedDateRange.startDate) ||
    !isEqual(dateRange.endDate, savedDateRange.endDate)
  );
}

/**
 * Returns true if a "Dates are the same every year" setting differs from its saved version.
 * @param {Object} dateRangeAnnual DateRangeAnnual from the form data
 * @param {Object} [savedDateRangeAnnual] The same DateRangeAnnual from the API, or null if it isn't saved yet
 * @returns {boolean} True if isDateRangeAnnual differs from the saved value
 */
export function isDateRangeAnnualChanged(
  dateRangeAnnual,
  savedDateRangeAnnual,
) {
  // Settings that aren't saved yet are unchecked by default
  return (
    dateRangeAnnual.isDateRangeAnnual !==
    (savedDateRangeAnnual?.isDateRangeAnnual ?? false)
  );
}
