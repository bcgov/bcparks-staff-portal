import React, { useMemo, useContext } from "react";
import PropTypes from "prop-types";
import classNames from "classnames";
import { faCheck } from "@fa-kit/icons/classic/solid";
import { faPen } from "@fa-kit/icons/classic/regular";
import StatusBadge from "@/components/StatusBadge";
import NotReadyFlag from "@/apps/dates/components/NotReadyFlag";
import InternalNotesRow from "@/apps/dates/components/InternalNotesRow";
import LastUpdatedInfo from "@/apps/dates/components/LastUpdatedInfo";
import SubmittedWithErrorsWarning from "@/apps/dates/components/SubmittedWithErrorsWarning";
import IconButton from "@/apps/dates/components/IconButton";
import { formatDateRange } from "@/utils";
import getDateTypeDisplayName from "@/apps/dates/utils/getDateTypeDisplayName";
import useAccess from "@/hooks/useAccess";
import useApproverTeams from "@/apps/dates/hooks/useApproverTeams";
import { isPendingReviewApprovedByUserTeams } from "@/apps/dates/utils/isApprovedByUserTeams";
import { useApiPost } from "@/hooks/useApi";
import RefreshTableContext from "@/apps/dates/contexts/RefreshTableContext";
import globalFlashMessageContext from "@/contexts/FlashMessageContext";
import "./SubmitPageTable.scss";
import * as DATE_TYPE from "@/apps/dates/constants/dateType";
import * as SEASON_TYPE from "@/apps/dates/constants/seasonType";
import * as SEASON_STATUS from "@/constants/seasonStatus";

// renders all date ranges for a given year as a list
// e.g. [{ startDate: "Mon Jan 1", endDate: "Tue Jan 2" }, { startDate: "Mon Dec 30", endDate: "Tue Dec 31" }]
// => Mon, 1 Jan – Tue, 2 Jan / Mon, 30 Dec – Tue, 31 Dec
function DateRangesList({ dateRanges, isLastYear }) {
  // leave it blank when date information is not available
  // display 'Not provided' when the year has passed and there are no dates
  if (!dateRanges || dateRanges.length === 0) {
    return isLastYear ? <span className="text-muted">Not provided</span> : null;
  }

  return (
    <ul className="list-unstyled mb-0">
      {[...dateRanges]
        .sort((a, b) => a.startDate - b.startDate)
        .map((dateRange) => (
          <li key={dateRange.id}>
            {formatDateRange(dateRange, isLastYear ? "Not provided" : "")}
            {/* Only flag ranges that display dates */}
            <NotReadyFlag
              show={
                !dateRange.readyToPublish &&
                Boolean(dateRange.startDate && dateRange.endDate)
              }
            />
          </li>
        ))}
    </ul>
  );
}

DateRangesList.propTypes = {
  dateRanges: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.number.isRequired,
      startDate: PropTypes.instanceOf(Date),
      endDate: PropTypes.instanceOf(Date),
      readyToPublish: PropTypes.bool.isRequired,
    }),
  ),
  isLastYear: PropTypes.bool,
};

function DateTypeTableRow({
  groupedDateRanges,
  currentYear,
  showYearRange = false,
  seasonStatus,
  savedWithErrors,
}) {
  if (
    !currentYear ||
    !groupedDateRanges ||
    Object.keys(groupedDateRanges).length === 0
  )
    return null;

  // Winter fee seasons and seasons with a specific flag have dates that can span 2 years,
  // So we show a year range in the table header instead of just the year.
  const lastYear = currentYear - 1;
  const displayLastYear = showYearRange
    ? `${lastYear} – ${currentYear}`
    : lastYear;
  const displayCurrentYear = showYearRange
    ? `${currentYear} – ${currentYear + 1}`
    : currentYear;

  const hasNotBeenApproved =
    seasonStatus === SEASON_STATUS.REQUESTED.value ||
    seasonStatus === SEASON_STATUS.PENDING_REVIEW.value;

  const showWarningIcon = hasNotBeenApproved && Boolean(savedWithErrors);

  return (
    <tr className="table-row--date-type">
      <th scope="col">Type of date</th>
      <th scope="col">{displayLastYear}</th>
      <th scope="col">
        {displayCurrentYear}
        <SubmittedWithErrorsWarning show={showWarningIcon} />
      </th>
    </tr>
  );
}

