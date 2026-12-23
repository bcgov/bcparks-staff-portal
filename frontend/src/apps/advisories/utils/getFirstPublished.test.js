import { describe, it, expect } from "vitest";
import getFirstPublished from "./getFirstPublished.js";

describe("getFirstPublished", () => {
  it("returns null when there are no revisions", () => {
    expect(getFirstPublished([])).toBeNull();
    expect(getFirstPublished(null)).toBeNull();
  });

  it("ignores a scheduled revision that already has a publishedDate", () => {
    const revisions = [
      {
        advisoryStatus: { code: "SCH" },
        publishedDate: "2026-11-24T16:54:00.000Z",
        publishedByName: "Staff User",
      },
    ];

    expect(getFirstPublished(revisions)).toBeNull();
  });

  it("uses the system publish once a scheduled advisory goes live", () => {
    const revisions = [
      {
        advisoryStatus: { code: "SCH" },
        publishedDate: "2026-11-24T16:54:00.000Z",
        publishedByName: "Staff User",
      },
      {
        advisoryStatus: { code: "PUB" },
        publishedDate: "2026-11-25T08:00:00.000Z",
        publishedByName: "system",
      },
    ];

    expect(getFirstPublished(revisions)).toEqual({
      date: "2026-11-25T08:00:00.000Z",
      actorName: "system",
    });
  });

  it("returns the earliest publish across revisions", () => {
    const revisions = [
      {
        advisoryStatus: { code: "PUB" },
        publishedDate: "2026-11-20T10:00:00.000Z",
        publishedByName: "Second User",
      },
      {
        advisoryStatus: { code: "PUB" },
        publishedDate: "2026-11-10T10:00:00.000Z",
        publishedByName: "First User",
      },
    ];

    expect(getFirstPublished(revisions)).toEqual({
      date: "2026-11-10T10:00:00.000Z",
      actorName: "First User",
    });
  });

  it("counts an expired revision that kept its publish info", () => {
    const revisions = [
      {
        advisoryStatus: { code: "UNP" },
        publishedDate: "2026-11-10T10:00:00.000Z",
        publishedByName: "First User",
      },
    ];

    expect(getFirstPublished(revisions)).toEqual({
      date: "2026-11-10T10:00:00.000Z",
      actorName: "First User",
    });
  });

  it("falls back to the modified info for a published revision", () => {
    const revisions = [
      {
        advisoryStatus: { code: "PUB" },
        modifiedDate: "2026-11-10T10:00:00.000Z",
        modifiedByName: "Editor",
      },
    ];

    expect(getFirstPublished(revisions)).toEqual({
      date: "2026-11-10T10:00:00.000Z",
      actorName: "Editor",
    });
  });
});
