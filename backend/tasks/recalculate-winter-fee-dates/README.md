# recalculate-winter-fee-dates.js

This script recalculates derived Feature winter fee dates for an operating year. It runs in the [cron job](../../cron/README.md) right after [create-winter-seasons](../create-winter-seasons/README.md), which provides the Park winter season IDs.

## What does the script do?

1. **Propagates flagged Parks:**
   - Runs `propagateWinterFeeDates` (`utils/propagateWinterFeeDates.js`) for each Park winter season from `create-winter-seasons`.
   - Derived dates that no longer apply (Feature winter fee flag off, inactive Feature, Park winter dates not approved) are cleared.

2. **Clears unflagged Parks:**
   - Runs `clearWinterFeeDatesForUnflaggedParks` to clear derived dates on Features of Parks whose `hasWinterFeeDates` flag is off.
   - The Parks' own winter fee dates and seasons are left untouched.

## How to run

There's no standalone entry point. It needs the Park winter season IDs from `create-winter-seasons`, so it runs as part of the cron job:

```sh
npm run cron-task
```

## Output

```
Winter fee propagation for 2027: 12 park seasons, 3 stale dates cleared for unflagged parks
```
