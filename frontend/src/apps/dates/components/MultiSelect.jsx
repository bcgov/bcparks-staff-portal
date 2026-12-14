import PropTypes from "prop-types";
import { useEffect, useRef, useState } from "react";
import classNames from "classnames";

import "./MultiSelect.scss";

/**
 * Dropdown button with a checkbox list of options.
 * @param {Object} props Component props
 * @param {Array<Object>} props.options Options with `value`, `label` and optional `indented`
 * @param {Function} props.onInput Called with the new value array and `{ changedValue, checked }`
 * @param {Array<string>} [props.value] Selected option values
 * @param {React.ReactNode} [props.children] Dropdown button content
 * @param {boolean} [props.disabled] Disables the dropdown button
 * @param {Function} [props.renderLabel] Returns the label content for an option; defaults to its `label` text
 * @returns {JSX.Element} The multi-select dropdown
 */
export default function MultiSelect({
  options,
  onInput,
  value = [],
  children,
  disabled = false,
  renderLabel = (option) => option.label,
}) {
  function OptionCheckbox({ option }) {
    const id = `option-${option.value}`;

    function onOptionChange(event) {
      const { value: changedValue, checked } = event.target;

      const updatedOptions = checked
        ? [...value, changedValue]
        : value.filter((val) => val !== changedValue);

      onInput(updatedOptions, { changedValue, checked });
    }

    return (
      <div className={classNames("form-check", { "ms-3": option.indented })}>
        <input
          className="form-check-input"
          type="checkbox"
          value={option.value}
          id={id}
          checked={value.includes(option.value)}
          onChange={onOptionChange}
        />
        <label className="form-check-label" htmlFor={id}>
          {renderLabel(option)}
        </label>
      </div>
    );
  }

  OptionCheckbox.propTypes = {
    option: PropTypes.shape({
      value: PropTypes.string.isRequired,
      label: PropTypes.string.isRequired,
      indented: PropTypes.bool,
    }).isRequired,
  };

  const [expanded, setExpanded] = useState(false);
  const dropdownRef = useRef(null);

  // Bind event listener to close the dropdown when clicking outside
  useEffect(() => {
    // Closes the dropdown menu if the click event happened anywhere else on the page.
    function handleClickOutside(event) {
      if (!dropdownRef.current) return;

      // Check if the click event happened inside the dropdown or on the checkbox.
      // The checkboxes re-render a lot, so we can only check their immediate parent.
      const clickInside =
        dropdownRef.current.contains(event.target) ||
        event.target.closest("div.form-check");

      if (!clickInside) {
        setExpanded(false);
      }
    }

    // Add event listener when the dropdown is expanded
    if (expanded) {
      document.addEventListener("click", handleClickOutside);
    }

    // Cleanup the event listener
    return () => {
      document.removeEventListener("click", handleClickOutside);
    };
  }, [expanded]);

  function toggleExpanded(event) {
    // Prevent the click event from bubbling up to the document
    event.stopPropagation();
    setExpanded(!expanded);
  }

  return (
    <div className="multi-select dropdown">
      <button
        type="button"
        className="btn btn-outline-primary dropdown-toggle"
        aria-expanded={expanded}
        onClick={toggleExpanded}
        disabled={disabled}
      >
        {children}
      </button>

      <div
        className={classNames("dropdown-menu", "p-4", { show: expanded })}
        ref={dropdownRef}
      >
        {options.map((o) => (
          <OptionCheckbox key={o.value} option={o} />
        ))}
      </div>
    </div>
  );
}

// Prop validation
MultiSelect.propTypes = {
  options: PropTypes.arrayOf(
    PropTypes.shape({
      value: PropTypes.string.isRequired,
      label: PropTypes.string.isRequired,
      indented: PropTypes.bool,
    }),
  ).isRequired,
  onInput: PropTypes.func.isRequired,
  value: PropTypes.arrayOf(PropTypes.string),
  disabled: PropTypes.bool,
  children: PropTypes.node,
  renderLabel: PropTypes.func,
};
