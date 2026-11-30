import { useCallback, useMemo } from "react";
import PropTypes from "prop-types";
import getEnv from "@/config/getEnv";
import { ROLES } from "@/config/permissions";

import AccessContext from "@/contexts/AccessContext";

export default function AccessProvider({ children, auth }) {
  // Decode the token to get the user's roles
  const roles = useMemo(() => {
    const accessToken = auth?.user?.access_token;
    const clientId = getEnv("VITE_OIDC_CLIENT_ID"); // "staff-portal"

    if (!accessToken) return [];

    const payload = accessToken.split(".").at(1);
    const decodedPayload = atob(payload);
    const parsedPayload = JSON.parse(decodedPayload);
    const payloadRoles =
      parsedPayload?.resource_access?.[clientId]?.roles ?? [];

    return payloadRoles.toSorted();
  }, [auth?.user?.access_token]);

  // The roles array gets recreated on every token refresh, even if the roles themselves do not change.
  // Memoize it to prevent unnecessary re-renders and recalculations in consuming components.

  // Stringify the roles array to use as a key for memoization
  const rolesKey = useMemo(() => JSON.stringify(roles), [roles]);
  const memoizedRoles = useMemo(() => JSON.parse(rolesKey), [rolesKey]);

  /**
   * Checks whether the user has any of the given roles. Super admins always pass.
   * @param {string[]} requiredRoles Role names; access is granted if the user has any of them
   * @returns {boolean} True if the user is a super admin or has at least one of the roles
   */
  const checkAccess = useCallback(
    (requiredRoles) => {
      // Super admin can access everything
      if (memoizedRoles.includes(ROLES.SUPER_ADMIN)) return true;

      return requiredRoles.some((role) => memoizedRoles.includes(role));
    },
    [memoizedRoles],
  );

  // Park operators are contributors who aren't also submitters or approvers.
  const isParkOperator = useMemo(
    () =>
      checkAccess([ROLES.DOOT_CONTRIBUTOR]) &&
      !checkAccess([ROLES.DOOT_APPROVER]) &&
      !checkAccess([ROLES.DOOT_SUBMITTER]),
    [checkAccess],
  );

  // BCP Regional Staff has a Keycloak group but no specific role.
  // Submitters without the approver role are assumed to be BCP Regional Staff.
  const isRegionalStaff = useMemo(
    () =>
      checkAccess([ROLES.DOOT_SUBMITTER]) &&
      !checkAccess([ROLES.DOOT_APPROVER]),
    [checkAccess],
  );

  // Log out of Keycloak (and show the login page again)
  const logOut = useCallback(async () => {
    auth.stopSilentRenew();
    await auth.clearStaleState();

    auth
      .removeUser()
      .then(() => {
        auth.signoutRedirect();
      })
      .catch(() => {
        auth.signoutRedirect();
      });
  }, [auth]);

  // Memoize the context value to prevent unnecessary re-renders in consuming components
  const providerValue = useMemo(
    () => ({
      roles: memoizedRoles,
      checkAccess,
      isParkOperator,
      isRegionalStaff,
      logOut,
      isAuthenticated: auth.isAuthenticated,
    }),
    [
      memoizedRoles,
      checkAccess,
      isParkOperator,
      isRegionalStaff,
      logOut,
      auth.isAuthenticated,
    ],
  );

  // Provide the context value to child components
  return (
    <AccessContext.Provider value={providerValue}>
      {children}
    </AccessContext.Provider>
  );
}

// prop validation
AccessProvider.propTypes = {
  children: PropTypes.node,
  auth: PropTypes.object,
};
