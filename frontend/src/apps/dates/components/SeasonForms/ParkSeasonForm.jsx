import { faCircleInfo } from "@fa-kit/icons/classic/regular";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  groupBy,
  set as lodashSet,
  get as lodashGet,
  cloneDeep,
} from "lodash-es";
import { useMemo, useContext, useCallback } from "react";
import PropTypes from "prop-types";
import { isEqual } from "date-fns";

import DateRangeFields from "@/apps/dates/components/DateRangeFields";
import FormContainer from "@/apps/dates/components/FormContainer";
import GateForm from "@/apps/dates/components/GateForm";
import ReadyToPublishBox from "@/apps/dates/components/ReadyToPublishBox";
import TooltipWrapper from "@/apps/dates/components/TooltipWrapper";
import PreviousDates from "@/apps/dates/components/SeasonForms/PreviousDates";

import DataContext from "@/apps/dates/contexts/DataContext";
import { updateDateRangeAnnualsArray } from "@/utils";
import getDateTypeDisplayName from "@/apps/dates/utils/getDateTypeDisplayName";
import isDateTypeOptional from "@/apps/dates/utils/isDateTypeOptional";
import * as SEASON_TYPE from "@/apps/dates/constants/seasonType";
import * as DATE_TYPE from "@/apps/dates/constants/dateType";

// Individual Park form section
function FormSection({
  dateTypes,
  park,
  previousDatesByType,
  datesByType,
  season,
  isWinterSeason,
  updateDateRange,
  addDateRange,
  removeDateRange,
  dateRangeAnnuals,
  updateDateRangeAnnual,
}) {
  return (
    <div className="row">
      {dateTypes.map((dateType) => (
        <div key={dateType.name} className="col-lg-6 mb-4">
          <h6 className="fw-normal">
            {getDateTypeDisplayName(dateType.name)}{" "}
            <TooltipWrapper placement="top" content={dateType.description}>
              <FontAwesomeIcon icon={faCircleInfo} />
            </TooltipWrapper>
          </h6>

          {isDateTypeOptional(dateType.dateTypeNumber, "park") && (
            <div className="my-2 text-secondary-grey">(Optional)</div>
          )}

          <PreviousDates
            dateRanges={previousDatesByType?.[dateType.dateTypeNumber]}
          />

          <DateRangeFields
            dateableId={park.dateableId}
            dateType={dateType}
            dateRanges={datesByType[dateType.dateTypeNumber] ?? []}
            operatingYear={season.operatingYear}
            isWinterSeason={isWinterSeason}
            updateDateRange={updateDateRange}
            addDateRange={addDateRange}
            removeDateRange={removeDateRange}
            dateRangeAnnuals={dateRangeAnnuals}
            updateDateRangeAnnual={updateDateRangeAnnual}
            optional={isDateTypeOptional(dateType.dateTypeNumber, "park")}
          />
        </div>
      ))}
    </div>
  );
}

FormSection.propTypes = {
  dateTypes: PropTypes.arrayOf(PropTypes.object).isRequired,
  park: PropTypes.object.isRequired,
  previousDatesByType: PropTypes.object.isRequired,
  datesByType: PropTypes.object.isRequired,
  season: PropTypes.object.isRequired,
  isWinterSeason: PropTypes.bool.isRequired,
  updateDateRange: PropTypes.func.isRequired,
  addDateRange: PropTypes.func.isRequired,
  removeDateRange: PropTypes.func.isRequired,
  dateRangeAnnuals: PropTypes.arrayOf(PropTypes.object).isRequired,
  updateDateRangeAnnual: PropTypes.func.isRequired,
};

