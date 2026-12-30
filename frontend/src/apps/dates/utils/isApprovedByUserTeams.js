import * as STATUS from "@/constants/seasonStatus";

/**
 * Checks if the user's approval team(s) have already approved a season or form.
 * Some seasons need approval from both IS and RS,
 * so they stay "pending review" after one team approves, but that team is done with them.
 * A user on both teams (or a super admin) only counts as done when both teams have approved.
 * @param {Object} season Season, or form from getEditableFormList, with team approval flags
 * @param {Object} [approverTeams] The user's approval teams
 * @param {boolean} [approverTeams.isInformationSvcApprover=false] Whether the user approves for IS
 * @param {boolean} [approverTeams.isReservationSvcApprover=false] Whether the user approves for RS
 * @returns {boolean} True if every team the user approves for has approved
 */
export default function isApprovedByUserTeams(
  season,
  { isInformationSvcApprover = false, isReservationSvcApprover = false } = {},
) {
  if (!season) return false;
  if (!isInformationSvcApprover && !isReservationSvcApprover) return false;

  return Boolean(
    (!isInformationSvcApprover || season.informationSvcApproved) &&
    (!isReservationSvcApprover || season.reservationSvcApproved),
  );
}

/**
 * Checks if a season is still "Pending HQ review", but the user's approval team(s)
 * have already approved it, so it's only waiting on the other team.
 * HQ staff approvers see these seasons as green and under the "Approved" status filter.
 * @param {Object} season Season with status, publish state and team approval flags
 * @param {Object} [approverTeams] The user's approval teams (see isApprovedByUserTeams)
 * @returns {boolean} True if the season is pending review and done for the user's team(s)
 */
export function isPendingReviewApprovedByUserTeams(season, approverTeams) {
  return (
    season?.status === STATUS.PENDING_REVIEW.value &&
    !season.isPublished &&
    isApprovedByUserTeams(season, approverTeams)
  );
}