DateTypeTableRow.propTypes = {
  groupedDateRanges: PropTypes.object,
  currentYear: PropTypes.number,
  showYearRange: PropTypes.bool,
  seasonStatus: PropTypes.string,
  savedWithErrors: PropTypes.bool,
};

// Helper to get the dateTypeNumber from the first item in a groupedDateRange
function getDateTypeNumber(yearsObj) {
  const firstRange = Object.values(yearsObj || {}).find(
    (rangesForYear) => Array.isArray(rangesForYear) && rangesForYear.length,
  )?.[0];

  return firstRange?.dateType?.dateTypeNumber ?? Number.MAX_SAFE_INTEGER;
}

function DateTableRow({
  groupedDateRanges,
  currentYear,
  showCalculatedDateTypeLabels = false,
}) {
  if (!currentYear || !groupedDateRanges) return null;

  // Sort date types based on DATE_TYPE.SORT_ORDER
  const sortedDateTypes = Object.entries(groupedDateRanges).sort(
    ([, datesA], [, datesB]) =>
      DATE_TYPE.SORT_ORDER.indexOf(getDateTypeNumber(datesA)) -
      DATE_TYPE.SORT_ORDER.indexOf(getDateTypeNumber(datesB)),
  );

  return sortedDateTypes.map(([dateTypeName, yearsObj]) => {
    const dateTypeNumber = getDateTypeNumber(yearsObj);
    const showCalculatedDateTypeLabel =
      showCalculatedDateTypeLabels && dateTypeNumber === DATE_TYPE.WINTER_FEE;

    return (
      <tr key={dateTypeName} className="table-row--date">
        <td>
          <span className="fw-bold">
            {getDateTypeDisplayName(dateTypeName)}
          </span>
          {showCalculatedDateTypeLabel && <span> (calculated)</span>}
        </td>
        <td>
          <DateRangesList
            dateRanges={yearsObj[currentYear - 1]}
            isLastYear={true}
          />
        </td>
        <td>
          <DateRangesList dateRanges={yearsObj[currentYear]} />
        </td>
      </tr>
    );
  });
}

DateTableRow.propTypes = {
  groupedDateRanges: PropTypes.object,
  currentYear: PropTypes.number,
  showCalculatedDateTypeLabels: PropTypes.bool,
};

function getDisplayGroupedDateRanges(groupedDateRanges, showWinterFeeDates) {
  // Display all date types for approvers
  if (showWinterFeeDates || !groupedDateRanges) {
    return groupedDateRanges;
  }

  // Hide winter fee dates for non-approvers
  return Object.fromEntries(
    Object.entries(groupedDateRanges).filter(([, yearsObj]) => {
      const dateTypeNumber = getDateTypeNumber(yearsObj);

      return dateTypeNumber !== DATE_TYPE.WINTER_FEE;
    }),
  );
}

/**
 * Quick Approve button for a season row.
 * @param {Object} props Component props
 * @param {number} props.seasonId Season ID
 * @param {string} props.status Season status
 * @param {boolean} [props.approvedByUserTeam=false] The user's team(s) already approved
 *   this "Pending HQ review" season, so there's nothing left for them to approve
 * @param {Function} props.onApprove Called with the resolved status after approving
 * @returns {JSX.Element} The approve button
 */