export default function ParkSeasonForm({
  season,
  previousSeasonDates,
  // All date types, including "Park gate open" and "Winter fee" (which is shown separately)
  dateTypes: allDateTypes,
  approver,
}) {
  const {
    setData,
    addDeletedDateRangeId,
    isDateRangeChanged,
    isDateRangeAnnualChanged,
  } = useContext(DataContext);

  const park = season.park;
  const dateRangeAnnuals = season.dateRangeAnnuals || [];
  const gateDetail = season.gateDetail || {};
  const isWinterSeason = season.seasonType === SEASON_TYPE.WINTER;

  // Park gate open dates and Winter fee dates are shown in the different section,
  // so split "Park gate open" and "Winter fee" out of the dateTypes array.
  const [gateDateType, winterDateType, regularDateTypes] = useMemo(() => {
    const grouped = groupBy(allDateTypes, (dateType) => {
      if (dateType.dateTypeNumber === DATE_TYPE.PARK_GATE_OPEN) return "gate";
      if (dateType.dateTypeNumber === DATE_TYPE.WINTER_FEE) return "winter";
      return "regular";
    });

    return [
      grouped.gate?.[0] || null, // Park gate open date type (single object)
      grouped.winter?.[0] || null, // Winter fee date type (single object)
      grouped.regular || [], // All other date types (array)
    ];
  }, [allDateTypes]);

  // Show the date form sections only if there are applicable date types for this park.
  // For regular seasons, only show if there are regular date types
  // For winter seasons, only show if there's a winter date type
  const showDateFormSections = useMemo(() => {
    if (isWinterSeason) {
      return winterDateType !== null;
    }
    return regularDateTypes.length > 0;
  }, [isWinterSeason, winterDateType, regularDateTypes]);

  // If this park is in the BCParks Reservations system,
  // wrap the date inputs with FormContainer.
  const useBcpReservationsSection = useMemo(() => {
    if (park.inReservationSystem) return true;

    // If inReservationSystem is false in the database,
    // fall back to checking for T1/T2 dates as a workaround for incomplete data.
    if (park.hasTier1Dates || park.hasTier2Dates) {
      return true;
    }

    return false;
  }, [park.inReservationSystem, park.hasTier1Dates, park.hasTier2Dates]);

  const datesByType = useMemo(
    () => groupBy(park.dateable.dateRanges, "dateType.dateTypeNumber"),
    [park.dateable.dateRanges],
  );

  const previousDatesByType = useMemo(
    () => groupBy(previousSeasonDates, "dateType.dateTypeNumber"),
    [previousSeasonDates],
  );

  // Updates the date range in the parent component
  const updateDateRange = useCallback(
    (id, dateField, dateObj, tempId = false) => {
      setData((prevData) => {
        const dateRanges = lodashGet(
          prevData,
          ["current", "park", "dateable", "dateRanges"],
          [],
        );

        // Find the dateRanges array index from the dateRange id or tempId
        const dateRangeIndex = dateRanges.findIndex((range) => {
          if (tempId) {
            return range.tempId === id;
          }

          return range.id === id;
        });

        // If the date range was removed, don't attempt to update
        if (dateRangeIndex === -1) return prevData;

        // Path to access the date range in the season data object
        const dateRangePath = [
          "current",
          "park",
          "dateable",
          "dateRanges",
          dateRangeIndex,
        ];

        // The DateRange input component fires onSelect even if the date didn't change,
        // so check if the value actually changed to avoid unnecessary updates.
        const existingDate = lodashGet(
          prevData,
          [...dateRangePath, dateField],
          null,
        );

        // If the value in the form hasn't changed, keep the previous state.
        if (isEqual(existingDate, dateObj)) return prevData;

        let updatedData = cloneDeep(prevData);

        // Update the start or end date field in the current season data object
        updatedData = lodashSet(
          updatedData,
          [...dateRangePath, dateField],
          dateObj,
        );

        // Set the changed flag, or clear it if the dates match the saved ones again
        const updatedDateRange = lodashGet(updatedData, dateRangePath);

        return lodashSet(
          updatedData,
          [...dateRangePath, "changed"],
          isDateRangeChanged(updatedDateRange),
        );
      });
    },
    [setData, isDateRangeChanged],
  );

  // Adds a new date range to the Park's dateable.dateRanges
  function addDateRange(dateType) {
    const newDateRange = {
      // Add a temporary ID for records that haven't been saved yet
      tempId: crypto.randomUUID(),
      startDate: null,
      endDate: null,
      dateableId: season.park.dateable.id,
      dateType,
      dateTypeId: dateType.id,
      changed: true,
    };

    setData((prevData) => {
      const updatedData = cloneDeep(prevData);

      updatedData.current.park.dateable.dateRanges.push(newDateRange);
      return updatedData;
    });
  }

  // Removes a date range from the Park's dateable.dateRanges by its ID or tempId
  function removeDateRange(dateRange) {
    // Track deleted date range IDs
    if (dateRange.id) {
      addDeletedDateRangeId(dateRange.id);
    }

    setData((prevData) => {
      const updatedData = cloneDeep(prevData);
      const { dateRanges } = updatedData.current.park.dateable;

      const index = dateRanges.findIndex((range) => {
        // Find by ID if dateRange has one
        if (dateRange.id) {
          return dateRange.id === range.id;
        }

        // Otherwise, find by tempId
        if (dateRange.tempId) {
          return dateRange.tempId === range.tempId;
        }

        return false;
      });

      if (index !== -1) {
        dateRanges.splice(index, 1);
      }

      return updatedData;
    });
  }

  // Updates the readyToPublish state in the season data object
  function setReadyToPublish(value) {
    setData((prevData) => {
      const updatedData = cloneDeep(prevData);

      updatedData.current.readyToPublish = value;

      return updatedData;
    });
  }

  // Updates the isDateRangeAnnual state in the season data object
  function updateDateRangeAnnual(updatedAnnual) {
    setData((prevData) => {
      const updatedData = cloneDeep(prevData);

      updatedData.current.dateRangeAnnuals = updateDateRangeAnnualsArray(
        updatedData.current.dateRangeAnnuals,
        updatedAnnual,
        isDateRangeAnnualChanged,
      );
      return updatedData;
    });
  }

  // Updates the gateDetail state in the season data object
  function updateGateDetail(updatedGateDetail) {
    setData((prevData) => {
      const updatedData = cloneDeep(prevData);

      updatedData.current.gateDetail = {
        ...updatedData.current.gateDetail,
        ...updatedGateDetail,
      };
      return updatedData;
    });
  }

  return (
    <>
      {isWinterSeason ? (
        <FormContainer dateType={winterDateType}>
          <FormSection
            dateTypes={[winterDateType]}
            park={park}
            previousDatesByType={previousDatesByType}
            datesByType={datesByType}
            season={season}
            isWinterSeason={isWinterSeason}
            updateDateRange={updateDateRange}
            addDateRange={addDateRange}
            removeDateRange={removeDateRange}
            dateRangeAnnuals={dateRangeAnnuals}
            updateDateRangeAnnual={updateDateRangeAnnual}
          />
        </FormContainer>
      ) : (
        <>
          {/* Tier 1 and Tier 2 dates */}
          {showDateFormSections && useBcpReservationsSection && (
            <FormContainer>
              <FormSection
                dateTypes={regularDateTypes}
                park={park}
                previousDatesByType={previousDatesByType}
                datesByType={datesByType}
                season={season}
                isWinterSeason={isWinterSeason}
                updateDateRange={updateDateRange}
                addDateRange={addDateRange}
                removeDateRange={removeDateRange}
                dateRangeAnnuals={dateRangeAnnuals}
                updateDateRangeAnnual={updateDateRangeAnnual}
              />
            </FormContainer>
          )}

          {/* Park gate open dates */}
          <GateForm
            gateTitle="Park gate"
            gateDescription="Does this park have a gate (or gates) that controls vehicle access to all or most of the park?"
            gateDetail={gateDetail}
            updateGateDetail={updateGateDetail}
            dateableId={park.dateableId}
            dateType={gateDateType}
            dateRanges={datesByType[DATE_TYPE.PARK_GATE_OPEN] ?? []}
            updateDateRange={updateDateRange}
            addDateRange={addDateRange}
            removeDateRange={removeDateRange}
            dateRangeAnnuals={dateRangeAnnuals}
            updateDateRangeAnnual={updateDateRangeAnnual}
            previousDateRanges={
              previousDatesByType?.[DATE_TYPE.PARK_GATE_OPEN] ?? []
            }
            level={"park"}
            operatingYear={season.operatingYear}
          />
        </>
      )}

      {/* Show Ready to Publish form input for approvers */}
      {approver && (
        <ReadyToPublishBox
          readyToPublish={season.readyToPublish}
          setReadyToPublish={setReadyToPublish}
        />
      )}
    </>
  );
}

