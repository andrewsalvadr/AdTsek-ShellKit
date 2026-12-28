import { createMemoryStore } from '../src/adapters/memory-store.ts';
import type { Messenger, SpendSource } from '../src/adapters/types.ts';
import { createApp } from '../src/app.ts';
import type { Message } from '../src/engine/messages.ts';
import { signWhopMessage } from '../src/engine/whop-signature.ts';

export const SECRET = 'test-only-secret-that-is-long-enough';
export const WHOP_SECRET = 'ws_test_only_secret';
export const NOW = new Date('2027-01-15T10:00:00Z');

/** An app with a memory store and a messenger that remembers what it was asked to send. */
export function startTestApp(options: { spendSource?: SpendSource; messenger?: Messenger; emailTo?: string; timeZone?: string } = {}) {
  const sent: Message[] = [];
  const store = createMemoryStore();
  const app = createApp({
    config: {
      ADTSEK_SECRET: SECRET,
      WHOP_WEBHOOK_SECRET: WHOP_SECRET,
      ATTRIBUTION_DAYS: 30,
      BUSINESS_NAME: 'Test shop',
      CURRENCY: 'USD',
      TIME_ZONE: options.timeZone ?? 'UTC',
      EMAIL_FROM: 'reports@example.com',
      EMAIL_TO: options.emailTo ?? null,
    },
    store,
    messenger: options.messenger ?? { sendSale: async (message) => void sent.push(message) },
    spendSource: options.spendSource ?? null,
    now: () => NOW,
  });

  /** Calls a private address with the secret. */
  async function call(method: string, path: string, body?: unknown) {
    const response = await app(
      new Request(`http://localhost${path}`, { method, headers: { 'x-adtsek-secret': SECRET }, ...(body ? { body: JSON.stringify(body) } : {}) }),
    );
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  }

  /** Sends a message with a correct Whop signature. */
  async function whop(type: string, data: object) {
    const body = JSON.stringify({ id: 'msg_1', type, data });
    const headers = signWhopMessage({ secret: WHOP_SECRET, id: 'msg_1', body, now: NOW });
    const response = await app(new Request('http://localhost/webhooks/whop', { method: 'POST', headers, body }));
    return { status: response.status, body: (await response.json()) as Record<string, any> };
  }

  return { app, store, sent, call, whop };
}

/** A payment the way Whop writes it. */
export function whopPayment(fields: Record<string, unknown> = {}) {
  return { id: 'pay_1', total: 60, currency: 'usd', paid_at: '2027-01-14T12:00:00Z', created_at: '2027-01-14T12:00:00Z', metadata: null, ...fields };
}