function ApproveButton({
  seasonId,
  status,
  approvedByUserTeam = false,
  onApprove,
}) {
  // disable the approve button if a season is already approved, published, or requested by HQ,
  // or if the user's team has already approved it and it's only waiting on the other team
  const isDisabled = status !== "pending review" || approvedByUserTeam;
  const flashMessage = useContext(globalFlashMessageContext);
  const { refreshTable } = useContext(RefreshTableContext);
  const { sendData: sendSave, loading: sendingSave } = useApiPost(
    `/seasons/${seasonId}/save/`,
  );

  async function approveSeason() {
    try {
      // Save and update status
      const response = await sendSave({ status: "approved" });

      // Refresh the main page data from the API
      await refreshTable();

      // Emit success to the parent component (to show a flash message)
      onApprove(response.status);
    } catch (error) {
      console.error("Error approving season:", error);
      flashMessage.open(
        "Could not approve dates",
        "Refresh the page to check the current status before trying again.",
        { variant: "error" },
      );
    }
  }

  return (
    <IconButton
      icon={faCheck}
      label="Approve"
      onClick={approveSeason}
      loading={sendingSave}
      disabled={isDisabled}
    />
  );
}

ApproveButton.propTypes = {
  seasonId: PropTypes.number.isRequired,
  status: PropTypes.string.isRequired,
  approvedByUserTeam: PropTypes.bool,
  onApprove: PropTypes.func.isRequired,
};

function StatusTableRow({
  id,
  level,
  nameCellClass,
  name,
  typeName,
  season,
  formPanelHandler,
}) {
  const flashMessage = useContext(globalFlashMessageContext);
  // user role
  const { ROLES, checkAccess } = useAccess();
  const approver = useMemo(
    () => checkAccess([ROLES.DOOT_APPROVER]),
    [checkAccess, ROLES.DOOT_APPROVER],
  );
  const approverTeams = useApproverTeams();

  // If the season data is missing, don't render this row
  if (!season?.id) return null;

  const isWinterSeason = season.seasonType === SEASON_TYPE.WINTER;

  // Show a team's icon when its approval is required,
  // or when that team has already approved even though it wasn't required
  // (e.g. an IS approver approving a winter fee season, which only requires RS approval).
  const informationSvcApproved =
    approver &&
    (season.requiresInformationSvcApproval || season.informationSvcApproved)
      ? season.informationSvcApproved
      : null;
  const reservationSvcApproved =
    approver &&
    (season.requiresReservationSvcApproval || season.reservationSvcApproved)
      ? season.reservationSvcApproved
      : null;

  // HQ staff approvers: show "Pending HQ review" in green once their team has approved
  const approvedByUserTeam = isPendingReviewApprovedByUserTeams(
    season,
    approverTeams,
  );

  /**
   * Displays a flash message when the Season's Dates are approved.
   * @param {string} resolvedStatus Status returned by the save API
   * @returns {void}
   */
  function onApprove(resolvedStatus) {
    const statusMessage =
      resolvedStatus === SEASON_STATUS.APPROVED.value
        ? "dates marked as approved"
        : "approval recorded; dates are still pending HQ review";

    flashMessage.open(
      resolvedStatus === SEASON_STATUS.APPROVED.value
        ? "Dates approved"
        : "Approval recorded",
      `${name} ${season.operatingYear} ${statusMessage}`,
    );
  }

  return (
    <tr
      key={id}
      className={classNames(
        level && `table-row--${level}`,
        isWinterSeason && "winter",
      )}
    >
      {/*
        One cell across all columns: the status block keeps its natural width
        and doesn't wrap; the name takes the rest of the width and wraps
      */}
      <th
        scope="col"
        colSpan="3"
        className={classNames("align-middle", nameCellClass)}
      >
        <div className="d-flex align-items-center gap-3">
          <div className="flex-grow-1">
            {name}
            {typeName && (
              <div className="fw-normal feature-type-name">{typeName}</div>
            )}

            <LastUpdatedInfo lastUpdated={season.lastUpdated} />
          </div>

          {/* No currentSeason: nothing to edit or approve */}
          {season && (
            <div className="flex-shrink-0 text-end text-nowrap">
              <div className="d-inline-block me-2">
                <StatusBadge
                  status={season.status}
                  published={Boolean(season.isPublished)}
                  informationSvcApproved={informationSvcApproved}
                  reservationSvcApproved={reservationSvcApproved}
                  approvedByUserTeam={approvedByUserTeam}
                />
              </div>

              <IconButton
                icon={faPen}
                label="Edit"
                onClick={formPanelHandler}
              />

              {approver && (
                <ApproveButton
                  seasonId={season.id}
                  status={season.status}
                  approvedByUserTeam={approvedByUserTeam}
                  onApprove={onApprove}
                />
              )}
            </div>
          )}
        </div>
      </th>
    </tr>
  );
}

