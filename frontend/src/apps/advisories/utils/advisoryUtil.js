import { format, isAfter, isBefore, parseISO } from "date-fns";
import {
  addProtectedAreas,
  addProtectedAreasFromArea,
} from "@/utils/cms/locationUtil";

/**
 * Checks whether the current time is outside of business hours.
 * @param {Object} businessHours Business hours with startTime/endTime ("HH:mm:ss")
 * and a boolean for each day of the week (e.g. `monday`)
 * @returns {boolean} True if today is not a business day or the time is outside business hours
 */
export function calculateAfterHours(businessHours) {
  const now = new Date();
  const currentDate = format(now, "yyyy-MM-dd");
  const currentDay = format(now, "EEEE");
  const businessStartTime = parseISO(
    `${currentDate}T${businessHours.startTime}`,
  );
  const businessEndTime = parseISO(`${currentDate}T${businessHours.endTime}`);
  const businessHour =
    isAfter(now, businessStartTime) && isBefore(now, businessEndTime);

  if (!businessHours[currentDay.toLowerCase()] || !businessHour) {
    return true;
  }
  return false;
}

function setAreaValues(
  areas,
  selAreas,
  selProtectedAreas,
  selSites,
  sites,
  areaList,
) {
  if (areas && areas.length > 0) {
    areas.forEach((a) => {
      selAreas.push(a.value);
      if (
        a.type === "managementArea" ||
        a.type === "fireZone" ||
        a.type === "naturalResourceDistrict"
      ) {
        addProtectedAreas(
          a.obj.protectedAreas,
          sites,
          selProtectedAreas,
          selSites,
        );
      } else if (a.type === "site") {
        selProtectedAreas.push(a.obj.protectedArea.documentId);
      } else if (a.type === "region" || a.type === "section") {
        addProtectedAreasFromArea(
          a.obj,
          "managementAreas",
          selProtectedAreas,
          selSites,
          sites,
          areaList,
        );
      } else if (a.type === "fireCentre") {
        addProtectedAreasFromArea(
          a.obj,
          "fireZones",
          selProtectedAreas,
          selSites,
          sites,
          areaList,
        );
      }
    });
  }
}

export function generateProtectedAreasListForSelectedRelations(
  selectedRegions,
  selectedSections,
  selectedManagementAreas,
  selectedSites,
  selectedFireCentres,
  selectedFireZones,
  selectedNaturalResourceDistricts,
  managementAreas,
  fireZones,
  sites,
) {
  const selProtectedAreas = [];
  const selRegions = [];
  const selSections = [];
  const selManagementAreas = [];
  const selSites = [];
  const selFireCentres = [];
  const selFireZones = [];
  const selNaturalResourceDistricts = [];

  setAreaValues(
    selectedRegions,
    selRegions,
    selProtectedAreas,
    selSites,
    sites,
    managementAreas,
  );
  setAreaValues(
    selectedSections,
    selSections,
    selProtectedAreas,
    selSites,
    sites,
    managementAreas,
  );
  setAreaValues(
    selectedManagementAreas,
    selManagementAreas,
    selProtectedAreas,
    selSites,
    sites,
    null,
  );
  setAreaValues(selectedSites, selSites, selProtectedAreas, null, null, null);
  setAreaValues(
    selectedFireCentres,
    selFireCentres,
    selProtectedAreas,
    selSites,
    sites,
    fireZones,
  );
  setAreaValues(
    selectedFireZones,
    selFireZones,
    selProtectedAreas,
    selSites,
    sites,
    null,
  );
  setAreaValues(
    selectedNaturalResourceDistricts,
    selNaturalResourceDistricts,
    selProtectedAreas,
    selSites,
    sites,
    null,
  );
  return selProtectedAreas;
}

// Tags that already give the description a block-level wrapper
const BLOCK_TAG_PATTERN = /<(p|div|ul|ol|li|h[1-6]|blockquote|table)[\s>]/iu;

// Non-breaking space, as a character or any equivalent HTML entity
// (e.g. "&nbsp;", "&#160;", "&#0160;", "&#xA0;", "&#x00a0;")
const NBSP_PATTERN = /&nbsp;|&NonBreakingSpace;|&#0*160;|&#x0*a0;|\u00a0/giu;

// Tags that count as content even without any text
const CONTENT_TAG_PATTERN = /<(img|iframe|video|audio|embed|object)[\s>]/iu;

/**
 * Cleans up an advisory description before saving it.
 * Descriptions with no visible content (e.g. "<p></p>" or "<p>&nbsp;</p>")
 * become an empty string, so the public site doesn't render extra spacing.
 * Plain text without a block-level wrapper is wrapped in a paragraph.
 * Intentional empty paragraphs around real content are kept as entered.
 * @param {string|null|undefined} html Description HTML from the editor
 * @returns {string} Normalized description HTML, or "" if there's no content
 */
export function normalizeDescription(html) {
  if (!html) return "";

  const trimmed = html.trim();
  // Check the text between tags for any non-blank content.
  // This only detects content; it doesn't sanitize the HTML.
  const hasVisibleText = trimmed
    .split(/<[^>]*>/u)
    .some((segment) => segment.replace(NBSP_PATTERN, "").trim());

  if (!hasVisibleText && !CONTENT_TAG_PATTERN.test(trimmed)) return "";

  if (!BLOCK_TAG_PATTERN.test(trimmed)) return `<p>${trimmed}</p>`;

  return trimmed;
}
