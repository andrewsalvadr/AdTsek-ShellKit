import type { Lead } from '../engine/attribution.ts';
import type { Message } from '../engine/messages.ts';
import type { PaymentRow, SpendRow } from '../engine/metrics.ts';

/**
 * The three connections to the outside world. The rest of the code knows only these descriptions,
 * so you can replace Supabase, n8n or Meta by writing one new file.
 */

export interface NewPayment {
  id: string;
  amountCents: number;
  currency: string;
  paidAt: string;
  leadId: string | null;
  adId: string | null;
  attribution: string;
}

export interface NewRefund {
  id: string;
  paymentId: string;
  amountCents: number;
  status: string;
}

export interface NewSpend extends SpendRow {
  campaignId: string;
  campaignName: string;
}

/** Where the data is saved. */
export interface Store {
  /** Saves a lead. False when the ID is already taken. */
  saveLead(lead: Lead): Promise<boolean>;
  /** Finds a lead by its ID, or null. */
  findLead(id: string): Promise<Lead | null>;
  /** Saves a payment once. False when it was already saved. */
  savePayment(payment: NewPayment): Promise<boolean>;
  /** Saves a refund, or updates its status. False when we don't know the payment. */
  saveRefund(refund: NewRefund): Promise<boolean>;
  /** Saves ad spend, one row per ad per day. Saving the same day again replaces it. */
  saveSpend(rows: NewSpend[]): Promise<void>;
  /** The most recent name of an ad, or null. */
  findAdName(adId: string): Promise<string | null>;
  /** Ad spend from the first day up to and including the last day. */
  listSpend(firstDay: string, lastDay: string): Promise<SpendRow[]>;
  /** Payments from one moment up to, but not including, another. Refunds are already added up. */
  listPayments(from: string, before: string): Promise<PaymentRow[]>;
}

/** What delivers messages to people. */
export interface Messenger {
  /** Hands over one message. Throws when it couldn't be handed over. */
  sendSale(message: Message): Promise<void>;
}

/** Where the ad spend comes from. */
export interface SpendSource {
  /** What each ad cost on each day, from the first day up to and including the last. */
  fetchSpend(firstDay: string, lastDay: string): Promise<NewSpend[]>;
}
