import { addDays, isAfter, isWithinInterval } from "date-fns";
import { BC_TIME_ZONE, toValidDate } from "@/utils";
import { REVIEW_STATUS } from "@/apps/advisories/constants/reviewStatus";

const oneWeekDays = 7;

function buildAdvisoryReviewStatuses(publicAdvisory, now) {
  const reviewStatuses = [];
  // Add days in BC time, so a DST change in the browser's timezone doesn't shift the cutoff
  const oneWeekFromNow = addDays(now, oneWeekDays, { in: BC_TIME_ZONE });

  const endDate = toValidDate(publicAdvisory.endDate);
  const expiryDate = toValidDate(publicAdvisory.expiryDate);
  const reviewedByName = publicAdvisory.reviewedByName;
  const reviewedDate = toValidDate(publicAdvisory.reviewedDate);
  const revisionNumber = publicAdvisory.revisionNumber;
  const statusCode = publicAdvisory.advisoryStatus?.code;
  const unpublishedByName = publicAdvisory.unpublishedByName;
  const unpublishedDate = toValidDate(publicAdvisory.unpublishedDate);

  const isReviewableStatus = ["HQR", "SCH", "PUB"].includes(statusCode);
  const isUnreviewed = !reviewedDate && !reviewedByName;

  // New advisory with revision number 1, posted and not posted, and not yet reviewed
  const isNew = isReviewableStatus && isUnreviewed && revisionNumber === 1;

  // Updated advisory with revision number greater than 1, posted and not posted, and not yet reviewed
  const isUpdated = isReviewableStatus && isUnreviewed && revisionNumber > 1;

  // Expiry date approaching within a week
  const isExpiring =
    expiryDate !== null &&
    isWithinInterval(expiryDate, { start: now, end: oneWeekFromNow });

  // Expired date reached
  const isExpired = expiryDate !== null && !isAfter(expiryDate, now);

  // End date reached
  const isEnded = endDate !== null && !isAfter(endDate, now);

  // Unpublished advisory (manually by a user, not by system expiry process)
  const isUnpublished =
    !isExpired &&
    statusCode === "UNP" &&
    unpublishedDate !== null &&
    unpublishedByName;

  if (isNew) reviewStatuses.push(REVIEW_STATUS.NEW);
  if (isUpdated) reviewStatuses.push(REVIEW_STATUS.UPDATED);
  if (isExpiring) reviewStatuses.push(REVIEW_STATUS.EXPIRING);
  if (isExpired) reviewStatuses.push(REVIEW_STATUS.EXPIRED);
  if (isEnded) reviewStatuses.push(REVIEW_STATUS.ENDED);
  if (isUnpublished) reviewStatuses.push(REVIEW_STATUS.UNPUBLISHED);

  return reviewStatuses;
}

export function updatePublicAdvisories(publicAdvisories, managementAreas) {
  const now = new Date();
  const today = now.toISOString();

  const regionParksCount = managementAreas.reduce((region, item) => {
    region[item.region?.id] =
      (region[item.region?.id] || 0) + item.protectedAreas?.length;
    return region;
  }, {});

  return publicAdvisories.map((publicAdvisory) => {
    publicAdvisory.expired = publicAdvisory.expiryDate < today ? "Y" : "N";
    publicAdvisory.reviewStatuses = buildAdvisoryReviewStatuses(
      publicAdvisory,
      now,
    );
    // Display associated parks/regions, or rec resource name if no parks/regions
    publicAdvisory.associatedResources =
      publicAdvisory.protectedAreas.map((p) => p.protectedAreaName).join(", ") +
        publicAdvisory.regions.map((r) => r.regionName).join(", ") ||
      publicAdvisory.recreationResources.map((r) => r.resourceName).join(", ") +
        publicAdvisory.recreationResources.map((r) => r.district).join(", ");

    let regionsWithParkCount = [];

    if (publicAdvisory?.regions?.length > 0) {
      publicAdvisory.regions.forEach((region) => {
        region.count = regionParksCount[region.id];
        regionsWithParkCount = [...regionsWithParkCount, region];
      });
      publicAdvisory.regions = regionsWithParkCount;
    }

    return publicAdvisory;
  });
}
