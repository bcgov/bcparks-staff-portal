import { useContext } from "react";
import AccessContext from "@/contexts/AccessContext";
import { ROLES } from "@/config/permissions";

/**
 * Returns everything from the access context (roles, checkAccess, isParkOperator,
 * isRegionalStaff, logOut, isAuthenticated) plus the ROLES constants.
 * @returns {Object} Access helpers for the current user
 * @throws {Error} If called outside of AccessProvider
 */
export default function useAccess() {
  const access = useContext(AccessContext);

  if (!access) throw new Error("useAccess must be used inside AccessProvider");

  return { ...access, ROLES };
}
