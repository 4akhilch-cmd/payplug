/**
 * @file Verifies Razorpay test keys (rzp_test_* only) by creating and reading back
 * one ₹20 order, plus an optional idempotent double-refund check.
 * Usage:
 *   npm run razorpay:check
 *   npm run razorpay:check -- --payment pay_test_xxx --refund-paise 400
 */
import { parseRazorpayCheckArgs, runRazorpayCheck } from '../src/lib/razorpay-check';

async function main(): Promise<void> {
  const args = parseRazorpayCheckArgs(process.argv.slice(2));
  const result = await runRazorpayCheck({
    keyId: process.env['RAZORPAY_KEY_ID'],
    keySecret: process.env['RAZORPAY_KEY_SECRET'],
    ...args,
    fetchFn: fetch,
  });
  process.stdout.write(`${result.summary}\n`);
  if (!result.ok) process.exitCode = 1;
}

void main();
