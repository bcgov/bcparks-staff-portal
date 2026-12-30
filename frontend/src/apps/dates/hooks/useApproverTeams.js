import { useMemo } from "react";
import useAccess from "@/hooks/useAccess";

/**
 * Returns the HQ staff approval team(s) the current user approves for.
 * Super admins pass every role check, so they count as approving for both teams.
 * @returns {{isInformationSvcApprover: boolean, isReservationSvcApprover: boolean}} Memoized team flags
 */
export default function useApproverTeams() {
  const { ROLES, checkAccess } = useAccess();
  const isInformationSvcApprover = checkAccess([
    ROLES.INFORMATION_SVC_APPROVER,
  ]);
  const isReservationSvcApprover = checkAccess([
    ROLES.RESERVATION_SVC_APPROVER,
  ]);

  return useMemo(
    () => ({ isInformationSvcApprover, isReservationSvcApprover }),
    [isInformationSvcApprover, isReservationSvcApprover],
  );
}
