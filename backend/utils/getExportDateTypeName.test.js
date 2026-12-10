import { describe, it, expect } from "vitest";
import getExportDateTypeName from "./getExportDateTypeName.js";
import * as DATE_TYPE from "../constants/dateType.js";

describe("getExportDateTypeName", () => {
  it("maps the Operation date type by dateTypeNumber", () => {
    expect(
      getExportDateTypeName({
        dateTypeNumber: DATE_TYPE.OPERATION,
        name: "Operation",
      }),
    ).toBe("Operation");
  });

  it("maps the gate date type by dateTypeNumber", () => {
    expect(
      getExportDateTypeName({
        dateTypeNumber: DATE_TYPE.PARK_GATE_OPEN,
        name: "Gate",
      }),
    ).toBe("Gate open");
  });

  it("uses dateTypeNumber even if the name changes", () => {
    expect(
      getExportDateTypeName({
        dateTypeNumber: DATE_TYPE.PARK_GATE_OPEN,
        name: "Park gate open",
      }),
    ).toBe("Gate open");
  });

  it("falls back to the name for an unmapped date type", () => {
    expect(
      getExportDateTypeName({
        dateTypeNumber: DATE_TYPE.TIER_1,
        name: "Tier 1",
      }),
    ).toBe("Tier 1");
  });
});
