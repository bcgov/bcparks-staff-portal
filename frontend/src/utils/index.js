import { format, isValid, parse, parseISO } from "date-fns";
import { tz } from "@date-fns/tz";

// Month, day, year
const DATE_FORMAT_DEFAULT = "MMMM d, yyyy";
// Abbreviated day of the week, abbreviated month, day
const DATE_FORMAT_SHORT = "EEE, MMM d";
const DATE_FORMAT_SHORT_WITH_YEAR = "EEE, MMM d, yyyy";

/**
 * date-fns timezone context for BC time, for use as the `in` option.
 * Uses a fixed UTC-7 offset (BC's permanent daylight time) instead of "America/Vancouver",
 * because browsers with tz data older than 2026b would still use UTC-8 for BC winter times.
 */
export const BC_TIME_ZONE = tz("-07:00");

export function formatDate(date) {
  return format(date, DATE_FORMAT_DEFAULT);
}

export function formatDateShort(date) {
  return format(date, DATE_FORMAT_SHORT);
}

export function formatDateShortWithYear(date) {
  return format(date, DATE_FORMAT_SHORT_WITH_YEAR);
}

/**
 * Returns a string formatted like "Tue, Jan 30 - Wed, Mar 15, 2026",
 * or "Wed, Oct 14, 2026 – Wed, Feb 10, 2027" if the date range spans multiple years.
 * Returns a placeholder string if a date is missing.
 * @param {Object} dateRange object with startDate and endDate
 * @param {string} placeholder string to display if the dateRange is incomplete/blank
 * @returns {string} formatted date range
 */
export function formatDateRange(dateRange, placeholder = "") {
  const { startDate, endDate } = dateRange || {};

  // If the full date range is not provided, return a placeholder string
  if (!dateRange || startDate === null || endDate === null) {
    return placeholder;
  }

  // Include the years for both dates if the date range spans multiple years
  const multiYear = startDate.getFullYear() !== endDate.getFullYear();

  const startDateFormatted = multiYear
    ? formatDateShortWithYear(startDate)
    : formatDateShort(startDate);
  const endDateFormatted = formatDateShortWithYear(endDate);

  return `${startDateFormatted} – ${endDateFormatted}`;
}

/**
 * Returns a string with the dates formatted "Weekday, Month Day, Year"
 * @param {Object} dateRange object with startDate and endDate
 * @returns {string} formatted date range
 */
export function formatPreviousDateRange(dateRange) {
  if (dateRange.startDate === null || dateRange.endDate === null) {
    return "Not provided";
  }

  const startDate = formatDateShortWithYear(dateRange.startDate);
  const endDate = formatDateShortWithYear(dateRange.endDate);

  return `${startDate} – ${endDate}`;
}

/**
 * Converts a Date or ISO date string to a valid Date object.
 * Date-only strings (e.g. "2026-05-01") are parsed as local midnight.
 * @param {Date|string|null|undefined} value Date object or ISO date string
 * @returns {Date|null} Date object, or null if the value is blank or invalid
 */
export function toValidDate(value) {
  if (!value) return null;

  const date = typeof value === "string" ? parseISO(value) : value;

  return isValid(date) ? date : null;
}

// used to properly compare paths
export function removeTrailingSlash(str) {
  if (str.endsWith("/")) {
    return str.slice(0, -1);
  }
  return str;
}

/**
 * Converts a "HH:mm:ss" string (e.g. "14:30:00") to a Date object set to today's date
 * @param {string} timeString "HH:mm:ss" formatted time string
 * @returns {Date|null} Date object set to today's date with the specified time, or null if input is falsy.
 */
export function timeStringToDate(timeString) {
  if (!timeString) return null;

  return parse(timeString, "HH:mm:ss", new Date());
}

/**
 * Converts a Date object to a "HH:mm:ss" string (e.g. "14:30:00")
 * @param {Date|null} date Date object to convert to time string
 * @returns {string|null} "HH:mm:ss" formatted time string, or null if input is falsy.
 */
export function dateToTimeString(date) {
  if (!date) return null;

  // seconds are always set to "00"
  return format(date, "HH:mm:00");
}

/**
 * Updates or adds a dateRangeAnnual in the provided array
 * @param {Array} annuals Array of dateRangeAnnual objects
 * @param {Object} updatedAnnual dateRangeAnnual object to update or add
 * @param {Function} [isChanged] Returns true if the updated dateRangeAnnual differs from its saved version.
 * Sets the "changed" flag. If omitted, the dateRangeAnnual is always marked as changed.
 * @returns {Array} A new array with the updated or added dateRangeAnnual
 */
export function updateDateRangeAnnualsArray(
  annuals,
  updatedAnnual,
  isChanged = () => true,
) {
  const index = annuals.findIndex((annual) => {
    if (updatedAnnual?.id) {
      return annual.id === updatedAnnual.id;
    }
    if (updatedAnnual?.tempId) {
      return annual.tempId === updatedAnnual.tempId;
    }
    return false;
  });

  if (index !== -1) {
    // Update existing
    const updated = [...annuals];
    const mergedAnnual = { ...annuals[index], ...updatedAnnual };

    updated[index] = { ...mergedAnnual, changed: isChanged(mergedAnnual) };
    return updated;
  }
  // Add new, ensure tempId
  let annualToAdd = updatedAnnual;

  if (!updatedAnnual.tempId) {
    annualToAdd = { ...updatedAnnual, tempId: crypto.randomUUID() };
  }
  return [...annuals, { ...annualToAdd, changed: isChanged(annualToAdd) }];
}

/**
 * Formats when an error happened for error page messages, e.g. "2026-11-17 11:22:58 AM PCT".
 * Uses BC time (fixed UTC-7), regardless of the browser's timezone.
 * @param {Date} date When the error happened
 * @returns {string} Formatted time with the "PCT" label
 */
export function formatServerErrorTimestamp(date) {
  return `${format(date, "yyyy-MM-dd h:mm:ss a", { in: BC_TIME_ZONE })} PCT`;
}
