/**
 * Finds the first time an advisory/closure was published, from its revision history.
 * Mirrors the publish date/actor fallbacks used by AdvisoryHistory.
 * @param {Array<Object>} revisions Advisory audit records from the history endpoint
 * @returns {{date: string, actorName: string}|null} The earliest publish event, or null if never published
 */
export default function getFirstPublished(revisions) {
  const publications = (revisions ?? [])
    .filter((revision) => {
      const status = revision.advisoryStatus?.code;

      // Don't rely on publishedDate alone: a scheduled (SCH) revision can have one
      // before it goes live. An expired (UNP) revision keeps its publish info.
      return status === "PUB" || (status === "UNP" && !!revision.publishedDate);
    })
    .map((revision) => ({
      date: revision.publishedDate || revision.modifiedDate,
      actorName: revision.publishedByName || revision.modifiedByName || "",
    }))
    .filter((publication) => publication.date);

  if (publications.length === 0) return null;

  return publications.reduce((earliest, publication) =>
    new Date(publication.date) < new Date(earliest.date)
      ? publication
      : earliest,
  );
}
