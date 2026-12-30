import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { faFilter } from "@fa-kit/icons/classic/solid";
import { useApiGet } from "@/hooks/useApi";
import { useParams, useNavigate, Navigate } from "react-router-dom";
import SubmitPageTable from "@/apps/dates/components/SubmitPageTable";
import LoadingBar from "@/components/LoadingBar";
import MultiSelect from "@/apps/dates/components/MultiSelect";
import StatusBadge from "@/components/StatusBadge";
import ParkSearch from "@/apps/dates/components/ParkSearch";
import { useMemo, useState, useEffect, useCallback, useContext } from "react";
import PaginationControls from "@/components/PaginationControls";
import FilterPanel from "@/apps/dates/components/FilterPanel";
import FilterStatus from "@/apps/dates/components/FilterStatus";
import FormPanel from "@/apps/dates/components/FormPanel";
import { ActionButton } from "@/components/ActionButton";
import useAccess from "@/hooks/useAccess";
import useApproverTeams from "@/apps/dates/hooks/useApproverTeams";
import FlashMessageContext from "@/contexts/FlashMessageContext";
import * as STATUS from "@/constants/seasonStatus.js";
import RefreshTableContext from "@/apps/dates/contexts/RefreshTableContext";
import getTableSortOrder from "@/apps/dates/utils/getTableSortOrder";
import getEditableFormList from "@/apps/dates/utils/getEditableFormList";
import "./SubmitPage.scss";
import {
  checkParkHard,
  checkParkSoft,
  getMatchingAreas,
  getMatchingFeatures,
  shouldShowTiersAndGateSection,
  shouldShowWinterFeeSection,
} from "@/apps/dates/utils/submitPageFilters";
import {
  FILTERS_STORAGE_KEY,
  DEFAULT_FILTERS,
  deserializeFilters,
} from "@/apps/dates/utils/storedFilters";
import { groupBy, maxBy, sortBy } from "lodash-es";
import { useLocalStorage } from "usehooks-ts";

// Stable options object, so useLocalStorage doesn't recreate its callbacks every render
const FILTERS_STORAGE_OPTIONS = { deserializer: deserializeFilters };

// Build the currentSeason object for a Park from its seasons array.
// Same logic used in the backend for Feature-level currentSeason objects.
function getCurrentSeason(seasons = []) {
  if (!seasons || seasons.length === 0) return { regular: null, winter: null };

  // group seasons by seasonType
  const seasonsByType = groupBy(seasons, "seasonType");

  // find the most recent season (highest operatingYear) for each type
  const regularSeason = seasonsByType.regular
    ? maxBy(seasonsByType.regular, "operatingYear")
    : null;

  const winterSeason = seasonsByType.winter
    ? maxBy(seasonsByType.winter, "operatingYear")
    : null;

  return {
    regular: regularSeason,
    winter: winterSeason,
  };
}

const FORM_LEVELS = new Set(["park", "park-area", "feature"]);

/**
 * Parses the open form from the edit route's URL parameters.
 * @param {string} [level] Form level URL parameter
 * @param {string} [seasonId] Season ID URL parameter
 * @returns {{seasonId: number, level: string}|null} The form, or null if the URL has no valid form
 */
function getFormFromParams(level, seasonId) {
  if (!FORM_LEVELS.has(level) || !/^\d+$/u.test(seasonId ?? "")) {
    return null;
  }

  return { seasonId: parseInt(seasonId, 10), level };
}

