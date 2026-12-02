# recalculate-winter-fee-dates.js

This script recalculates derived Feature winter fee dates for an operating year. It runs in the [cron task](../../cron/README.md) right after [create-winter-seasons](../create-winter-seasons/README.md), which provides the Park winter season IDs.

## What does the script do?

1. **Propagates Parks with winter fee dates enabled:**
   - Runs `propagateWinterFeeDates` (`utils/propagateWinterFeeDates.js`) for each Park winter season from `create-winter-seasons`.
   - Derived dates that no longer apply (Feature winter fee dates disabled, inactive Feature, Park winter dates not approved) are cleared.

2. **Clears Parks with winter fee dates disabled:**
   - Runs `clearWinterFeeDatesForUnflaggedParks` to clear derived dates on Features of Parks with winter fee dates disabled (`hasWinterFeeDates = false`).
   - The Parks' own winter fee dates and seasons are left untouched.

## How to run

There's no standalone entry point. It needs the Park winter season IDs from `create-winter-seasons`, so it runs as part of the cron task:

```sh
npm run cron-task
```

## Output

```
Winter fee propagation for 2027: 12 park seasons, 3 stale dates cleared for parks with winter fee dates disabled
```
