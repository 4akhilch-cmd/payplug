// Prints a short PASS/FAIL summary of the last test + coverage run, so an
// AI agent reads ~10 lines instead of full logs.
import { existsSync, readFileSync } from 'node:fs';

const cov = 'coverage/coverage-summary.json';
if (existsSync(cov)) {
  const total = JSON.parse(readFileSync(cov, 'utf8')).total;
  for (const k of ['statements', 'branches', 'functions', 'lines']) {
    console.log(`coverage ${k}: ${String(total[k].pct)}%`);
  }
} else {
  console.log('coverage: no report (run npm run test:coverage)');
}
