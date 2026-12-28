import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NOW, startTestApp, whopPayment } from './helpers.ts';

const LANDING_URL = 'https://example.com/?utm_campaign=120001&utm_content=120002';

test('from the click to the report', async () => {
  const { call, whop, sent } = startTestApp({
    emailTo: 'team@example.com',
    spendSource: {
      fetchSpend: async (_first, lastDay) => [
        { campaignId: '120001', campaignName: 'C', adId: '120002', adName: 'Coffee', day: lastDay, spendCents: 2000, currency: 'USD' },
      ],
    },
  });
  await call('POST', '/spend/sync');
  const lead = await call('POST', '/leads', { url: LANDING_URL });
  assert.equal(lead.status, 201);

  const paid = await whop('payment.succeeded', whopPayment({ paid_at: NOW.toISOString(), metadata: { lead_id: lead.body.leadId } }));
  assert.deepEqual(paid, { status: 200, body: { result: 'saved', detail: 'matched' } });
  assert.match(sent[0]!.slack, /New sale: \$60\nFrom the ad: Coffee/);
  assert.equal(sent[0]!.email?.subject, 'New sale: $60');

  const report = await call('GET', '/report?days=7');
  assert.match(report.body.slack, /Test shop, 2027-01-08 to 2027-01-14\nAd spend: \$20/);
  assert.equal(report.body.metrics.payments, 0, "today isn't finished, so it isn't in the report yet");
});

test('the same payment twice is saved once and announced once', async () => {
  const { call, whop, sent } = startTestApp();
  await whop('payment.succeeded', whopPayment());
  const again = await whop('payment.succeeded', whopPayment());
  assert.deepEqual(again, { status: 200, body: { result: 'already_saved' } });
  assert.equal(sent.length, 1);
  assert.equal((await call('GET', '/report')).body.metrics.otherSalesCents, 6000);
});

test('refunds: only finished ones count, and one before its payment is tried again later', async () => {
  const { call, whop } = startTestApp();
  const refund = { id: 'ref_1', amount: 20, currency: 'usd', status: 'pending', created_at: '2027-01-14T13:00:00Z', payment: { id: 'pay_1' } };
  assert.equal((await whop('refund.created', refund)).status, 409);

  await whop('payment.succeeded', whopPayment());
  await whop('refund.created', refund);
  assert.equal((await call('GET', '/report')).body.metrics.refundsCents, 0);
  await whop('refund.updated', { ...refund, status: 'succeeded' });
  await whop('refund.created', refund);
  assert.equal((await call('GET', '/report')).body.metrics.refundsCents, 2000, 'a late "pending" message changes nothing');
});

test('a payment stays saved when the message cannot be sent', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { call, whop } = startTestApp({ messenger: { sendSale: () => Promise.reject(new Error('n8n is off')) } });
  assert.equal((await whop('payment.succeeded', whopPayment())).status, 200);
  assert.equal((await call('GET', '/report')).body.metrics.payments, 1);
});

test('the report uses the clock of the business and leaves out other currencies', async () => {
  const { call, whop } = startTestApp({ timeZone: 'Asia/Manila' });
  // 17:00 UTC on the 14th is already the 15th in Manila: today, so not in the report.
  await whop('payment.succeeded', whopPayment({ id: 'pay_today', paid_at: '2027-01-14T17:00:00Z' }));
  // 17:00 UTC on the 7th is the 8th in Manila: the first day of the report.
  await whop('payment.succeeded', whopPayment({ id: 'pay_first', paid_at: '2027-01-07T17:00:00Z' }));
  await whop('payment.succeeded', whopPayment({ id: 'pay_euro', currency: 'eur' }));
  const { body } = await call('GET', '/report?days=7');
  assert.equal(body.metrics.payments, 1);
  assert.match(body.slack, /Not counted: 1 payment/);
});

test('private addresses need the secret, and bad input is refused', async () => {
  const { app, call } = startTestApp();
  for (const [method, path] of [['POST', '/leads'], ['POST', '/spend/sync'], ['GET', '/report'], ['GET', '/anything']]) {
    const headers = { 'x-adtsek-secret': 'wrong' };
    assert.equal((await app(new Request(`http://localhost${path}`, { method, headers }))).status, 401);
    assert.equal((await app(new Request(`http://localhost${path}`, { method }))).status, 401);
  }
  assert.equal((await app(new Request('http://localhost/webhooks/whop', { method: 'POST', body: '{}' }))).status, 401);
  assert.equal((await call('POST', '/leads', { url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await call('GET', '/report?days=0')).status, 400);
  assert.equal((await call('GET', '/anything')).status, 404);
});

test('an error inside is logged, but its details are not shown to the caller', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const { call } = startTestApp({ spendSource: { fetchSpend: () => Promise.reject(new Error('private detail')) } });
  assert.deepEqual(await call('POST', '/spend/sync'), { status: 500, body: { result: 'failed' } });
  assert.equal(log.mock.callCount(), 1);
});

test('ad spend in another currency is refused', async (t) => {
  t.mock.method(console, 'error', () => {});
  const row = { campaignId: '1', campaignName: 'C', adId: '2', adName: 'A', day: '2027-01-14', spendCents: 1, currency: 'PHP' };
  const { call, store } = startTestApp({ spendSource: { fetchSpend: async () => [row] } });
  assert.equal((await call('POST', '/spend/sync')).status, 500);
  assert.deepEqual(await store.listSpend('2027-01-01', '2027-01-31'), []);
});
