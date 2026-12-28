import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createMemoryStore } from '../src/adapters/memory-store.ts';
import { createSupabaseStore } from '../src/adapters/supabase-store.ts';
import type { Store } from '../src/adapters/types.ts';
import { newLeadId } from '../src/engine/leads.ts';

/**
 * Every store must pass the same checks. The Supabase one runs only when you give it a test database,
 * because it writes rows. Never use your real one:
 *   TEST_SUPABASE_URL=... TEST_SUPABASE_KEY=... npm test
 */
const { TEST_SUPABASE_URL, TEST_SUPABASE_KEY } = process.env;
const stores: [string, Store | null][] = [
  ['memory', createMemoryStore()],
  ['Supabase', TEST_SUPABASE_URL && TEST_SUPABASE_KEY ? createSupabaseStore(TEST_SUPABASE_URL, TEST_SUPABASE_KEY) : null],
];

for (const [name, store] of stores) {
  test(`${name} store`, { skip: store ? false : 'no test database given' }, async () => {
    if (!store) return;
    // New IDs each time, so the checks can run again on the same database.
    const run = Date.now();
    const adId = `${run}`;
    const paymentId = `pay_${run}`;
    const lead = { id: newLeadId(), campaignId: '120001', adId, createdAt: '2027-01-14T09:00:00.000Z' };

    assert.equal(await store.saveLead(lead), true);
    assert.equal(await store.saveLead(lead), false, 'a taken ID is refused');
    const found = await store.findLead(lead.id);
    assert.equal(found?.adId, adId);
    assert.equal(Date.parse(found.createdAt), Date.parse(lead.createdAt));
    assert.equal(await store.findLead('LEAD-000000'), null);

    const payment = { id: paymentId, amountCents: 6000, currency: 'USD', paidAt: '2027-01-14T10:00:00Z', leadId: lead.id, adId, attribution: 'matched' };
    // Two at the same moment: exactly one may win.
    assert.deepEqual((await Promise.all([store.savePayment(payment), store.savePayment(payment)])).sort(), [false, true]);

    const refund = { id: `ref_${run}`, paymentId, amountCents: 1500, status: 'succeeded' };
    assert.equal(await store.saveRefund({ ...refund, paymentId: 'pay_unknown' }), false);
    assert.equal(await store.saveRefund({ ...refund, status: 'pending' }), true);
    assert.equal(await store.saveRefund(refund), true);
    assert.equal(await store.saveRefund({ ...refund, status: 'pending' }), true);
    const payments = (await store.listPayments('2027-01-14T10:00:00Z', '2027-01-14T10:00:01Z')).filter((row) => row.adId === adId);
    assert.deepEqual(payments.map((row) => [row.amountCents, row.refundedCents]), [[6000, 1500]]);
    assert.equal((await store.listPayments('2027-01-14T09:00:00Z', '2027-01-14T10:00:00Z')).filter((row) => row.adId === adId).length, 0);

    const spend = { campaignId: '120001', campaignName: 'C', adId, adName: 'Old name', day: '2027-01-13', spendCents: 100, currency: 'USD' };
    await store.saveSpend([spend]);
    await store.saveSpend([{ ...spend, spendCents: 250 }, { ...spend, day: '2027-01-14', adName: 'New name' }]);
    assert.equal(await store.findAdName(adId), 'New name');
    assert.equal(await store.findAdName('999'), null);
    const rows = (await store.listSpend('2027-01-13', '2027-01-13')).filter((row) => row.adId === adId);
    assert.deepEqual(rows.map((row) => row.spendCents), [250], 'the new amount replaced the old one');
  });
}
