// This script recalculates derived Feature winter fee dates for an operating year,
// so Strapi changes (e.g. a Feature's winter fee dates turned off) clear stale
// dates.
// Run it after create-winter-seasons, which provides the Park winter season IDs.

import propagateWinterFeeDates, {
  clearWinterFeeDatesForUnflaggedParks,
} from "../../utils/propagateWinterFeeDates.js";

/**
 * Recalculates derived Feature winter fee dates for one operating year.
 * Propagates the winter season of each Park with winter fee dates enabled to
 * its Features, then clears derived dates left on Features of Parks with
 * winter fee dates disabled.
 * @param {number} operatingYear Winter operating year to recalculate
 * @param {number[]} parkWinterSeasonIds Park winter season IDs for the year, from createWinterSeasons
 * @param {Transaction} [transaction] Optional Sequelize transaction
 * @returns {Promise<void>} Resolves when all Features have been recalculated
 */
export default async function recalculateWinterFeeDates(
  operatingYear,
  parkWinterSeasonIds,
  transaction = null,
) {
  for (const parkWinterSeasonId of parkWinterSeasonIds) {
    await propagateWinterFeeDates(parkWinterSeasonId, transaction);
  }

  // Parks with winter fee dates disabled aren't propagated above, so clear
  // their Features' derived dates directly.
  const clearedCount = await clearWinterFeeDatesForUnflaggedParks(
    operatingYear,
    transaction,
  );

  console.log(
    `Winter fee propagation for ${operatingYear}: ${parkWinterSeasonIds.length} park seasons, ${clearedCount} stale dates cleared for parks with winter fee dates disabled`,
  );
}
