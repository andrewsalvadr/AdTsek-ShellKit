import { LEAD_ID_PATTERN } from './leads.ts';

/**
 * Attribution decides which ad gets the credit for a payment.
 *
 * The rule is strict on purpose: the payment must carry one of our lead IDs, the lead must come from
 * an ad, and the payment must arrive within the allowed number of days. Every other payment still
 * counts as a sale, but no ad gets the credit. Guessing would make an ad look better than it is.
 */

export interface Lead {
  id: string;
  campaignId: string | null;
  adId: string | null;
  createdAt: string;
}

export type Attribution =
  | { reason: 'matched'; leadId: string; adId: string }
  | { reason: 'no_lead_id' | 'unknown_lead' | 'lead_has_no_ad' | 'outside_time_limit'; leadId: string | null; adId: null };

/** What each result means in plain words, for messages. */
export const REASON_TEXT: Record<Attribution['reason'], string> = {
  matched: 'matched to an ad',
  no_lead_id: 'the payment has no lead ID',
  unknown_lead: "the lead ID isn't in the database",
  lead_has_no_ad: "the customer didn't come from an ad",
  outside_time_limit: 'the payment came too long after the click',
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Finds our lead ID in the extra data (metadata) of a checkout. Anything that isn't a lead ID gives null. */
export function readLeadId(metadata: Record<string, unknown> | null | undefined): string | null {
  const value = metadata?.lead_id;
  return typeof value === 'string' && LEAD_ID_PATTERN.test(value) ? value : null;
}

/** Applies the rule above to one payment. `lead` is what the database found for the lead ID, or null. */
export function matchPaymentToAd(input: { leadId: string | null; lead: Lead | null; paidAt: string; maxDays: number }): Attribution {
  const { leadId, lead } = input;
  if (!leadId) return { reason: 'no_lead_id', leadId: null, adId: null };
  if (!lead) return { reason: 'unknown_lead', leadId: null, adId: null };
  if (!lead.adId) return { reason: 'lead_has_no_ad', leadId: lead.id, adId: null };

  const waited = Date.parse(input.paidAt) - Date.parse(lead.createdAt);
  // A payment from before the click can't come from that click.
  if (waited < 0 || waited > input.maxDays * DAY_MS) return { reason: 'outside_time_limit', leadId: lead.id, adId: null };

  return { reason: 'matched', leadId: lead.id, adId: lead.adId };
}