StatusTableRow.propTypes = {
  id: PropTypes.number,
  level: PropTypes.string,
  nameCellClass: PropTypes.string,
  name: PropTypes.string.isRequired,
  typeName: PropTypes.string,
  season: PropTypes.object,
  formPanelHandler: PropTypes.func,
};

function FeaturesByFeatureTypeWithAreas({
  park,
  parkAreas,
  formPanelHandler,
  isApprover,
}) {
  return (
    <>
      {/* 2 - park area level */}
      {parkAreas.map((parkArea) => {
        const regularSeason = parkArea.currentSeason.regular;

        const featuresInCurrentGroup = parkArea.features;

        return (
          featuresInCurrentGroup.length > 0 && (
            <React.Fragment key={parkArea.id}>
              <StatusTableRow
                id={parkArea.id}
                level="park-area"
                name={`${park.name} - ${parkArea.name}`}
                typeName={parkArea?.parkAreaType?.name || ""}
                season={regularSeason}
                formPanelHandler={() =>
                  formPanelHandler({ ...parkArea, level: "park-area" })
                }
              />

              {/* features that belong to park area */}
              {featuresInCurrentGroup.map((parkFeature) => {
                const displayGroupedDateRanges = getDisplayGroupedDateRanges(
                  parkFeature.groupedDateRanges,
                  isApprover,
                );

                return (
                  <React.Fragment key={parkFeature.id}>
                    <tr className="table-row--park-area-feature">
                      <th scope="colgroup" colSpan="3">
                        {parkFeature.name}
                      </th>
                    </tr>
                    <DateTypeTableRow
                      groupedDateRanges={displayGroupedDateRanges}
                      currentYear={regularSeason.operatingYear}
                      showYearRange={parkFeature.datesCanSpan2Years}
                      seasonStatus={regularSeason.status}
                      savedWithErrors={regularSeason.savedWithErrors}
                    />
                    <DateTableRow
                      groupedDateRanges={displayGroupedDateRanges}
                      currentYear={regularSeason.operatingYear}
                      showCalculatedDateTypeLabels={true}
                    />
                    {isApprover && regularSeason.hasNotes && (
                      <InternalNotesRow seasonId={regularSeason.id} />
                    )}
                  </React.Fragment>
                );
              })}
            </React.Fragment>
          )
        );
      })}
    </>
  );
}

FeaturesByFeatureTypeWithAreas.propTypes = {
  park: PropTypes.object.isRequired,
  parkAreas: PropTypes.array.isRequired,
  formPanelHandler: PropTypes.func.isRequired,
  isApprover: PropTypes.bool.isRequired,
};

