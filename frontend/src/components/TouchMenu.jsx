import useAccess from "@/hooks/useAccess";
import PropTypes from "prop-types";
import { NavLink } from "react-router-dom";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faUpRightFromSquare } from "@fa-kit/icons/classic/regular";
import "./TouchMenu.scss";
import navItems, { quickLinks } from "./shared/navItems";
import QuickLink from "./QuickLink";

export default function TouchMenu({ show = true, closeMenu, userName }) {
  const { checkAccess, isParkOperator } = useAccess();

  if (!show) return null;

  return (
    <>
      <div id="touch-menu">
        <ul className="navbar-nav">
          {navItems
            .filter(
              (item) =>
                checkAccess(item.allowedRoles) &&
                !(item.excludeParkOperators && isParkOperator),
            )
            .map(
              ({
                Tag,
                label,
                icon,
                /* eslint-disable no-unused-vars -- these are destructured to avoid passing them to DOM elements */
                allowedRoles,
                excludeParkOperators,
                /* eslint-enable no-unused-vars -- end of DOM prop exclusions */
                ...itemProps
              }) => (
                <li key={label} className="nav-item">
                  <Tag className="nav-link" onClick={closeMenu} {...itemProps}>
                    <FontAwesomeIcon icon={icon} className="nav-icon" />
                    {label}
                  </Tag>
                </li>
              ),
            )}
        </ul>

        <div className="quick-links-heading">
          Quick links
          <FontAwesomeIcon icon={faUpRightFromSquare} />
        </div>

        <ul className="navbar-nav" aria-label="Quick links">
          {quickLinks.map((link) => (
            <li key={link.label} className="nav-item">
              <QuickLink
                link={link}
                showIcon
                linkClassName="nav-link"
                contactClassName="nav-contact"
                onClick={closeMenu}
              />
            </li>
          ))}
        </ul>

        <div className="user-controls">
          <div className="text-black">{userName}</div>
          <NavLink to="/logout" onClick={closeMenu}>
            Logout
          </NavLink>
        </div>
      </div>

      {/* Dim the page below the menu; click to close */}
      <div className="touch-menu-backdrop" onClick={closeMenu}></div>
    </>
  );
}

// Prop validation
TouchMenu.propTypes = {
  show: PropTypes.bool,
  closeMenu: PropTypes.func.isRequired,
  userName: PropTypes.string,
};
