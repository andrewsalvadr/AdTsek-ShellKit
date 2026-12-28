/**
 * One customer, from the ad to the report. Run it with: npm run example
 *
 * It uses the real code with made-up data. It needs no accounts and no internet: the data stays in
 * memory and the messages are printed here instead of going to Slack.
 */
import { createConsoleMessenger } from '../src/adapters/console-messenger.ts';
import { createMemoryStore } from '../src/adapters/memory-store.ts';
import type { SpendSource } from '../src/adapters/types.ts';
import { createApp } from '../src/app.ts';
import { signWhopMessage } from '../src/engine/whop-signature.ts';

// Not real secrets. Real ones belong in .env, which Git ignores.
const EXAMPLE_SECRET = 'example-only-secret-for-the-quick-start';
const EXAMPLE_WHOP_SECRET = 'ws_example_only';

const CAMPAIGN_ID = '120001';
const AD_ID = '120002';

/** Pretends to be Meta: one ad that cost $20 on the last day. */
const exampleSpend: SpendSource = {
  async fetchSpend(_firstDay, lastDay) {
    return [
      {
        campaignId: CAMPAIGN_ID,
        campaignName: 'Barista class',
        adId: AD_ID,
        adName: 'Barista class, 20% off',
        day: lastDay,
        spendCents: 2000,
        currency: 'USD',
      },
    ];
  },
};

let clock = new Date('2027-01-14T10:00:00Z');

const app = createApp({
  config: {
    ADTSEK_SECRET: EXAMPLE_SECRET,
    WHOP_WEBHOOK_SECRET: EXAMPLE_WHOP_SECRET,
    ATTRIBUTION_DAYS: 30,
    BUSINESS_NAME: 'Corner Cup Coffee',
    CURRENCY: 'USD',
    TIME_ZONE: 'UTC',
    EMAIL_FROM: 'AdTsek <reports@example.com>',
    EMAIL_TO: null,
  },
  store: createMemoryStore(),
  messenger: createConsoleMessenger(),
  spendSource: exampleSpend,
  now: () => clock,
});

/** Calls a private address of the app, the way n8n or your website does. */
async function call(method: string, path: string, body?: unknown): Promise<Record<string, unknown>> {
  const response = await app(
    new Request(`http://localhost${path}`, {
      method,
      headers: { 'x-adtsek-secret': EXAMPLE_SECRET },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }),
  );
  return (await response.json()) as Record<string, unknown>;
}

/** Sends a signed payment, the way Whop does. */
async function sendPayment(body: string): Promise<unknown> {
  const headers = signWhopMessage({ secret: EXAMPLE_WHOP_SECRET, id: 'msg_example', body, now: clock });
  const response = await app(new Request('http://localhost/webhooks/whop', { method: 'POST', headers, body }));
  return response.json();
}

console.log('1. In the morning, n8n asks the app to copy what the ads cost');
console.log(await call('POST', '/spend/sync'));

console.log('\n2. Someone clicks the ad and lands on the website. They get a lead ID');
const lead = await call('POST', '/leads', { url: `https://example.com/?utm_campaign=${CAMPAIGN_ID}&utm_content=${AD_ID}` });
console.log(lead);

console.log('\n3. They pay $60. The checkout carries their lead ID, and the team gets this message:\n');
const payment = JSON.stringify({
  id: 'msg_example',
  type: 'payment.succeeded',
  data: { id: 'pay_example', total: 60, currency: 'usd', created_at: clock.toISOString(), metadata: { lead_id: lead.leadId } },
});
await sendPayment(payment);

console.log('\n4. Whop sends the same payment again. It is not counted twice');
console.log(await sendPayment(payment));

console.log('\n5. The next morning, n8n asks for the report and delivers it:\n');
clock = new Date('2027-01-15T08:00:00Z');
const report = await call('GET', '/report?days=7');
console.log(report.slack);
