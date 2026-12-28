import { REASON_TEXT, type Attribution } from './attribution.ts';
import { formatRoas, type Metrics } from './metrics.ts';
import { formatMoney } from './money.ts';

/** The texts people read in Slack and email. n8n only delivers them, so the wording lives in one place. */

export interface Message {
  slack: string;
  /** Null when no email address is set. */
  email: { from: string; to: string; subject: string; text: string } | null;
}

const MAX_ADS_IN_REPORT = 5;

/** The daily report: the totals, then the best ads. */
export function writeReport(input: {
  businessName: string;
  firstDay: string;
  lastDay: string;
  currency: string;
  metrics: Metrics;
  /** Payments left out because they are in another currency. */
  skippedPayments: number;
}): string {
  const { metrics } = input;
  const money = (cents: number) => formatMoney(cents, input.currency);
  const lines = [
    `Ad report: ${input.businessName}, ${input.firstDay} to ${input.lastDay}`,
    `Ad spend: ${money(metrics.spendCents)}`,
    `Sales from ads: ${money(metrics.adSalesCents)}`,
    `Return on ad spend (ROAS): ${formatRoas(metrics.roas)}`,
    `Other sales: ${money(metrics.otherSalesCents)}`,
    `Money kept after refunds: ${money(metrics.keptCents)}`,
  ];
  for (const ad of metrics.ads.slice(0, MAX_ADS_IN_REPORT)) {
    lines.push(`• ${ad.name}: spent ${money(ad.spendCents)}, sold ${money(ad.salesCents)}, ROAS ${formatRoas(ad.roas)}`);
  }
  if (input.skippedPayments > 0) lines.push(`Not counted: ${input.skippedPayments} payment(s) in another currency`);
  return lines.join('\n');
}

/** The message for one new sale: how much, and which ad it came from. */
export function writeSaleMessage(input: { amountCents: number; currency: string; attribution: Attribution; adName: string | null }): string {
  const { attribution } = input;
  const source =
    attribution.reason === 'matched'
      ? // A new ad has no name yet: names arrive with the ad spend, the next morning.
        `From the ad: ${input.adName ?? `number ${attribution.adId}`} (${attribution.leadId})`
      : `No ad: ${REASON_TEXT[attribution.reason]}`;
  return `New sale: ${formatMoney(input.amountCents, input.currency)}\n${source}`;
}

/** Makes text safe for Slack. Without this, an ad named "<!channel>" would notify the whole channel. */
export function escapeForSlack(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** Prepares one text for both Slack and email. The first line becomes the email's subject. */
export function toMessage(text: string, email: { from: string; to: string | null }): Message {
  const subject = text.split('\n', 1)[0] ?? text;
  return { slack: escapeForSlack(text), email: email.to ? { from: email.from, to: email.to, subject, text } : null };
}