function SubmitPage() {
  const params = useParams();
  const navigate = useNavigate();
  const { checkAccess, ROLES } = useAccess();
  // HQ staff approvers' teams, for role-based status filters
  const approverTeams = useApproverTeams();
  const globalFlashMessage = useContext(FlashMessageContext);

  // Load Park data for the table
  const { data, loading, error, fetchData } = useApiGet("/parks");

  // Load metadata for each park (park section, management area, access groups) and filter options for the filter panel
  const {
    data: metadataRaw,
    loading: metadataLoading,
    error: metadataError,
  } = useApiGet("/parks/metadata");

  const {
    data: filterOptionsData,
    loading: filterOptionsLoading,
    error: filterOptionsError,
  } = useApiGet("/filter-options");

  // disable filters until Park metadata is loaded
  const metadataLoaded = metadataRaw && !metadataLoading;

  // Build a lookup map from the metadata array: parkId -> { section, managementArea, accessGroups }
  const metadataById = useMemo(
    () =>
      new Map(
        (metadataRaw ?? []).map(({ id, ...metadataFields }) => [
          id,
          metadataFields,
        ]),
      ),
    [metadataRaw],
  );

  // Transform the API response to include currentSeason objects for each Park.
  // Once metadata is available, merge section/managementArea/accessGroups per park.
  const parks = useMemo(
    () =>
      (data ?? []).map((park) => ({
        ...park,

        // Merge in metadata for this park
        ...(metadataById.get(park.id) ?? {}),

        // Build the currentSeason object for this park
        currentSeason: getCurrentSeason(park.seasons),
      })),
    [data, metadataById],
  );

  const filterOptions = useMemo(
    () => filterOptionsData ?? {},
    [filterOptionsData],
  );

  // Options for the park name search, sorted by name
  const parkOptions = useMemo(
    () =>
      sortBy(
        parks.map((park) => ({ value: park.id, label: park.name })),
        "label",
      ),
    [parks],
  );

  const isApprover = checkAccess([ROLES.DOOT_APPROVER]);

  const statusOptions = useMemo(() => {
    const options = [
      { value: STATUS.REQUESTED.value, label: STATUS.REQUESTED.label },
      {
        value: STATUS.PENDING_REVIEW.value,
        label: STATUS.PENDING_REVIEW.label,
      },
      ...(isApprover
        ? [
            {
              value: STATUS.IS_REVIEW_FILTER.value,
              label: STATUS.IS_REVIEW_FILTER.label,
              indented: true,
            },
            {
              value: STATUS.RS_REVIEW_FILTER.value,
              label: STATUS.RS_REVIEW_FILTER.label,
              indented: true,
            },
          ]
        : []),
      { value: STATUS.APPROVED.value, label: STATUS.APPROVED.label },
      { value: STATUS.PUBLISHED.value, label: STATUS.PUBLISHED.label },
    ];

    return options;
  }, [isApprover]);

  const tableSortOrder = useMemo(
    () => getTableSortOrder(filterOptions),
    [filterOptions],
  );

  // table pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);

  // Scroll to top after page changes
  useEffect(() => {
    let cancelled = false;

    // double rAF helps iOS Safari reliability
    const af1 = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (!cancelled) {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(af1);
    };
  }, [page]);

  function handlePageSizeChange(newPageSize) {
    setPageSize(newPageSize);
    setPage(1);
  }

  // table filter state, persisted in localStorage so it's remembered across sessions
  const [filters, setFilters] = useLocalStorage(
    FILTERS_STORAGE_KEY,
    DEFAULT_FILTERS,
    FILTERS_STORAGE_OPTIONS,
  );
  const [showFilterPanel, setShowFilterPanel] = useState(false);

  // The URL is the source of truth for the open form: /dates/edit/:level/:seasonId
  const urlForm = useMemo(
    () => getFormFromParams(params.level, params.seasonId),
    [params.level, params.seasonId],
  );
  const isFormPanelOpen = Boolean(urlForm);

  // Keep the last opened form, so the panel keeps its content while it animates closed
  const [lastForm, setLastForm] = useState(null);

  if (urlForm && urlForm !== lastForm) {
    setLastForm(urlForm);
  }

  const formData = urlForm ?? lastForm;

  /**
   * Opens the form panel for a season by navigating to its URL.
   * @param {Object} form Form to open
   * @param {number} form.seasonId Season ID
   * @param {string} form.level Form level: "park", "park-area", or "feature"
   * @returns {void}
   */
  function openForm({ seasonId, level }) {
    // Continuing replaces the edit entry so closing leaves no stale forms in history
    navigate(`/dates/edit/${level}/${seasonId}`, {
      replace: isFormPanelOpen,
    });
  }

  // Close the form panel by navigating back to the table URL.
  // Navigate to the SubmitPage route directly, so it stays mounted and keeps its filter state.
  // Memoized because FormPanel's closePanel depends on it, and SeasonForm resets its data when that changes.
  const closeForm = useCallback(() => {
    navigate("/dates/submit", { replace: true });
  }, [navigate]);

  // open form panel when the Edit button is clicked
  function formPanelHandler(formDataObj) {
    const season = formDataObj.isWinterSeason
      ? formDataObj.currentSeason.winter
      : formDataObj.currentSeason.regular;

    if (!season?.id) {
      globalFlashMessage.open(
        "Could not load season details",
        "The season details are unavailable. Refresh the page and try again.",
        { variant: "error" },
      );
      return;
    }

    openForm({ seasonId: season.id, level: formDataObj.level });
  }

  function resetFilters() {
    setPage(1);
    setFilters(DEFAULT_FILTERS);
  }

  // Track if any Park-level filters are active
  const parkFiltersActive = useMemo(
    () =>
      filters.park ||
      filters.accessGroups.length ||
      filters.sections.length ||
      filters.managementAreas.length ||
      filters.status.length ||
      filters.dateTypes.length ||
      filters.isInReservationSystem,
    [filters],
  );

  const flattenedFilteredResults = useMemo(() => {
    // Flatten the parks, areas, and features into a single "results" array
    // and exclude any areas or features that don't match the filters.

    // Skip all filter logic until metadata has been merged in
    // (section, managementArea, accessGroups)
    if (!metadataLoaded) {
      return parks.map((park) => ({
        ...park,
        matchesFilters: true,
        entityType: "park",
        parkName: park.name,
        showTiersAndGate: true,
        showWinterFee: park.hasWinterFeeDates,
      }));
    }

    const results = parks.flatMap((park) => {
      // If the Park doesn't match the Park-level "hard" filters, exclude it entirely.
      if (parkFiltersActive && !checkParkHard(park, filters)) {
        return [];
      }

      // Show or hide the "Tiers and gate" / "Winter fee" sections if relevant filters are set.
      const showTiersAndGate = shouldShowTiersAndGateSection(
        park,
        filters,
        approverTeams,
      );
      const showWinterFee = shouldShowWinterFeeSection(
        park,
        filters,
        approverTeams,
      );

      // If the Park doesn't match the Park-level "soft" filters, store that result.
      // We'll continue to check its areas and features to see if any of them match.
      // The Park only matches if at least one of its sections matches all filters.
      const parkMatch =
        checkParkSoft(park, filters, approverTeams) &&
        (showTiersAndGate || showWinterFee);

      // Gather matching park areas and features, and add annotations for grouping
      const matchingAreas = getMatchingAreas(
        park.parkAreas,
        filters,
        approverTeams,
      ).map((parkArea) => ({
        ...parkArea,
        // Add the park name for grouping
        // (Using the name instead of the ID preserves the sort order
        // when we rebuild the data later for rendering the table)
        parkName: park.name,
        entityType: "parkArea",
      }));

      const matchingFeatures = getMatchingFeatures(
        park.features,
        filters,
        approverTeams,
      ).map((feature) => ({
        ...feature,
        parkName: park.name,
        entityType: "feature",
      }));

      // If nothing matches, exclude the entire park
      if (
        !parkMatch &&
        matchingAreas.length === 0 &&
        matchingFeatures.length === 0
      ) {
        return [];
      }

      // If the featureType filter is set, but no Areas/Features match,
      // exclude the park
      if (
        filters.featureTypes.length &&
        matchingAreas.length === 0 &&
        matchingFeatures.length === 0
      ) {
        return [];
      }

      // If the Park or any Areas/Features match,
      // include the Park and the matching Areas/Features
      return [
        {
          ...park,

          // Add a property to the Park object to indicate whether it matches the filters,
          // and add annotations for grouping in the template
          matchesFilters: parkMatch,
          entityType: "park",
          parkName: park.name,

          // Add properties to the Park object to show/hide
          // the "Tiers and gate" / "Winter fee" sections
          showTiersAndGate,
          showWinterFee,
        },

        // Include Areas and Features within the park that match the filters
        ...matchingAreas,
        ...matchingFeatures,
      ];
    });

    return results;
  }, [parks, filters, parkFiltersActive, metadataLoaded, approverTeams]);

  // Format data for rendering in the table
  const tableData = useMemo(() => {
    // Group the flattened results by parkName for rendering in the table
    const groupedByPark = groupBy(flattenedFilteredResults, "parkName");

    // Re-combine the park data into a single Park object,
    // with filtered features and parkAreas
    const formatted = Object.values(groupedByPark).map((parkGroup) => {
      const park = parkGroup.find((entity) => entity.entityType === "park");
      const parkAreas = parkGroup.filter(
        (entity) => entity.entityType === "parkArea",
      );
      const features = parkGroup.filter(
        (entity) => entity.entityType === "feature",
      );

      return {
        ...park,
        parkAreas,
        features,
      };
    });

    return formatted;
  }, [flattenedFilteredResults]);

  const numParks = tableData.length;

  // Ordered list of forms in the table (across all pages),
  // used to find the next form for "Continue to next form"
  const editableForms = useMemo(
    () => getEditableFormList(tableData, tableSortOrder),
    [tableData, tableSortOrder],
  );

  // Count editable seasons matching the active filters across all pages.
  const numResults = editableForms.length;

  const updateFilter = useCallback(
    (key, value) => {
      setFilters((prevFilters) => ({
        ...prevFilters,
        [key]: value,
      }));

      if (page !== 1) {
        // reset the page to 1 to avoid empty pages
        setPage(1);
      }
    },
    [setFilters, page],
  );

  /**
   * Fetches all the data from the API when something changes.
   * @returns {Promise<object>} API response from the table refresh.
   */
  function refreshTable() {
    return fetchData();
  }

  // While the form panel is open, keep the table on the page with the open form's park,
  // so the table stays there after continuing to other forms and closing the panel
  useEffect(() => {
    if (!urlForm) return;

    const currentForm = editableForms.find(
      (form) => form.seasonId === urlForm.seasonId,
    );

    // Leave the page unchanged if the form isn't in the table (e.g. filtered out)
    if (!currentForm) return;

    const parkIndex = tableData.findIndex(
      (park) => park.id === currentForm.parkId,
    );

    if (parkIndex === -1) return;

    setPage(Math.floor(parkIndex / pageSize) + 1);
  }, [urlForm, editableForms, tableData, pageSize]);

  // Slice the list of parks for pagination
  const pageData = useMemo(() => {
    const start = pageSize * (page - 1);
    const end = start + pageSize;

    return tableData.slice(start, end);
  }, [tableData, page, pageSize]);

  // components
  function ParksTableWrapper() {
    if (loading) {
      return <LoadingBar />;
    }

    // Throw load errors during render so the route's error boundary catches them
    if (error) {
      throw new Error("Could not load parks", { cause: error });
    }

    if (metadataError) {
      throw new Error("Could not load park details", { cause: metadataError });
    }

    return (
      <div className="paginated-table">
        <div className="mb-3">
          <RefreshTableContext.Provider value={{ refreshTable }}>
            <SubmitPageTable
              data={pageData}
              onResetFilters={resetFilters}
              formPanelHandler={formPanelHandler}
              sortOrder={tableSortOrder}
            />
          </RefreshTableContext.Provider>
        </div>

        <PaginationControls
          totalItems={numParks}
          currentPage={page}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={handlePageSizeChange}
          pageSizeLabel="Parks per page"
        />
      </div>
    );
  }

  // "filter by status" dropdown
  function StatusFilter() {
    function handleStatusInput(value, metadata = {}) {
      const { changedValue, checked } = metadata;
      const HQ = STATUS.PENDING_REVIEW.value;
      const IS = STATUS.IS_REVIEW_FILTER.value;
      const RS = STATUS.RS_REVIEW_FILTER.value;
      const next = new Set(value);

      if (!isApprover) {
        updateFilter("status", [...next]);
        return;
      }

      if (changedValue === HQ) {
        if (checked) {
          next.add(HQ);
          next.add(IS);
          next.add(RS);
        } else {
          next.delete(HQ);
          next.delete(IS);
          next.delete(RS);
        }
      }

      if (changedValue === IS || changedValue === RS) {
        const hasIS = next.has(IS);
        const hasRS = next.has(RS);

        if (hasIS || hasRS) {
          next.add(HQ);
        } else {
          next.delete(HQ);
        }
      }

      updateFilter("status", [...next]);
    }

    return (
      <MultiSelect
        options={statusOptions}
        onInput={(value, metadata) => {
          setPage(1);
          handleStatusInput(value, metadata);
        }}
        value={filters.status}
        disabled={!metadataLoaded}
        renderLabel={(option) =>
          // Show statuses as pills, but keep the indented IS/RS review
          // sub-filters as plain text under the "Pending HQ review" pill
          option.indented ? option.label : <StatusBadge status={option.value} />
        }
      >
        Filter by status{" "}
        {filters.status.length > 0 && `(${filters.status.length})`}
      </MultiSelect>
    );
  }

  // "clear filters" button
  function ClearFilters() {
    return (
      <ActionButton
        label="Clear filters"
        variant="link"
        onClick={resetFilters}
      />
    );
  }

  // Redirect invalid edit URLs (e.g. an unknown level) to the table
  if (params.seasonId && !urlForm) {
    return <Navigate to="/dates/submit" replace />;
  }

  return (
    <div className="container-fluid submit-container">
      <div className="page dates-management">
        <div className="table-filters row mb-4">
          <div className="col-12 col-lg-auto col-xl-4 mb-2 mb-md-0">
            <ParkSearch
              options={parkOptions}
              value={filters.park}
              onChange={(selected) => {
                setPage(1);
                updateFilter("park", selected);
              }}
              isDisabled={!metadataLoaded}
            />
          </div>

          <div className="col-12 col-md-auto d-flex">
            <div className="me-2">
              <label htmlFor="status" className="form-label">
                Status
              </label>
              <StatusFilter />
            </div>

            <button
              type="button"
              onClick={() => setShowFilterPanel(!showFilterPanel)}
              className="btn btn-outline-primary align-self-end me-2"
              disabled={!metadataLoaded}
            >
              <FontAwesomeIcon icon={faFilter} className="me-1" />
              All filters
            </button>
          </div>
        </div>

        <FilterStatus
          activeFilters={filters}
          filteredCount={numResults}
          ClearFilters={ClearFilters}
          updateFilter={updateFilter}
        />

        <ParksTableWrapper />

        <FormPanel
          show={isFormPanelOpen}
          setShow={closeForm}
          formData={formData}
          onDataUpdate={refreshTable}
          formList={editableForms}
          onOpenForm={openForm}
        />

        <FilterPanel
          show={showFilterPanel}
          setShow={setShowFilterPanel}
          filters={filters}
          updateFilter={updateFilter}
          filterOptions={filterOptions}
          filterOptionsLoading={filterOptionsLoading}
          filterOptionsError={filterOptionsError}
          statusFilter={<StatusFilter />}
          ClearFilters={ClearFilters}
          filteredCount={numResults}
        />
      </div>
    </div>
  );
}

export default SubmitPage;
