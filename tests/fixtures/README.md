# Test Fixtures

## `iawe-washer-minutes.csv`

- **Source:** iAWE (Indian Ambient Water and Energy) dataset, one home in Delhi, channel 6 ("washing machine"), 10 Jun to 4 Aug 2013.
- **Authors:** Nipun Batra, Manoj Gulati, Amarjeet Singh, Mani B. Srivastava.
- **DOI:** `10.5281/zenodo.24361973` (https://doi.org/10.5281/zenodo.24361973)
- **Licence:** CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)
- **Changes made to the original data:** extracted channel 6 ("washing machine") only; filled missing quiet periods up to one hour with `0 A`; aggregated readings into 602 per-minute RMS current rows (`timestamp,amps`).

Re-run the replay against PayPlug's real metering code (`src/core/session.ts`):

```bash
npm run replay -- --file tests/fixtures/iawe-washer-minutes.csv
```
