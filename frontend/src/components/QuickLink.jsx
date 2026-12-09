import PropTypes from "prop-types";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";

/**
 * One quick link from `quickLinks` in navItems.jsx.
 * A link with an email shows "<label> at <email>", with the email as the link,
 * so users without an email app can copy the address.
 * @param {Object} props Component props
 * @param {Object} props.link Quick link
 * @param {string} props.link.label Link text
 * @param {Object} props.link.icon Font Awesome icon
 * @param {string} props.link.href Link URL
 * @param {string} [props.link.email] Email address to show instead of a plain link
 * @param {boolean} [props.link.external] Whether to open the link in a new tab
 * @param {boolean} [props.showIcon=false] Whether to show the link's icon
 * @param {string} [props.linkClassName] Class for a regular link
 * @param {string} [props.contactClassName] Class for the "<label> at <email>" wrapper
 * @param {Function} [props.onClick] Click handler for the link
 * @returns {JSX.Element} The quick link
 */
export default function QuickLink({
  link: { label, icon, href, email, external },
  showIcon = false,
  linkClassName,
  contactClassName,
  onClick,
}) {
  const iconElement = showIcon && (
    <FontAwesomeIcon icon={icon} className="nav-icon" />
  );

  if (email) {
    return (
      <span className={contactClassName}>
        {iconElement}
        <span>
          {label} at{" "}
          <a href={href} onClick={onClick}>
            {email}
          </a>
        </span>
      </span>
    );
  }

  return (
    <a
      className={linkClassName}
      href={href}
      onClick={onClick}
      {...(external && { target: "_blank", rel: "noreferrer" })}
    >
      {iconElement}
      {label}
    </a>
  );
}

QuickLink.propTypes = {
  link: PropTypes.shape({
    label: PropTypes.string.isRequired,
    icon: PropTypes.object,
    href: PropTypes.string.isRequired,
    email: PropTypes.string,
    external: PropTypes.bool,
  }).isRequired,
  showIcon: PropTypes.bool,
  linkClassName: PropTypes.string,
  contactClassName: PropTypes.string,
  onClick: PropTypes.func,
};
