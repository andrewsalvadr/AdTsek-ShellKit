import { createClient } from '@supabase/supabase-js';

import type { Store } from './types.ts';

/** Error codes from the database (PostgreSQL). */
const ALREADY_EXISTS = '23505';
const PARENT_MISSING = '23503';

/** Supabase returns at most 1,000 rows at a time by default. */
const PAGE_SIZE = 1000;

interface DatabaseError {
  code: string;
  message: string;
}

/** Stops with a clear message, for example "Save payment: permission denied". */
function fail(task: string, error: DatabaseError): never {
  throw new Error(`${task}: ${error.message || 'Supabase did not answer'}`);
}

/** Reads every page of a list. Without this, a report would silently miss everything after row 1,000. */
async function readAllPages<Row>(
  task: string,
  readPage: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: DatabaseError | null }>,
): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const { data, error } = await readPage(rows.length, rows.length + PAGE_SIZE - 1);
    if (error) fail(task, error);
    // Stop at an empty page, not a short one: a project can allow fewer than 1,000 rows at a time.
    if (!data?.length) return rows;
    rows.push(...data);
  }
}

/**
 * Saves everything in Supabase. The tables are in supabase/schema.sql.
 * The secret key can read and change every row, so use this on a server only, never in a browser.
 */
export function createSupabaseStore(url: string, secretKey: string): Store {
  const db = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });

  return {
    /** Adds the lead. A taken ID gives false. */
    async saveLead(lead) {
      const { error } = await db
        .from('leads')
        .insert({ id: lead.id, campaign_id: lead.campaignId, ad_id: lead.adId, created_at: lead.createdAt });
      if (error?.code === ALREADY_EXISTS) return false;
      if (error) fail('Save lead', error);
      return true;
    },

    /** Looks up one lead. */
    async findLead(id) {
      const { data, error } = await db.from('leads').select('id, campaign_id, ad_id, created_at').eq('id', id).maybeSingle();
      if (error) fail('Find lead', error);
      return data ? { id: data.id, campaignId: data.campaign_id, adId: data.ad_id, createdAt: data.created_at } : null;
    },

    /** Adds the payment. The same payment a second time gives false. */
    async savePayment(payment) {
      const { error } = await db.from('payments').insert({
        id: payment.id,
        amount_cents: payment.amountCents,
        currency: payment.currency,
        paid_at: payment.paidAt,
        lead_id: payment.leadId,
        ad_id: payment.adId,
        attribution: payment.attribution,
      });
      if (error?.code === ALREADY_EXISTS) return false;
      if (error) fail('Save payment', error);
      return true;
    },

    /** Adds the refund, or updates its status. */
    async saveRefund(refund) {
      const { error } = await db
        .from('refunds')
        .insert({ id: refund.id, payment_id: refund.paymentId, amount_cents: refund.amountCents, status: refund.status });
      if (!error) return true;
      if (error.code === PARENT_MISSING) return false;
      if (error.code !== ALREADY_EXISTS) fail('Save refund', error);

      // Messages can arrive in the wrong order. A finished refund stays finished.
      const update = await db
        .from('refunds')
        .update({ amount_cents: refund.amountCents, status: refund.status })
        .eq('id', refund.id)
        .neq('status', 'succeeded');
      if (update.error) fail('Update refund', update.error);
      return true;
    },

    /** Adds the rows. A row for the same ad and day is replaced. */
    async saveSpend(rows) {
      if (rows.length === 0) return;
      const { error } = await db.from('ad_spend').upsert(
        rows.map((row) => ({
          ad_id: row.adId,
          ad_name: row.adName,
          campaign_id: row.campaignId,
          campaign_name: row.campaignName,
          day: row.day,
          spend_cents: row.spendCents,
          currency: row.currency,
        })),
        { onConflict: 'ad_id,day' },
      );
      if (error) fail('Save ad spend', error);
    },

    /** Takes the name from the newest day. */
    async findAdName(adId) {
      const { data, error } = await db
        .from('ad_spend')
        .select('ad_name')
        .eq('ad_id', adId)
        .order('day', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) fail('Find ad name', error);
      return data?.ad_name ?? null;
    },

    /** Both days are included. */
    async listSpend(firstDay, lastDay) {
      const rows = await readAllPages('List ad spend', (from, to) =>
        db
          .from('ad_spend')
          .select('ad_id, ad_name, day, spend_cents, currency')
          .gte('day', firstDay)
          .lte('day', lastDay)
          .order('day')
          .order('ad_id')
          .range(from, to),
      );
      return rows.map((r) => ({ adId: r.ad_id, adName: r.ad_name, day: r.day, spendCents: r.spend_cents, currency: r.currency }));
    },

    /** Each payment comes with its finished refunds added up. */
    async listPayments(from, before) {
      const rows = await readAllPages('List payments', (first, last) =>
        db
          .from('payment_totals')
          .select('ad_id, amount_cents, refunded_cents, currency, paid_at')
          .gte('paid_at', from)
          .lt('paid_at', before)
          .order('paid_at')
          .order('id')
          .range(first, last),
      );
      return rows.map((r) => ({
        adId: r.ad_id,
        amountCents: r.amount_cents,
        refundedCents: r.refunded_cents,
        currency: r.currency,
        paidAt: r.paid_at,
      }));
    },
  };
}
