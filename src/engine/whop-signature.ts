import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Anyone can send a message to a public address, so Whop signs each one with a secret that only
 * you and Whop know. A message with a wrong signature is refused.
 *
 * Whop follows the Standard Webhooks rules: https://docs.whop.com/developer/guides/webhooks
 *   signed text   <webhook-id>.<webhook-timestamp>.<body>
 *   method        HMAC-SHA256, written as base64 after "v1,"
 */

/** Messages older than this are refused, so a copied message can't be sent again later. */
const MAX_AGE_SECONDS = 5 * 60;

export interface WhopHeaders {
  id: string | null;
  timestamp: string | null;
  signature: string | null;
}

/** Calculates the signature that a genuine message must have. */
function calculateSignature(secret: string, id: string, timestamp: string, body: string): Buffer {
  return createHmac('sha256', secret).update(`${id}.${timestamp}.${body}`).digest();
}

/** Signs a message the way Whop does. Only the example and the tests need this. */
export function signWhopMessage(input: { secret: string; id: string; body: string; now: Date }): Record<string, string> {
  const timestamp = String(Math.floor(input.now.getTime() / 1000));
  const signature = calculateSignature(input.secret, input.id, timestamp, input.body).toString('base64');
  return { 'webhook-id': input.id, 'webhook-timestamp': timestamp, 'webhook-signature': `v1,${signature}` };
}

/**
 * True only when the message really comes from Whop and is recent.
 * `body` must be the exact text that arrived: parsing it first changes it, and then no signature matches.
 */
export function isGenuineWhopMessage(input: { secret: string; headers: WhopHeaders; body: string; now: Date }): boolean {
  const { id, timestamp, signature } = input.headers;
  if (!id || !timestamp || !signature || !/^\d{1,12}$/.test(timestamp)) return false;
  if (Math.abs(input.now.getTime() / 1000 - Number(timestamp)) > MAX_AGE_SECONDS) return false;

  const expected = calculateSignature(input.secret, id, timestamp, input.body);
  // Whop may send several signatures with spaces between them, for example while you change the secret.
  return signature.split(' ').some((part) => {
    const [version, value] = part.split(',', 2);
    if (version !== 'v1' || !value) return false;
    const received = Buffer.from(value, 'base64');
    // timingSafeEqual always takes the same time, so an attacker learns nothing from how fast we answer.
    return received.length === expected.length && timingSafeEqual(received, expected);
  });
}
