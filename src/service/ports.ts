/**
 * @module service/ports
 * What the business logic needs from the outside world. The same logic runs on
 * the server (Upstash + Razorpay) and inside the browser demo (memory + sandbox).
 */
import type { SilenceLimits } from '../core/session';

/** Key-value storage with the few atomic operations PayPlug needs. */
export interface Store {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  /** Stores the value only when the key is free; returns whether it did. */
  setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  remove(key: string): Promise<void>;
  append(key: string, value: string): Promise<number>;
  list(key: string): Promise<string[]>;
  /** Returns the last item of a list, or `null` when empty. */
  last(key: string): Promise<string | null>;
}

/** Which payment provider is behind the gateway. */
export type GatewayName = 'razorpay' | 'sandbox';

/** Proof handed back by the checkout after a payment. */
export interface PaymentProof {
  readonly orderId: string;
  readonly paymentId: string;
  readonly signature: string;
}

/** A refund the gateway must carry out at most once per `idempotencyKey`. */
export interface RefundRequest {
  readonly paymentId: string;
  readonly amountPaise: number;
  readonly idempotencyKey: string;
}

/** A UPI payment provider. */
export interface PaymentGateway {
  readonly name: GatewayName;
  /** Public key id the browser checkout needs, when the provider has one. */
  readonly publicKeyId: string | null;
  createOrder(amountPaise: number, receipt: string): Promise<string>;
  verifyPayment(proof: PaymentProof): Promise<boolean>;
  verifyWebhook(rawBody: string, signature: string): Promise<boolean>;
  refund(request: RefundRequest): Promise<string>;
  /** Pays an order without real money. Only the sandbox offers this. */
  simulatePayment?(orderId: string): Promise<PaymentProof>;
}

/** Everything the service functions depend on. */
export interface ServiceDeps {
  readonly store: Store;
  readonly gateway: PaymentGateway;
  readonly now: () => number;
  readonly newId: () => string;
  readonly deviceKey: string;
  readonly silence: SilenceLimits;
}

/** A request the service refuses, with the HTTP status that fits. */
export class ServiceError extends Error {
  /** HTTP status for the API layer. */
  readonly status: number;

  /** Creates a refusal with a message that is safe to show. */
  constructor(status: number, message: string) {
    super(message);
    this.name = 'ServiceError';
    this.status = status;
  }
}
