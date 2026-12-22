/**
 * @module core/crypto
 * SHA-256 and HMAC helpers on Web Crypto, so the browser, the server and the
 * tests all run the same code. The ESP32 firmware mirrors them with mbedTLS.
 */

const encoder = new TextEncoder();

/** Lower-case hex of a byte buffer. */
function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** SHA-256 of a UTF-8 string as hex. */
export async function sha256Hex(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', encoder.encode(text)));
}

/** HMAC-SHA256 of a UTF-8 string as hex. */
export async function hmacHex(secret: string, text: string): Promise<string> {
  const algorithm = { name: 'HMAC', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), algorithm, false, [
    'sign',
  ]);
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
}

/** Compares two strings without leaking where they differ. */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i += 1) {
    difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return difference === 0;
}

/** Checks an HMAC-SHA256 hex signature. */
export async function verifyHmac(
  secret: string,
  text: string,
  signature: string,
): Promise<boolean> {
  return constantTimeEqual(await hmacHex(secret, text), signature);
}
