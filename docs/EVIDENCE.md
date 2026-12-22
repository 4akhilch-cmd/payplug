# Evidence: Replaying a Real Delhi Washing Machine

**Question:** Do PayPlug's `WASHER-01` metering rules (`0.5 A` running threshold, `12 min` single quiet-gap limit, `16 min` total quiet-gap limit) work on real recorded washing-machine current?

Measured **23 Dec 2026** by running the exact server metering code (`src/core/session.ts`) over `tests/fixtures/iawe-washer-minutes.csv` (602 per-minute RMS current rows from the iAWE dataset, one Delhi home, channel 6 "washing machine", 10 Jun – 4 Aug 2013; Batra, Gulati, Singh, Srivastava, DOI `10.5281/zenodo.24361973`, CC BY 4.0):

```bash
npm run replay -- --file tests/fixtures/iawe-washer-minutes.csv
```

## The 3 stretches that ended early (first)

Three of the 24 running stretches were ended early by our 12-minute quiet-gap limit:

| Stretch | Start (UTC)          | Length | Longest quiet gap | Minutes counted | Outcome     |
| ------: | -------------------- | -----: | ----------------: | --------------: | ----------- |
|     #15 | 2013-07-17T04:24:00Z | 21 min |        **13 min** |           1 min | Ended early |
|     #18 | 2013-07-25T02:01:00Z | 52 min |        **17 min** |          29 min | Ended early |
|     #19 | 2013-07-28T01:27:00Z | 53 min |        **20 min** |          24 min | Ended early |

We call these **ended early** rather than "wrongly cut" because the meter log does not record whether those 13, 17, and 20-minute quiet gaps were soaking, someone pausing or stopping the machine, or a meter dropout. We deliberately did **not** raise the 12-minute limit to make these 3 pass (see `docs/DECISIONS.md`).

## Summary across all 24 stretches

| Metric                                   | Result                                                 |
| ---------------------------------------- | ------------------------------------------------------ |
| Stretches read (split at ≥ 30 min quiet) | **24**                                                 |
| Counted right through                    | **21 of 24** (longest quiet gap in these: **4 min**)   |
| Ended early (> 12 min quiet gap)         | **3 of 24** (gaps of 13, 17, and 20 min)               |
| Active-minute current (median)           | **0.86 A**                                             |
| Active-minute current (95% above)        | **0.63 A** (PayPlug `WASHER-01` threshold: **0.50 A**) |

## Finding on short stretches

Most recorded stretches lasted between 12 and 35 minutes (and some lasted 1 to 6 minutes), shorter than the demo's 40-minute default. Under PayPlug's "pay for minutes" model, a wash that finishes normally before the paid time gets a partial refund for unused minutes today. Owners must set each machine's `minutes` to its real programme length (see `docs/SETUP.md`).

## Limits of this check

- **Not proven full washes:** stretches were split wherever the washer was quiet for 30 minutes or more; some short stretches (1–6 min) may be partial rinses, spins, or user interruptions.
- **Missing quiet rows:** the original meter stored no rows while the washer was quiet. Missing seconds up to one hour were filled with `0 A`, so a meter dropout looks identical to a quiet pause.
- **One home, one machine, 2013:** this is a single Delhi home from 2013, not a hostel trial and not a test of PayPlug's ACS712 sensor, relay, or ESP32 box.
