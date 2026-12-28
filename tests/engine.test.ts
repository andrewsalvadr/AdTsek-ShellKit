import assert from 'node:assert/strict';
import { test } from 'node:test';

import { matchPaymentToAd, readLeadId } from '../src/engine/attribution.ts';
import { addDays, lastFullDays } from '../src/engine/dates.ts';
import { LEAD_ID_PATTERN, newLeadId, readAdTags } from '../src/engine/leads.ts';
import { escapeForSlack, writeSaleMessage } from '../src/engine/messages.ts';
import { calculateMetrics, formatRoas } from '../src/engine/metrics.ts';
import { formatMoney, toCents } from '../src/engine/money.ts';
import { isGenuineWhopMessage, signWhopMessage } from '../src/engine/whop-signature.ts';
import { readWhopEvent } from '../src/engine/whop-events.ts';

test('money: whole cents, without drifting', () => {
  assert.equal(toCents('57.14'), 5714);
  assert.equal(toCents(0.1) + toCents(0.2), 30);
  assert.throws(() => toCents('abc'));
  assert.throws(() => toCents(-1));
  assert.equal(formatMoney(6000, 'USD'), '$60');
  assert.equal(formatMoney(123456, 'USD'), '$1,234.56');
});

test('dates: full days on the clock of the business', () => {
  // 20:00 in London is already the next day in Manila.
  const now = new Date('2027-01-01T20:00:00Z');
  assert.deepEqual(lastFullDays(now, 7, 'UTC'), { firstDay: '2026-12-25', lastDay: '2026-12-31' });
  assert.deepEqual(lastFullDays(now, 1, 'Asia/Manila'), { firstDay: '2027-01-01', lastDay: '2027-01-01' });
  assert.equal(addDays('2028-02-28', 1), '2028-02-29');
});

test('leads: IDs have the right shape and ad tags must look like Meta IDs', () => {
  for (let i = 0; i < 100; i++) assert.match(newLeadId(), LEAD_ID_PATTERN);
  assert.deepEqual(readAdTags('https://example.com/?utm_campaign=120001&utm_content=120002'), { campaignId: '120001', adId: '120002' });
  assert.deepEqual(readAdTags('https://example.com/?utm_campaign=summer&utm_content=120002'), { campaignId: null, adId: null });
  assert.deepEqual(readAdTags('https://example.com/'), { campaignId: null, adId: null });
});

test('attribution: only a lead ID from an ad, within the time limit, counts', () => {
  const lead = { id: 'LEAD-ABC234', campaignId: '120001', adId: '120002', createdAt: '2027-01-01T00:00:00Z' };
  const match = (changes: object) =>
    matchPaymentToAd({ leadId: lead.id, lead, paidAt: '2027-01-31T00:00:00Z', maxDays: 30, ...changes }).reason;

  assert.equal(match({}), 'matched');
  assert.equal(match({ paidAt: '2027-01-31T00:00:01Z' }), 'outside_time_limit');
  assert.equal(match({ paidAt: '2026-12-31T23:59:59Z' }), 'outside_time_limit');
  assert.equal(match({ lead: null }), 'unknown_lead');
  assert.equal(match({ lead: { ...lead, adId: null } }), 'lead_has_no_ad');
  assert.equal(match({ leadId: null }), 'no_lead_id');
  assert.equal(readLeadId({ lead_id: 'LEAD-ABC234' }), 'LEAD-ABC234');
  assert.equal(readLeadId({ lead_id: 'someone@example.com' }), null);
});

test('metrics: totals, refunds and an ad that sells without spend', () => {
  const metrics = calculateMetrics(
    [{ adId: '1', adName: 'Coffee', day: '2027-01-14', spendCents: 10000, currency: 'USD' }],
    [
      { adId: '1', amountCents: 30000, refundedCents: 5000, currency: 'USD', paidAt: '' },
      { adId: '2', amountCents: 1000, refundedCents: 0, currency: 'USD', paidAt: '' },
      { adId: null, amountCents: 2000, refundedCents: 0, currency: 'USD', paidAt: '' },
    ],
  );
  assert.equal(metrics.roas, 3.1);
  assert.equal(metrics.otherSalesCents, 2000);
  assert.equal(metrics.keptCents, 28000);
  assert.deepEqual(metrics.ads.map((ad) => [ad.name, ad.roas]), [['Coffee', 3], ['Ad 2', null]]);
  assert.deepEqual([formatRoas(3), formatRoas(7 / 3), formatRoas(null)], ['3.0x', '2.33x', 'not available']);
});

test('messages: an ad name cannot notify a whole Slack channel', () => {
  assert.equal(escapeForSlack('<!channel> A & B'), '&lt;!channel&gt; A &amp; B');
  const attribution = { reason: 'matched', leadId: 'LEAD-ABC234', adId: '120002' } as const;
  assert.match(writeSaleMessage({ amountCents: 6000, currency: 'USD', attribution, adName: null }), /number 120002/);
});

test('signature: only a recent, unchanged message with the right secret is genuine', () => {
  const now = new Date('2027-01-15T10:00:00Z');
  const signed = signWhopMessage({ secret: 'ws_right', id: 'msg_1', body: '{"a":1}', now });
  const check = (changes: { secret?: string; body?: string; now?: Date; signature?: string | null }) =>
    isGenuineWhopMessage({
      secret: changes.secret ?? 'ws_right',
      body: changes.body ?? '{"a":1}',
      now: changes.now ?? now,
      headers: {
        id: 'msg_1',
        timestamp: signed['webhook-timestamp']!,
        signature: changes.signature === undefined ? signed['webhook-signature']! : changes.signature,
      },
    });

  assert.equal(check({}), true);
  assert.equal(check({ signature: `v1,b2xk ${signed['webhook-signature']}` }), true, 'one of several signatures is enough');
  assert.equal(check({ secret: 'ws_wrong' }), false);
  assert.equal(check({ body: '{"a":2}' }), false);
  assert.equal(check({ signature: null }), false);
  assert.equal(check({ now: new Date('2027-01-15T10:05:01Z') }), false, 'too old');
});

test('Whop messages: problems are described, unknown types are not an error', () => {
  assert.equal(readWhopEvent('not json').kind, 'invalid');
  assert.equal(readWhopEvent('{"id":"1","type":"membership.activated","data":{}}').kind, 'not_used');
  const bad = readWhopEvent('{"id":"1","type":"payment.succeeded","data":{"id":"pay_1","total":-5}}');
  assert.ok(bad.kind === 'invalid' && bad.problem.startsWith('data.total'));
});
