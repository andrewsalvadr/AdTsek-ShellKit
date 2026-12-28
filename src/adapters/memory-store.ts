import type { Lead } from '../engine/attribution.ts';
import type { NewPayment, NewRefund, NewSpend, Store } from './types.ts';

/** A store that lives in memory. It's for the example and the tests: everything is gone when the program stops. */
export function createMemoryStore(): Store {
  const leads = new Map<string, Lead>();
  const payments = new Map<string, NewPayment>();
  const refunds = new Map<string, NewRefund>();
  const spend = new Map<string, NewSpend>();

  /** Adds up the finished refunds of one payment, never more than the payment itself. */
  function refundedCents(payment: NewPayment): number {
    let total = 0;
    for (const refund of refunds.values()) {
      if (refund.paymentId === payment.id && refund.status === 'succeeded') total += refund.amountCents;
    }
    return Math.min(total, payment.amountCents);
  }

  return {
    /** Adds the lead. A taken ID gives false. */
    async saveLead(lead) {
      if (leads.has(lead.id)) return false;
      leads.set(lead.id, lead);
      return true;
    },
    /** Looks up one lead. */
    async findLead(id) {
      return leads.get(id) ?? null;
    },
    /** Adds the payment. The same payment a second time gives false. */
    async savePayment(payment) {
      if (payments.has(payment.id)) return false;
      payments.set(payment.id, payment);
      return true;
    },
    /** Adds the refund, or updates its status. */
    async saveRefund(refund) {
      if (!payments.has(refund.paymentId)) return false;
      // Messages can arrive in the wrong order. A finished refund stays finished.
      if (refunds.get(refund.id)?.status !== 'succeeded') refunds.set(refund.id, refund);
      return true;
    },
    /** Adds the rows. A row for the same ad and day is replaced. */
    async saveSpend(rows) {
      for (const row of rows) spend.set(`${row.adId} ${row.day}`, row);
    },
    /** Takes the name from the newest day. */
    async findAdName(adId) {
      const rows = [...spend.values()].filter((row) => row.adId === adId);
      return rows.sort((a, b) => b.day.localeCompare(a.day))[0]?.adName ?? null;
    },
    /** Both days are included. */
    async listSpend(firstDay, lastDay) {
      return [...spend.values()].filter((row) => row.day >= firstDay && row.day <= lastDay);
    },
    /** Each payment comes with its finished refunds added up. */
    async listPayments(from, before) {
      return [...payments.values()]
        .filter((p) => Date.parse(p.paidAt) >= Date.parse(from) && Date.parse(p.paidAt) < Date.parse(before))
        .map((p) => ({ adId: p.adId, amountCents: p.amountCents, refundedCents: refundedCents(p), currency: p.currency, paidAt: p.paidAt }));
    },
  };
}
