import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { loadConfig } from '../src/config.ts';

const GOOD_SETTINGS = {
  BUSINESS_NAME: 'Test shop',
  CURRENCY: 'USD',
  TIME_ZONE: 'Asia/Manila',
  ADTSEK_SECRET: 'x'.repeat(32),
  WHOP_WEBHOOK_SECRET: 'ws_test_only_secret',
  SUPABASE_URL: 'http://localhost:54321',
  SUPABASE_SECRET_KEY: 'test-key',
};

test('settings: optional ones may be empty', () => {
  const config = loadConfig({ ...GOOD_SETTINGS, N8N_URL: '', EMAIL_TO: '' });
  assert.equal(config.N8N_URL, null);
  assert.equal(config.PORT, 3300);
});

test('settings: every problem is named, and no value is shown', () => {
  const settings = { ...GOOD_SETTINGS, TIME_ZONE: 'Mars', ADTSEK_SECRET: 'too-short', SUPABASE_URL: undefined };
  assert.throws(
    () => loadConfig(settings),
    (error: Error) => {
      assert.match(error.message, /TIME_ZONE: must be a name/);
      assert.match(error.message, /ADTSEK_SECRET: must be at least 32/);
      assert.match(error.message, /SUPABASE_URL: is missing/);
      assert.ok(!error.message.includes('too-short'));
      return true;
    },
  );
  assert.throws(() => loadConfig({ ...GOOD_SETTINGS, META_AD_ACCOUNT_ID: '99' }), /META_ACCESS_TOKEN/);
});

test('n8n workflows: connected, switched off, and without anyone\'s keys', () => {
  const folder = new URL('../n8n/workflows/', import.meta.url);
  const workflows = readdirSync(folder).map((file) => JSON.parse(readFileSync(new URL(file, folder), 'utf8')));
  const ids = workflows.map((workflow) => workflow.id);
  for (const workflow of workflows) {
    const names = new Set(workflow.nodes.map((node: { name: string }) => node.name));
    for (const [from, outputs] of Object.entries<{ main: { node: string }[][] }>(workflow.connections)) {
      assert.ok(names.has(from));
      for (const target of outputs.main.flat()) assert.ok(names.has(target.node), `${workflow.name}: ${target.node}`);
    }
    assert.equal(workflow.active, false);
    if (workflow.settings.errorWorkflow) assert.ok(ids.includes(workflow.settings.errorWorkflow));
    // A credential here is only a name. n8n fills in your own when you import the file.
    for (const node of workflow.nodes) {
      for (const credential of Object.values<{ id: string | null }>(node.credentials ?? {})) assert.equal(credential.id, null);
    }
  }
});
