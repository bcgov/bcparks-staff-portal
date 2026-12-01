import PropTypes from "prop-types";
import { AlertBanner } from "@bcgov/design-system-react-components";
import "./TestEnvBanner.scss";

/**
 * Red banner shown outside production to warn that this is a test environment.
 * @param {Object} props Component props
 * @param {React.Ref<HTMLDivElement>} [props.ref] Ref to the banner element, e.g. to measure it
 * @returns {JSX.Element|null} The banner, or null in production
 */
export default function TestEnvBanner({ ref }) {
  const isProduction =
    typeof window !== "undefined" &&
    window.location.hostname === "staff.bcparks.ca";

  if (isProduction) return null;

  return (
    <AlertBanner
      ref={ref}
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

TestEnvBanner.propTypes = {
  ref: PropTypes.oneOfType([PropTypes.func, PropTypes.object]),
};
