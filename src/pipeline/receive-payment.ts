import type { Messenger, Store } from '../adapters/types.ts';
import { matchPaymentToAd, readLeadId } from '../engine/attribution.ts';
import { toMessage, writeSaleMessage } from '../engine/messages.ts';
import { toCents } from '../engine/money.ts';
import { readWhopEvent, type WhopPayment, type WhopRefund } from '../engine/whop-events.ts';
import { isGenuineWhopMessage, type WhopHeaders } from '../engine/whop-signature.ts';

/**
 * Step 2: Whop tells us about a payment or a refund.
 *
 *   genuine? → readable? → match to an ad → save once → tell the team
 *
 * Whop sends a message again later unless we answer with a 2xx status. So "saved" and "already
 * saved" are 200, and only things that are worth trying again get another status.
 */

export interface PaymentSettings {
  whopSecret: string;
  attributionDays: number;
  emailFrom: string;
  emailTo: string | null;
}

export interface Answer {
  status: number;
  body: { result: string; detail?: string };
}

/** Handles one message from Whop, from the raw text to the answer. */
export async function receiveWhopMessage(
  input: { body: string; headers: WhopHeaders; now: Date },
  settings: PaymentSettings,
  store: Store,
  messenger: Messenger,
): Promise<Answer> {
  if (!isGenuineWhopMessage({ secret: settings.whopSecret, ...input })) return { status: 401, body: { result: 'wrong_signature' } };

  const event = readWhopEvent(input.body);
  switch (event.kind) {
    case 'invalid':
      return { status: 400, body: { result: 'not_understood', detail: event.problem } };
    case 'not_used':
      return { status: 200, body: { result: 'not_used', detail: event.type } };
    case 'payment':
      return handlePayment(event.payment, settings, store, messenger);
    case 'refund':
      return handleRefund(event.refund, store);
  }
}

/** Matches a payment to an ad and saves it. The team hears about it only the first time. */
async function handlePayment(payment: WhopPayment, settings: PaymentSettings, store: Store, messenger: Messenger): Promise<Answer> {
  const paidAt = payment.paid_at ?? payment.created_at;
  const leadId = readLeadId(payment.metadata);
  const lead = leadId ? await store.findLead(leadId) : null;
  const attribution = matchPaymentToAd({ leadId, lead, paidAt, maxDays: settings.attributionDays });
  const amountCents = toCents(payment.total);

  const isNew = await store.savePayment({
    id: payment.id,
    amountCents,
    currency: payment.currency,
    paidAt,
    leadId: attribution.leadId,
    adId: attribution.adId,
    attribution: attribution.reason,
  });
  if (!isNew) return { status: 200, body: { result: 'already_saved' } };

  // The payment is safe now. A problem with the message must not make Whop send the payment again.
  try {
    const adName = attribution.adId ? await store.findAdName(attribution.adId) : null;
    const text = writeSaleMessage({ amountCents, currency: payment.currency, attribution, adName });
    await messenger.sendSale(toMessage(text, { from: settings.emailFrom, to: settings.emailTo }));
  } catch (error) {
    console.error(`Payment ${payment.id} is saved, but the message was not sent:`, error);
  }
  return { status: 200, body: { result: 'saved', detail: attribution.reason } };
}

/** Saves a refund. 409 asks Whop to try again later, for a refund that arrives before its payment. */
async function handleRefund(refund: WhopRefund, store: Store): Promise<Answer> {
  const saved = await store.saveRefund({
    id: refund.id,
    paymentId: refund.payment.id,
    amountCents: toCents(refund.amount),
    status: refund.status,
  });
  return saved ? { status: 200, body: { result: 'saved' } } : { status: 409, body: { result: 'payment_not_here_yet' } };
}
