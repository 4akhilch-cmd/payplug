/**
 * @module lib/checkout
 * Takes the payment: Razorpay's own checkout when the server uses Razorpay,
 * otherwise a simulated payment.
 */
import { APP } from '../config';
import type { Backend } from '../service/backend';
import type { OrderView } from '../service/payments';
import type { PaymentProof } from '../service/ports';

const CHECKOUT_URL = 'https://checkout.razorpay.com/v1/checkout.js';

/** Fields Razorpay returns after a successful payment. */
interface RazorpayResult {
  readonly razorpay_payment_id: string;
  readonly razorpay_signature: string;
}

/** The part of Razorpay's constructor options this app uses. */
interface RazorpayCheckoutOptions {
  readonly key: string | null;
  readonly order_id: string;
  readonly name: string;
  readonly handler: (result: RazorpayResult) => void;
  readonly modal: { readonly ondismiss: () => void };
}

type RazorpayConstructor = new (options: RazorpayCheckoutOptions) => { open(): void };

/** Loads Razorpay's script the first time it is needed. */
function loadRazorpay(): Promise<RazorpayConstructor> {
  const scope = window as unknown as { Razorpay?: RazorpayConstructor };
  if (scope.Razorpay) return Promise.resolve(scope.Razorpay);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const fail = (): void => {
      reject(new Error('Razorpay Checkout could not load.'));
    };
    script.src = CHECKOUT_URL;
    script.onload = () => {
      if (scope.Razorpay) resolve(scope.Razorpay);
      else fail();
    };
    script.onerror = fail;
    document.head.append(script);
  });
}

/** Opens Razorpay Checkout and waits for the signed result. */
async function payWithRazorpay(order: OrderView): Promise<PaymentProof> {
  const Razorpay = await loadRazorpay();
  return new Promise((resolve, reject) => {
    new Razorpay({
      key: order.keyId,
      order_id: order.orderId,
      name: APP.name,
      handler: (result) => {
        resolve({
          orderId: order.orderId,
          paymentId: result.razorpay_payment_id,
          signature: result.razorpay_signature,
        });
      },
      modal: {
        ondismiss: () => {
          reject(new Error('Payment was cancelled.'));
        },
      },
    }).open();
  });
}

/** Collects the payment for an order. */
export function collectPayment(backend: Backend, order: OrderView): Promise<PaymentProof> {
  return order.gateway === 'razorpay'
    ? payWithRazorpay(order)
    : backend.simulatePayment(order.orderId);
}
