import { useId } from "react";
import classNames from "classnames";
import PropTypes from "prop-types";
import OverlayTrigger from "react-bootstrap/OverlayTrigger";
import Tooltip from "react-bootstrap/Tooltip";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faCheck } from "@fa-kit/icons/classic/solid";
import { faClock } from "@fa-kit/icons/classic/regular";
import * as STATUS from "@/constants/seasonStatus.js";
import { ACT_STATUS_MAP } from "@/constants/advisoryStatus";
import "./StatusBadge.scss";

// RS/IS team approval icons for the badge
const TEAM_APPROVAL_ICONS = [
  { prop: "reservationSvcApproved", abbreviation: "RS" },
  { prop: "informationSvcApproved", abbreviation: "IS" },
];

// Map status code to color class and display label
const DOOT_STATUS_MAP = new Map([
  // Dates of Operation Tool season statuses
  [
    STATUS.PUBLISHED.value,
    { cssClass: "text-bg-primary", displayText: STATUS.PUBLISHED.label },
  ],
  [
    STATUS.APPROVED.value,
    { cssClass: "text-bg-success", displayText: STATUS.APPROVED.label },
  ],
  [
    STATUS.REQUESTED.value,
    { cssClass: "text-bg-warning", displayText: STATUS.REQUESTED.label },
  ],
  [
    STATUS.PENDING_REVIEW.value,
    { cssClass: "text-bg-dark", displayText: STATUS.PENDING_REVIEW.label },
  ],
  [
    STATUS.NOT_PROVIDED.value,
    { cssClass: "text-bg-disabled", displayText: STATUS.NOT_PROVIDED.label },
  ],
]);

const STATUS_CONFIG_MAP = new Map([...DOOT_STATUS_MAP, ...ACT_STATUS_MAP]);

/**
 * Pill badge for a DOOT season status or an ACT advisory status.
 * @param {Object} props Component props
 * @param {string} [props.status] Status value
 * @param {string|null} [props.label] Label to show instead of the status's display text
 * @param {boolean} [props.published=false] DOOT only: the season is published (its publish
 *   state, since the season status stays "approved"). Shows the "Published" badge.
 * @param {boolean} [props.approver=false] Whether the user is an approver
 * @param {boolean} [props.informationSvcApproved] DOOT: IS team approval, for the RS/IS icons
 * @param {boolean} [props.reservationSvcApproved] DOOT: RS team approval, for the RS/IS icons
 * @param {boolean} [props.approvedByUserTeam=false] DOOT: the HQ staff user's team has approved
 *   a season that's still "Pending HQ review". Shows the pending badge in green.
 * @param {string} [props.className] Extra CSS classes
 * @returns {JSX.Element|null} The badge, or null if there's no status
 */
export default function StatusBadge({
  status: statusProp,
  label = null,
  published = false,
  approver = false,
  informationSvcApproved,
  reservationSvcApproved,
  approvedByUserTeam = false,
  className = "",
}) {
  const tooltipId = useId();
  const status = published ? STATUS.PUBLISHED.value : statusProp;
  let colorClass = "text-bg-dark";
  let badgeLabel = label ?? status;

  // Don't render anything if the status is null
  if (!status) {
    return null;
  }

  const statusConfig = STATUS_CONFIG_MAP.get(status);

  if (statusConfig) {
    const { cssClass, displayText } = statusConfig;

    colorClass = cssClass;
    badgeLabel = label ?? displayText;
  }

  // DOOT-only
  // HQ staff approvers: "Pending HQ review" is complete for their team, so show it in green
  const showApprovedByUserTeam =
    approvedByUserTeam && status === STATUS.PENDING_REVIEW.value;

  if (showApprovedByUserTeam) {
    colorClass = "text-bg-success";
  }

  // ACT advisory/closure status icon for approvers
  let icon = null;

  if (approver && statusConfig?.icon) {
    icon = (
      <OverlayTrigger
        placement="bottom"
        overlay={
          <Tooltip id={`status-tooltip-${tooltipId}`}>{badgeLabel}</Tooltip>
        }
      >
        <FontAwesomeIcon icon={statusConfig.icon} />
      </OverlayTrigger>
    );
  }

  const classes = classNames([
    "badge",
    "rounded-pill",
    "status-badge",
    colorClass,
    className,
  ]);

  // DOOT-only
  // Show which team(s) still need to approve while a season is "Pending HQ review".
  const teamApprovalValues = {
    informationSvcApproved,
    reservationSvcApproved,
  };
  const teamApprovalIcons =
    status === STATUS.PENDING_REVIEW.value
      ? TEAM_APPROVAL_ICONS.filter(
          ({ prop }) => typeof teamApprovalValues[prop] === "boolean",
        )
      : [];

  // RS/IS icon group
  const teamApprovalGroup =
    teamApprovalIcons.length > 0 ? (
      <span className="status-badge-team-approvals">
        {teamApprovalIcons.map(({ prop, abbreviation }) => {
          const isTeamApproved = teamApprovalValues[prop];

          return (
            <span key={prop} className="status-badge-team">
              <FontAwesomeIcon icon={isTeamApproved ? faCheck : faClock} />
              {abbreviation}
              <span className="visually-hidden">
                {isTeamApproved ? " approved" : " pending"}
              </span>
            </span>
          );
        })}
      </span>
    ) : null;

  // For ACT, show icon for approvers, otherwise show badge label
  // For DOOT, show badge label for all users,
  // plus the RS/IS approval detail (icons) for approvers only
  return (
    <span className={classes}>
      {approver && icon ? icon : badgeLabel}

      {showApprovedByUserTeam && (
        <span className="visually-hidden">, approved by your team</span>
      )}

      {teamApprovalGroup && (
        <>
          <span className="status-badge-divider"> | </span>
          {teamApprovalGroup}
        </>
      )}
    </span>
  );
}

StatusBadge.propTypes = {
  status: PropTypes.string,
  label: PropTypes.string,
  published: PropTypes.bool,
  approver: PropTypes.bool,
  informationSvcApproved: PropTypes.bool,
  reservationSvcApproved: PropTypes.bool,
  approvedByUserTeam: PropTypes.bool,
  className: PropTypes.string,
};
