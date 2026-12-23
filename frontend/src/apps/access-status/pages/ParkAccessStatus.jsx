import { useState } from "react";
import { Link } from "react-router-dom";
import { cmsAxios } from "@/utils/cms/axiosConfig";
import DataTable from "@/components/DataTable";
import { Loader } from "@/components/Loader";
import PageLayout from "@/components/PageLayout";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { toValidDate } from "@/utils";
import { exportPdf } from "@/apps/access-status/utils/exportPdfUtil";
import "./ParkAccessStatus.scss";

function exportCsvFile(columns, rows, fileName) {
  const headers = columns
    .filter((c) => c.field)
    .map((c) => c.title ?? c.field)
    .join(",");
  const body = rows
    .map((row) =>
      columns
        .filter((c) => c.field)
        .map((c) => JSON.stringify(row[c.field] ?? ""))
        .join(","),
    )
    .join("\n");
  const blob = new Blob([`${headers}\n${body}`], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");

  a.href = url;
  a.download = `${fileName}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

function formatDate(value) {
  const date = toValidDate(value);

  return date ? format(date, "yyyy-MM-dd") : null;
}
async function fetchParkAccessStatus() {
  const response = await cmsAxios.get(
    `/protected-areas/status?limit=-1&sort=protectedAreaName`,
  );

  return response.data.map((park) => {
    park.id = park.orcs;
    park.managementAreasStr = park.managementAreas.join(", ");
    park.sectionsStr = park.sections.join(", ");
    park.regionsStr = park.regions.join(", ");
    park.fireCentresStr = park.fireCentres.join(", ");
    park.fireZonesStr = park.fireZones.join(", ");
    park.naturalResourceDistrictsStr = park.naturalResourceDistricts.join(", ");
    park.accessStatusEffectiveDate = formatDate(park.accessStatusEffectiveDate);
    park.campfireBanEffectiveDate = formatDate(park.campfireBanEffectiveDate);
    return park;
  });
}

export default function ParkAccessStatus() {
  const ALL_PAGE_SIZE = -1;
  const STALE_TIME_MILLISECONDS = 10 * 60 * 1000; // 10 minutes
  const [pageSize, setPageSize] = useState(50);
  const { isLoading, data, error } = useQuery({
    queryKey: ["parkAccessStatus"],
    queryFn: fetchParkAccessStatus,
    staleTime: STALE_TIME_MILLISECONDS,
  });

  // Re-throw fetch errors so the route error page shows them
  if (error) {
    throw new Error("Could not load park access status", { cause: error });
  }

  const title = "Park Access Status";
  const exportFilename = `${title.toLowerCase().replaceAll(" ", "-")}-${format(
    new Date(),
    "yyyyMMdd",
  )}`;

  return (
    <PageLayout
      title="Park access status"
      className="park-access-status-page-wrap advisories-styles"
    >
      <div id="park-status-container" className="container-fluid">
        {isLoading && (
          <div className="page-loader">
            <Loader page />
          </div>
        )}
        {!isLoading && (
          <DataTable
            key={data.length}
            hover
            filtering
            search
            exportMenu={[
              {
                label: "Export CSV",
                exportFunc: (cols, datas) =>
                  exportCsvFile(cols, datas, exportFilename),
              },
              {
                label: "Export PDF",
                exportFunc: (cols, datas) =>
                  exportPdf(cols, datas, title, exportFilename),
              },
            ]}
            pageSize={pageSize}
            pageSizeOptions={[25, 50, ALL_PAGE_SIZE]}
            onPageSizeChange={(next) => {
              setPageSize(next);
            }}
            columns={[
              {
                title: "ORCS",
                field: "orcs",
              },
              { title: "Protected Area Name", field: "protectedAreaName" },
              { title: "Type", field: "type" },
              { title: "Region", field: "regionsStr" },
              { title: "Section", field: "sectionsStr" },
              { title: "Management Area", field: "managementAreasStr" },
              { title: "Fire Centre", field: "fireCentresStr" },
              { title: "Fire Zone", field: "fireZonesStr" },
              {
                title: "Natural Resource District",
                field: "naturalResourceDistrictsStr",
              },
              { title: "Access Status", field: "accessStatus" },
              {
                title: "Access Details",
                field: "accessDetails",
                render: (rowData) => (
                  <Link
                    to={{
                      pathname: `/advisory-summary/${rowData.publicAdvisoryAuditId}`,
                      index: 1,
                    }}
                  >
                    {rowData.accessDetails}
                  </Link>
                ),
              },
              {
                title: "Access Status Effective Date",
                field: "accessStatusEffectiveDate",
              },
              { title: "Campfire Facility", field: "hasCampfiresFacility" },
              {
                title: "Reservations Affected",
                field: "isReservationsAffected",
              },
              {
                title: "Campfire Ban",
                field: "hasCampfireBan",
              },
              {
                title: "Campfire Ban Effective Date",
                field: "campfireBanEffectiveDate",
              },
            ]}
            data={data}
          />
        )}
      </div>
    </PageLayout>
  );
}

ParkAccessStatus.propTypes = {};

ParkAccessStatus.defaultProps = {};
