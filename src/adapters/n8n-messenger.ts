import type { Messenger } from './types.ts';

/** n8n answers as soon as it has the message, so a longer wait means something is wrong. */
const TIMEOUT_MS = 5_000;

/** Hands messages to n8n, which delivers them to Slack and email (n8n/workflows/02-new-sale.json). */
export function createN8nMessenger(n8nUrl: string, secret: string): Messenger {
  return {
    /** Calls the webhook of workflow 02. Any answer except "ok" is an error. */
    async sendSale(message) {
      const response = await fetch(new URL('/webhook/adtsek-new-sale', n8nUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-adtsek-secret': secret },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`n8n answered ${response.status}`);
    },
  };
}
