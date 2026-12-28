import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { createConsoleMessenger } from './adapters/console-messenger.ts';
import { createMetaSpendSource } from './adapters/meta-spend.ts';
import { createN8nMessenger } from './adapters/n8n-messenger.ts';
import { createSupabaseStore } from './adapters/supabase-store.ts';
import { createApp } from './app.ts';
import { loadConfig, type Config } from './config.ts';

/** Starts the app with the real services: `npm start`. This is the only file that picks the adapters. */

/** Real messages are a few kilobytes. A limit stops someone from filling the memory. */
const MAX_BODY_BYTES = 256 * 1024;

/** Reads the settings, or prints what is wrong with them and stops. */
function readConfig(): Config {
  try {
    return loadConfig(process.env);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

/** Collects the body of a request. Null when it is too large. */
async function readBody(incoming: IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of incoming as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Translates between Node's own request format and the standard one that the app uses. */
async function handle(incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> {
  const body = await readBody(incoming);
  if (!body) {
    outgoing.writeHead(413, { connection: 'close' }).end();
    return;
  }
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming.headers)) {
    if (value !== undefined) headers.set(name, String(value));
  }
  const method = incoming.method ?? 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  const request = new Request(new URL(incoming.url ?? '/', 'http://localhost'), { method, headers, ...(hasBody ? { body } : {}) });

  const response = await app(request);
  outgoing.writeHead(response.status, { 'content-type': 'application/json' }).end(await response.text());
}

const config = readConfig();

const app = createApp({
  config,
  store: createSupabaseStore(config.SUPABASE_URL, config.SUPABASE_SECRET_KEY),
  messenger: config.N8N_URL ? createN8nMessenger(config.N8N_URL, config.ADTSEK_SECRET) : createConsoleMessenger(),
  spendSource:
    config.META_AD_ACCOUNT_ID && config.META_ACCESS_TOKEN
      ? createMetaSpendSource({
          accountId: config.META_AD_ACCOUNT_ID,
          accessToken: config.META_ACCESS_TOKEN,
          apiVersion: config.META_API_VERSION,
        })
      : null,
});

const server = createServer((incoming, outgoing) => {
  handle(incoming, outgoing).catch((error: unknown) => {
    // For example an address that can't be read, or a caller that hung up.
    console.error('Bad request:', error instanceof Error ? error.message : error);
    if (!outgoing.headersSent) outgoing.writeHead(400);
    outgoing.end();
  });
});

server.listen(config.PORT, () => {
  console.log(`AdTsek-ShellKit is running: http://localhost:${config.PORT}/health`);
  console.log(`Messages: ${config.N8N_URL ? 'n8n' : 'printed here (N8N_URL is not set)'}`);
  console.log(`Ad spend: ${config.META_AD_ACCOUNT_ID ? 'Meta' : 'off (the META settings are not set)'}`);
});