function FeaturesByFeatureTypeNoAreas({
  park,
  features,
  formPanelHandler,
  isApprover,
}) {
  return (
    <>
      {/* features that don't belong to park area  */}
      {features.map((feature) => {
        const regularSeason = feature.currentSeason.regular;
        const displayGroupedDateRanges = getDisplayGroupedDateRanges(
          feature.groupedDateRanges,
          isApprover,
        );

        return (
          <React.Fragment key={feature.id}>
            <StatusTableRow
              id={feature.id}
              level="feature"
              name={`${park.name} - ${feature.name}`}
              typeName={feature.featureType.name}
              season={regularSeason}
              formPanelHandler={() =>
                formPanelHandler({ ...feature, level: "feature" })
              }
            />
            <DateTypeTableRow
              groupedDateRanges={displayGroupedDateRanges}
              currentYear={regularSeason.operatingYear}
              showYearRange={feature.datesCanSpan2Years}
              seasonStatus={regularSeason.status}
              savedWithErrors={regularSeason.savedWithErrors}
            />
            <DateTableRow
              groupedDateRanges={displayGroupedDateRanges}
              currentYear={regularSeason.operatingYear}
              showCalculatedDateTypeLabels={true}
            />
            {isApprover && regularSeason.hasNotes && (
              <InternalNotesRow seasonId={regularSeason.id} />
            )}
          </React.Fragment>
        );
      })}
    </>
  );
}

FeaturesByFeatureTypeNoAreas.propTypes = {
  park: PropTypes.object.isRequired,
  features: PropTypes.array.isRequired,
  formPanelHandler: PropTypes.func.isRequired,
  isApprover: PropTypes.bool.isRequired,
};

function Table({ park, formPanelHandler, sortOrder }) {
  const { checkAccess, ROLES } = useAccess();
  const isApprover = checkAccess([ROLES.DOOT_APPROVER]);

  // Constants
  const parkAreas = park.parkAreas || [];
  const features = park.features || [];
  const regularSeason = park.currentSeason.regular;
  const winterSeason = park?.currentSeason.winter || {};

  if (!sortOrder?.length) return <></>;

  return (
    <table key={park.id} className="table has-header-row mb-0">
      <thead>
        <tr className="table-row--park-header">
          <th
            scope="col"
            colSpan="3"
            className="align-middle fw-normal text-white"
          >
            {park.name}
          </th>
        </tr>
      </thead>

      <tbody>
        {/* If the park isn't filtered out, show its Park-level dates */}
        {park.matchesFilters !== false && (
          <>
            {/*
              Park level regular season dates (park gate, tier 1, tier 2):
              Always show unless explicitly hidden via filters
            */}
            {park.showTiersAndGate && (
              <>
                <StatusTableRow
                  level="park"
                  name="Tiers and gate"
                  season={regularSeason}
                  formPanelHandler={() =>
                    formPanelHandler({
                      ...park,
                      level: "park",
                      isWinterSeason: false,
                    })
                  }
                />
                <DateTypeTableRow
                  groupedDateRanges={park.groupedDateRanges}
                  currentYear={regularSeason.operatingYear}
                  seasonStatus={regularSeason.status}
                  savedWithErrors={regularSeason.savedWithErrors}
                />
                <DateTableRow
                  groupedDateRanges={park.groupedDateRanges}
                  currentYear={regularSeason.operatingYear}
                />
                {isApprover && regularSeason.hasNotes && (
                  <InternalNotesRow seasonId={regularSeason.id} />
                )}
              </>
            )}

            {/* Park level winter fee season */}
            {park.showWinterFee && (
              <>
                <StatusTableRow
                  level="park"
                  name="Winter fee"
                  season={winterSeason}
                  formPanelHandler={() =>
                    formPanelHandler({
                      ...park,
                      level: "park",
                      isWinterSeason: true,
                    })
                  }
                />
                <DateTypeTableRow
                  groupedDateRanges={park.winterGroupedDateRanges}
                  currentYear={winterSeason.operatingYear}
                  showYearRange={true}
                  seasonStatus={winterSeason.status}
                  savedWithErrors={winterSeason.savedWithErrors}
                />
                <DateTableRow
                  groupedDateRanges={park.winterGroupedDateRanges}
                  currentYear={winterSeason.operatingYear}
                />
                {isApprover && winterSeason.hasNotes && (
                  <InternalNotesRow seasonId={winterSeason.id} />
                )}
              </>
            )}
          </>
        )}

        {sortOrder.map((groupingType) => (
          <React.Fragment
            key={`${groupingType.type}-${groupingType.parkAreaTypeNumber || groupingType.featureTypeNumber}`}
          >
            {groupingType.type === "ParkAreaType" && (
              <FeaturesByFeatureTypeWithAreas
                park={park}
                parkAreas={parkAreas.filter(
                  (pa) =>
                    pa.parkAreaType?.parkAreaTypeNumber ===
                    groupingType.parkAreaTypeNumber,
                )}
                formPanelHandler={formPanelHandler}
                isApprover={isApprover}
              />
            )}
            {groupingType.type === "FeatureType" && (
              <FeaturesByFeatureTypeNoAreas
                park={park}
                features={features.filter(
                  (f) =>
                    f.featureType.featureTypeNumber ===
                    groupingType.featureTypeNumber,
                )}
                formPanelHandler={formPanelHandler}
                isApprover={isApprover}
              />
            )}
          </React.Fragment>
        ))}
      </tbody>
    </table>
  );
}

