import { z } from 'zod';

import { DAY_PATTERN } from '../engine/dates.ts';
import { toCents } from '../engine/money.ts';
import type { NewSpend, SpendSource } from './types.ts';

/** Meta can need a while for a large ad account. */
const TIMEOUT_MS = 30_000;

/** Stops a loop that never ends. 200 pages of 500 rows are far more than a small business has. */
const MAX_PAGES = 200;

/** One answer from Meta: what each ad cost on each day, and where the next page starts. */
const pageSchema = z.object({
  data: z.array(
    z.object({
      campaign_id: z.string(),
      campaign_name: z.string(),
      ad_id: z.string(),
      ad_name: z.string(),
      date_start: z.string().regex(DAY_PATTERN),
      spend: z.string().regex(/^\d+(\.\d+)?$/),
      account_currency: z.string().length(3),
    }),
  ),
  paging: z.object({ next: z.string().optional(), cursors: z.object({ after: z.string() }).optional() }).optional(),
});

/** Reads ad spend from Meta (Facebook and Instagram ads). The access token needs the "ads_read" permission. */
export function createMetaSpendSource(input: {
  accountId: string;
  accessToken: string;
  apiVersion: string;
  /** Only the tests change this. */
  baseUrl?: string;
}): SpendSource {
  const address = `${input.baseUrl ?? 'https://graph.facebook.com'}/${input.apiVersion}/act_${input.accountId}/insights`;

  /** Gets one page. `after` is the bookmark that the previous page gave us. */
  async function fetchPage(firstDay: string, lastDay: string, after: string | undefined) {
    const query = new URLSearchParams({
      level: 'ad',
      time_increment: '1',
      time_range: JSON.stringify({ since: firstDay, until: lastDay }),
      fields: 'campaign_id,campaign_name,ad_id,ad_name,spend,account_currency',
      limit: '500',
      ...(after ? { after } : {}),
    });
    const response = await fetch(`${address}?${query}`, {
      // In a header, not in the address: addresses often end up in logs.
      headers: { authorization: `Bearer ${input.accessToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Meta answered ${response.status}`);
    return pageSchema.parse(await response.json());
  }

  return {
    /** Collects all pages and turns each row into our own format. */
    async fetchSpend(firstDay, lastDay) {
      const rows: NewSpend[] = [];
      let after: string | undefined;
      for (let i = 0; i < MAX_PAGES; i++) {
        const page = await fetchPage(firstDay, lastDay, after);
        for (const row of page.data) {
          rows.push({
            campaignId: row.campaign_id,
            campaignName: row.campaign_name,
            adId: row.ad_id,
            adName: row.ad_name,
            day: row.date_start,
            spendCents: toCents(row.spend),
            currency: row.account_currency.toUpperCase(),
          });
        }
        after = page.paging?.next ? page.paging.cursors?.after : undefined;
        if (!after) return rows;
      }
      throw new Error('Meta sent too many pages');
    },
  };
}