// PropTypes validation
ParkSeasonForm.propTypes = {
  season: PropTypes.shape({
    park: PropTypes.object.isRequired,
    operatingYear: PropTypes.number.isRequired,
    readyToPublish: PropTypes.bool.isRequired,
    seasonType: PropTypes.string.isRequired,
    dateRangeAnnuals: PropTypes.arrayOf(PropTypes.object).isRequired,
    gateDetail: PropTypes.shape({
      hasGate: PropTypes.oneOf([true, false, null]),
      gateOpenTime: PropTypes.string,
      gateCloseTime: PropTypes.string,
      gateOpensAtDawn: PropTypes.bool,
      gateClosesAtDusk: PropTypes.bool,
      gateOpen24Hours: PropTypes.bool,
    }),
  }).isRequired,

  previousSeasonDates: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.number.isRequired,
      startDate: PropTypes.instanceOf(Date),
      endDate: PropTypes.instanceOf(Date),
      dateType: PropTypes.shape({
        name: PropTypes.string.isRequired,
        id: PropTypes.number.isRequired,
        dateTypeNumber: PropTypes.number.isRequired,
      }),
    }),
  ).isRequired,

  winterSeason: PropTypes.shape({
    park: PropTypes.object.isRequired,
    operatingYear: PropTypes.number.isRequired,
    readyToPublish: PropTypes.bool.isRequired,
    dateRangeAnnuals: PropTypes.arrayOf(PropTypes.object).isRequired,
  }),

  previousWinterSeasonDates: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.number.isRequired,
      startDate: PropTypes.instanceOf(Date),
      endDate: PropTypes.instanceOf(Date),
      dateType: PropTypes.shape({
        name: PropTypes.string.isRequired,
        id: PropTypes.number.isRequired,
      }),
    }),
  ),

  dateTypes: PropTypes.arrayOf(
    PropTypes.shape({
      name: PropTypes.string.isRequired,
      id: PropTypes.number.isRequired,
      dateTypeNumber: PropTypes.number.isRequired,
      description: PropTypes.string,
    }),
  ).isRequired,

  approver: PropTypes.bool.isRequired,
};
