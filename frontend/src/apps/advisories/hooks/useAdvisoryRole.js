import { useCallback } from "react";

import useAccess from "@/hooks/useAccess";
import { ROLES } from "@/config/permissions";

// Returns the createdByRole/modifiedByRole value for the user's highest advisory role.
export default function useAdvisoryRole() {
  const { checkAccess } = useAccess();

  const getUserAdvisoryRole = useCallback(() => {
    if (checkAccess([ROLES.ADVISORY_APPROVER])) return "approver";
    if (checkAccess([ROLES.ADVISORY_SUBMITTER])) return "submitter";
    if (checkAccess([ROLES.ADVISORY_CONTRIBUTOR])) return "contributor";
    return null;
  }, [checkAccess]);

  return { getUserAdvisoryRole };
}