Table.propTypes = {
  park: PropTypes.shape({
    id: PropTypes.number.isRequired,
    matchesFilters: PropTypes.bool,
    name: PropTypes.string.isRequired,
    currentSeason: PropTypes.shape({
      regular: PropTypes.object,
      winter: PropTypes.object,
    }),
    groupedDateRanges: PropTypes.object,
    winterGroupedDateRanges: PropTypes.object,
    hasTier1Dates: PropTypes.bool,
    hasTier2Dates: PropTypes.bool,
    showTiersAndGate: PropTypes.bool.isRequired,
    hasWinterFeeDates: PropTypes.bool,
    showWinterFee: PropTypes.bool.isRequired,
    parkAreas: PropTypes.arrayOf(
      PropTypes.shape({
        id: PropTypes.number.isRequired,
        name: PropTypes.string.isRequired,
        currentSeason: PropTypes.shape({
          regular: PropTypes.object,
        }),
        groupedDateRanges: PropTypes.object,
        inReservationSystem: PropTypes.bool,
        featureTypes: PropTypes.array,
        features: PropTypes.arrayOf(
          PropTypes.shape({
            id: PropTypes.number.isRequired,
            name: PropTypes.string.isRequired,
            currentSeason: PropTypes.shape({
              regular: PropTypes.object,
            }),
            groupedDateRanges: PropTypes.object,
          }),
        ),
      }),
    ),
    features: PropTypes.arrayOf(
      PropTypes.shape({
        id: PropTypes.number.isRequired,
        name: PropTypes.string.isRequired,
        currentSeason: PropTypes.shape({
          regular: PropTypes.object,
        }),
        groupedDateRanges: PropTypes.object,
        inReservationSystem: PropTypes.bool,
        featureType: PropTypes.shape({
          name: PropTypes.string.isRequired,
        }),
      }),
    ),
  }),
  formPanelHandler: PropTypes.func.isRequired,
  inReservationSystemFilter: PropTypes.bool,
  sortOrder: PropTypes.arrayOf(PropTypes.object),
};

export default function SubmitPageTable({
  data,
  onResetFilters,
  formPanelHandler,
  sortOrder,
}) {
  return (
    <div className="table-responsive">
      {/* Size all park tables to the widest one, so they match on narrow screens */}
      <div className="park-tables">
        {data.map((park) => (
          <Table
            key={park.id}
            park={park}
            formPanelHandler={formPanelHandler}
            sortOrder={sortOrder}
          />
        ))}
      </div>

      {data.length === 0 && (
        <div className="no-results text-center">
          <p>No records match your filters. </p>
          <p>
            <button onClick={onResetFilters} className="btn btn-primary">
              Reset filters to show all records
            </button>
          </p>
        </div>
      )}
    </div>
  );
}

// Define prop types for SubmitPageTable
SubmitPageTable.propTypes = {
  data: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.number,
      name: PropTypes.string,
      status: PropTypes.string,
    }),
  ),
  onResetFilters: PropTypes.func,
  formPanelHandler: PropTypes.func,
  sortOrder: PropTypes.arrayOf(PropTypes.object),
};
