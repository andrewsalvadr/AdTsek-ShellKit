import { randomInt } from 'node:crypto';

/**
 * A lead is one person who clicked an ad. Each lead gets its own ID, such as LEAD-7K2MPX.
 * The ID travels with the person into the checkout, and that is how a payment finds its ad.
 */

export const LEAD_ID_PATTERN = /^LEAD-[A-Z0-9]{6}$/;

// No 0, O, 1 or I: they are easy to mix up when someone reads an ID aloud.
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

// Meta's campaign and ad IDs are long numbers.
const META_ID_PATTERN = /^\d{5,25}$/;

/** Creates a random lead ID. There are about a billion, and the database refuses one that is taken. */
export function newLeadId(): string {
  let id = 'LEAD-';
  for (let i = 0; i < 6; i++) id += LETTERS[randomInt(LETTERS.length)];
  return id;
}

/**
 * Reads which ad someone came from, out of the link they landed on:
 *   https://example.com/?utm_campaign=<campaign ID>&utm_content=<ad ID>
 * Both are null when the link has no usable ad tags, for example when someone typed the address.
 */
export function readAdTags(landingUrl: string): { campaignId: string | null; adId: string | null } {
  const tags = new URL(landingUrl).searchParams;
  const campaignId = tags.get('utm_campaign') ?? '';
  const adId = tags.get('utm_content') ?? '';
  if (!META_ID_PATTERN.test(campaignId) || !META_ID_PATTERN.test(adId)) return { campaignId: null, adId: null };
  return { campaignId, adId };
}
