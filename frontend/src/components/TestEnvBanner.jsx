import { AlertBanner } from "@bcgov/design-system-react-components";
import "./TestEnvBanner.scss";

/**
 * Red banner shown outside production to warn that this is a test environment.
 * @returns {JSX.Element|null} The banner, or null in production
 */
export default function TestEnvBanner() {
  const isProduction =
    typeof window !== "undefined" &&
    window.location.hostname === "staff.bcparks.ca";

  if (isProduction) return null;

  return (
    <AlertBanner
      variant="danger"
      size="small"
      isCloseable={false}
      className="bcds-Alert-Banner danger small fixed test-env-banner"
    >
      Testing environment only. Information entered will not appear on the live
      reservation site or on bcparks.ca.
    </AlertBanner>
  );
}
