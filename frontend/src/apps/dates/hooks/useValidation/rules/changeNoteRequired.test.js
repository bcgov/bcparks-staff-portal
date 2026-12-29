import { describe, expect, it, vi } from "vitest";
import * as STATUS from "@/constants/seasonStatus.js";
import changeNoteRequired from "./changeNoteRequired.js";

/**
 * Runs the rule for a season and returns the errors it added.
 * @param {Object} current Current season data (status and isPublished)
 * @param {Object} [contextValues] Validation context values to override
 * @returns {Array<Array>} Arguments of each addError call
 */
function runRule(current, contextValues = {}) {
  const context = {
    elements: { INTERNAL_NOTES: "internal-notes" },
    notes: "",
    onlyReadyToPublishChanged: false,
    addError: vi.fn(),
    ...contextValues,
  };

  changeNoteRequired({ current }, context);

  return context.addError.mock.calls;
}

describe("changeNoteRequired", () => {
  it.each([
    ["approved", { status: STATUS.APPROVED.value, isPublished: false }],
    // Published seasons keep the "approved" status
    ["published", { status: STATUS.APPROVED.value, isPublished: true }],
  ])("requires a note when editing %s dates", (_label, current) => {
    expect(runRule(current)).toEqual([["internal-notes", expect.any(String)]]);
  });

  it.each([STATUS.REQUESTED.value, STATUS.PENDING_REVIEW.value])(
    "doesn't require a note for %s seasons",
    (status) => {
      expect(runRule({ status, isPublished: false })).toEqual([]);
    },
  );

  it("doesn't require a note when a note is given or only Ready to publish changed", () => {
    const published = { status: STATUS.APPROVED.value, isPublished: true };

    expect(runRule(published, { notes: "Moved the opening date" })).toEqual([]);
    expect(runRule(published, { onlyReadyToPublishChanged: true })).toEqual([]);
  });
});
