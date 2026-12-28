/**
 * The numbers in the report. What each one means:
 *   ad spend                    what the ads cost
 *   sales from ads              payments matched to an ad, before refunds
 *   other sales                 payments that couldn't be matched
 *   return on ad spend (ROAS)   sales from ads ÷ ad spend
 *   money kept                  all payments minus refunds
 */

export interface SpendRow {
  adId: string;
  adName: string;
  day: string;
  spendCents: number;
  currency: string;
}

export interface PaymentRow {
  adId: string | null;
  amountCents: number;
  refundedCents: number;
  currency: string;
  paidAt: string;
}

export interface AdResult {
  adId: string;
  name: string;
  spendCents: number;
  salesCents: number;
  roas: number | null;
}

export interface Metrics {
  spendCents: number;
  adSalesCents: number;
  otherSalesCents: number;
  refundsCents: number;
  keptCents: number;
  roas: number | null;
  payments: number;
  ads: AdResult[];
}

/** Return on ad spend: $300 of sales from $100 of ads is 3. Null without spend, because you can't divide by zero. */
export function calculateRoas(salesCents: number, spendCents: number): number | null {
  return spendCents > 0 ? salesCents / spendCents : null;
}

/** Writes 3 as "3.0x" and 2.333 as "2.33x". No number becomes "not available". */
export function formatRoas(roas: number | null): string {
  if (roas === null) return 'not available';
  const text = roas.toFixed(2);
  return `${text.endsWith('0') ? text.slice(0, -1) : text}x`;
}

/** Adds everything up, in total and per ad. The ad with the most sales comes first. */
export function calculateMetrics(spend: SpendRow[], payments: PaymentRow[]): Metrics {
  const ads = new Map<string, { adId: string; name: string; spendCents: number; salesCents: number }>();

  let spendCents = 0;
  for (const row of spend) {
    const ad = ads.get(row.adId) ?? { adId: row.adId, name: row.adName, spendCents: 0, salesCents: 0 };
    ad.spendCents += row.spendCents;
    ads.set(row.adId, ad);
    spendCents += row.spendCents;
  }

  let totalCents = 0;
  let adSalesCents = 0;
  let refundsCents = 0;
  for (const payment of payments) {
    totalCents += payment.amountCents;
    refundsCents += payment.refundedCents;
    if (!payment.adId) continue;
    // An ad can bring a sale on a day it cost nothing, so it may not be in the list yet.
    const ad = ads.get(payment.adId) ?? { adId: payment.adId, name: `Ad ${payment.adId}`, spendCents: 0, salesCents: 0 };
    ad.salesCents += payment.amountCents;
    ads.set(payment.adId, ad);
    adSalesCents += payment.amountCents;
  }

  return {
    spendCents,
    adSalesCents,
    otherSalesCents: totalCents - adSalesCents,
    refundsCents,
    keptCents: totalCents - refundsCents,
    roas: calculateRoas(adSalesCents, spendCents),
    payments: payments.length,
    ads: [...ads.values()]
      .map((ad) => ({ ...ad, roas: calculateRoas(ad.salesCents, ad.spendCents) }))
      .sort((a, b) => b.salesCents - a.salesCents || b.spendCents - a.spendCents),
  };
}
