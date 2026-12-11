import { describe, it, expect } from "vitest";
import getFrontendStatusLabel from "./getFrontendStatusLabel.js";
import * as STATUS from "../constants/seasonStatus.js";

describe("getFrontendStatusLabel", () => {
  it("returns the frontend label for each status", () => {
    expect(getFrontendStatusLabel(STATUS.REQUESTED)).toBe("Requested by HQ");
    expect(getFrontendStatusLabel(STATUS.PENDING_REVIEW)).toBe(
      "Pending HQ review",
    );
    expect(getFrontendStatusLabel(STATUS.APPROVED)).toBe("Approved");
    expect(getFrontendStatusLabel(STATUS.PUBLISHED)).toBe("Published");
    expect(getFrontendStatusLabel(STATUS.NOT_PROVIDED)).toBe("Not provided");
  });

  it("falls back to the database value for an unmapped status", () => {
    expect(getFrontendStatusLabel("unknown status")).toBe("unknown status");
  });
});
