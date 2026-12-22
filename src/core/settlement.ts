/**
 * @module core/settlement
 * The money rule: the owner keeps only the share of the wash that was
 * delivered, and the resident gets the rest back.
 */
import { MONEY } from '../config';

/** What was paid for and what was proven to run. */
export interface SettlementInput {
  readonly paidPaise: number;
  readonly boughtMinutes: number;
  readonly deliveredMinutes: number;
}

/** How the payment is split. */
export interface Settlement {
  readonly keptPaise: number;
  readonly refundPaise: number;
}

/**
 * Splits a payment by delivered share. Part-paise go to the resident. A refund
 * under the gateway minimum can't be sent, so the owner keeps that remainder.
 */
export function settle(input: SettlementInput): Settlement {
  const { paidPaise, boughtMinutes } = input;
  const delivered = Math.min(Math.max(input.deliveredMinutes, 0), boughtMinutes);
  const earned = Math.floor((paidPaise * delivered) / boughtMinutes);
  const refund = paidPaise - earned;
  const refundPaise = refund < MONEY.minRefundPaise ? 0 : refund;
  return { keptPaise: paidPaise - refundPaise, refundPaise };
}

/** Formats paise as rupees, for example `₹4.00`. */
export function formatRupees(paise: number): string {
  return `₹${(paise / 100).toFixed(2)}`;
}
