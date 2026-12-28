import type { Store } from '../adapters/types.ts';
import { newLeadId, readAdTags } from '../engine/leads.ts';

const MAX_TRIES = 5;

/**
 * Step 1: someone lands on your website. Save which ad they came from and give them a lead ID.
 * Put that ID in the checkout as `lead_id`, so the payment can be matched later.
 */
export async function captureLead(input: { landingUrl: string; now: Date }, store: Store): Promise<{ leadId: string; fromAd: boolean }> {
  const { campaignId, adId } = readAdTags(input.landingUrl);
  // Two random IDs can be the same, although it's very unlikely. Then try another one.
  for (let i = 0; i < MAX_TRIES; i++) {
    const id = newLeadId();
    if (await store.saveLead({ id, campaignId, adId, createdAt: input.now.toISOString() })) return { leadId: id, fromAd: adId !== null };
  }
  throw new Error('Could not find a free lead ID');
}
