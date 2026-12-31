import { useMemo } from "react";
import useAccess from "@/hooks/useAccess";

/**
 * Returns the HQ staff approval team(s) the current user approves for.
 * A team role only counts with the approver role too, because the save API
 * rejects approvals from users without it.
 * Super admins pass every role check, so they count as approving for both teams.
 * @returns {{isInformationSvcApprover: boolean, isReservationSvcApprover: boolean}} Memoized team flags
 */
export default function useApproverTeams() {
  const { ROLES, checkAccess } = useAccess();
  const isApprover = checkAccess([ROLES.DOOT_APPROVER]);
  const isInformationSvcApprover =
    isApprover && checkAccess([ROLES.INFORMATION_SVC_APPROVER]);
  const isReservationSvcApprover =
    isApprover && checkAccess([ROLES.RESERVATION_SVC_APPROVER]);

  return useMemo(
    () => ({ isInformationSvcApprover, isReservationSvcApprover }),
    [isInformationSvcApprover, isReservationSvcApprover],
  );
}
