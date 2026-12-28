import assert from 'node:assert/strict';
import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';

import { createMetaSpendSource } from '../src/adapters/meta-spend.ts';
import { createN8nMessenger } from '../src/adapters/n8n-messenger.ts';

/** Starts a small server on this computer that stands in for the outside service. */
async function startFakeService(t: TestContext, answer: RequestListener): Promise<string> {
  const server = createServer(answer);
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  t.after(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** One row the way Meta writes it. */
function metaRow(adId: string, spend: string) {
  return { campaign_id: '1', campaign_name: 'C', ad_id: adId, ad_name: `Ad ${adId}`, date_start: '2027-01-14', date_stop: '2027-01-14', spend, account_currency: 'USD' };
}

test('Meta: reads every page and keeps the token out of the address', async (t) => {
  const addresses: URL[] = [];
  const baseUrl = await startFakeService(t, (request, response) => {
    const url = new URL(request.url!, 'http://localhost');
    addresses.push(url);
    assert.equal(request.headers.authorization, 'Bearer test-token');
    const isSecondPage = url.searchParams.get('after') === 'bookmark';
    response.end(
      JSON.stringify(
        isSecondPage
          ? { data: [metaRow('12', '0.5')], paging: { cursors: { after: 'end' } } }
          : { data: [metaRow('11', '57.14')], paging: { cursors: { after: 'bookmark' }, next: 'https://example.com/next' } },
      ),
    );
  });
  const source = createMetaSpendSource({ accountId: '99', accessToken: 'test-token', apiVersion: 'v27.0', baseUrl });
  const rows = await source.fetchSpend('2027-01-08', '2027-01-14');

  assert.deepEqual(rows.map((row) => [row.adId, row.spendCents]), [['11', 5714], ['12', 50]]);
  assert.equal(addresses[0]!.pathname, '/v27.0/act_99/insights');
  assert.equal(addresses[0]!.searchParams.get('time_range'), '{"since":"2027-01-08","until":"2027-01-14"}');
  assert.ok(addresses.every((url) => !url.href.includes('test-token')));
});

test('Meta: an error answer stops the sync', async (t) => {
  const baseUrl = await startFakeService(t, (_request, response) => response.writeHead(400).end('{}'));
  const source = createMetaSpendSource({ accountId: '99', accessToken: 'test-token', apiVersion: 'v27.0', baseUrl });
  await assert.rejects(source.fetchSpend('2027-01-08', '2027-01-14'), /Meta answered 400/);
});

test('n8n: sends the message with the secret, and a refusal is an error', async (t) => {
  let status = 200;
  let received = '';
  const url = await startFakeService(t, async (request, response) => {
    received = `${request.method} ${request.url} ${request.headers['x-adtsek-secret']} `;
    for await (const chunk of request) received += chunk;
    response.writeHead(status).end('{}');
  });
  const messenger = createN8nMessenger(url, 'test-secret');
  await messenger.sendSale({ slack: 'New sale: $60', email: null });
  assert.equal(received, 'POST /webhook/adtsek-new-sale test-secret {"slack":"New sale: $60","email":null}');
  status = 404;
  await assert.rejects(messenger.sendSale({ slack: '', email: null }), /n8n answered 404/);
});
