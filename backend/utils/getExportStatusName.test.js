import { describe, it, expect } from "vitest";
import getExportStatusName from "./getExportStatusName.js";
import * as STATUS from "../constants/seasonStatus.js";

describe("getExportStatusName", () => {
  it("uses the frontend label for each status in the xlsx export", () => {
    expect(getExportStatusName(STATUS.REQUESTED, "xlsx")).toBe(
      "Requested by HQ",
    );
    expect(getExportStatusName(STATUS.PENDING_REVIEW, "xlsx")).toBe(
      "Pending HQ review",
    );
    expect(getExportStatusName(STATUS.APPROVED, "xlsx")).toBe("Approved");
    expect(getExportStatusName(STATUS.PUBLISHED, "xlsx")).toBe("Published");
    expect(getExportStatusName(STATUS.NOT_PROVIDED, "xlsx")).toBe(
      "Not provided",
    );
  });

  it("keeps the database value in the CSV export", () => {
    expect(getExportStatusName(STATUS.PENDING_REVIEW, "csv")).toBe(
      "pending review",
    );
  });

  it("falls back to the database value for an unmapped status", () => {
    expect(getExportStatusName("unknown status", "xlsx")).toBe(
      "unknown status",
    );
  });
});
