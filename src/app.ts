import { createHash, timingSafeEqual } from 'node:crypto';

import { z } from 'zod';

import type { Messenger, SpendSource, Store } from './adapters/types.ts';
import type { Config } from './config.ts';
import { buildReport } from './pipeline/build-report.ts';
import { captureLead } from './pipeline/capture-lead.ts';
import { receiveWhopMessage } from './pipeline/receive-payment.ts';
import { syncSpend } from './pipeline/sync-spend.ts';

/**
 * The web addresses of the app. Each one checks who is asking and then calls one pipeline.
 *
 *   GET  /health          is the server running?      anyone
 *   POST /webhooks/whop   a payment or refund         Whop (signature)
 *   POST /leads           a new visitor               your website's server (secret)
 *   POST /spend/sync      copy the ad spend           n8n (secret)
 *   GET  /report?days=7   the report                  n8n (secret)
 *
 * It uses the standard Request and Response, so it also fits in Next.js, Vercel or Cloudflare.
 */

export type AppConfig = Pick<
  Config,
  'ADTSEK_SECRET' | 'WHOP_WEBHOOK_SECRET' | 'ATTRIBUTION_DAYS' | 'BUSINESS_NAME' | 'CURRENCY' | 'TIME_ZONE' | 'EMAIL_FROM' | 'EMAIL_TO'
>;

export interface AppParts {
  config: AppConfig;
  store: Store;
  messenger: Messenger;
  /** Null while Meta isn't set up. */
  spendSource: SpendSource | null;
  /** The clock. Tests replace it. */
  now?: () => Date;
}

const leadSchema = z.object({ url: z.url({ protocol: /^https?$/ }).max(2000) });
const daysSchema = z.coerce.number().int().min(1).max(365);

/** Answers with JSON. */
function json(status: number, body: unknown): Response {
  return Response.json(body, { status });
}

/** True when the request carries our secret in the header x-adtsek-secret. */
function hasSecret(request: Request, secret: string): boolean {
  // Hashing makes both the same length, and timingSafeEqual doesn't reveal how much was right.
  const hash = (text: string) => createHash('sha256').update(text).digest();
  return timingSafeEqual(hash(request.headers.get('x-adtsek-secret') ?? ''), hash(secret));
}

/** Builds the app from its parts. The result takes a request and gives a response. */
export function createApp(parts: AppParts): (request: Request) => Promise<Response> {
  const { config, store, messenger, spendSource } = parts;
  const now = parts.now ?? (() => new Date());

  /** Whop: a payment or a refund. */
  async function whopWebhook(request: Request): Promise<Response> {
    const answer = await receiveWhopMessage(
      {
        body: await request.text(),
        headers: {
          id: request.headers.get('webhook-id'),
          timestamp: request.headers.get('webhook-timestamp'),
          signature: request.headers.get('webhook-signature'),
        },
        now: now(),
      },
      {
        whopSecret: config.WHOP_WEBHOOK_SECRET,
        attributionDays: config.ATTRIBUTION_DAYS,
        emailFrom: config.EMAIL_FROM,
        emailTo: config.EMAIL_TO,
      },
      store,
      messenger,
    );
    return json(answer.status, answer.body);
  }

  /** Your website: someone arrived. Answers with their lead ID. */
  async function newLead(request: Request): Promise<Response> {
    const body = leadSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return json(400, { result: 'send { "url": "the full address they landed on" }' });
    return json(201, await captureLead({ landingUrl: body.data.url, now: now() }, store));
  }

  /** n8n: copy the ad spend. Without Meta it does nothing, so the report still works. */
  async function spendSync(): Promise<Response> {
    if (!spendSource) return json(200, { result: 'meta_not_set_up' });
    return json(200, await syncSpend({ now: now(), currency: config.CURRENCY, timeZone: config.TIME_ZONE }, spendSource, store));
  }

  /** n8n: the report for Slack and email, plus the numbers for anything else you want to build. */
  async function report(request: Request): Promise<Response> {
    const days = daysSchema.safeParse(new URL(request.url).searchParams.get('days') ?? 7);
    if (!days.success) return json(400, { result: 'days must be a whole number from 1 to 365' });
    const { message, metrics } = await buildReport(
      { days: days.data, now: now() },
      {
        businessName: config.BUSINESS_NAME,
        currency: config.CURRENCY,
        timeZone: config.TIME_ZONE,
        emailFrom: config.EMAIL_FROM,
        emailTo: config.EMAIL_TO,
      },
      store,
    );
    return json(200, { ...message, metrics });
  }

  /** Finds the right function for an address. */
  async function route(request: Request): Promise<Response> {
    const address = `${request.method} ${new URL(request.url).pathname}`;
    if (address === 'GET /health') return json(200, { result: 'ok' });
    if (address === 'POST /webhooks/whop') return whopWebhook(request);

    // Everything below is private.
    if (!hasSecret(request, config.ADTSEK_SECRET)) return json(401, { result: 'wrong_secret' });
    if (address === 'POST /leads') return newLead(request);
    if (address === 'POST /spend/sync') return spendSync();
    if (address === 'GET /report') return report(request);
    return json(404, { result: 'not_found' });
  }

  return async (request) => {
    try {
      return await route(request);
    } catch (error) {
      // The details go to the log. The caller only learns that it failed, and can try again.
      console.error(`${request.method} ${new URL(request.url).pathname} failed:`, error);
      return json(500, { result: 'failed' });
    }
  };
}
