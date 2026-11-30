// Run with `npm test`. Checks the Turnstile check without calling Cloudflare.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passesTurnstile } from './forms.mjs';

const form = (token) => ({ one: (k) => (k === 'cf-turnstile-response' ? token : '') });
const req = new Request('https://wnymesh.org/api/contact', { headers: { 'x-nf-client-connection-ip': '203.0.113.9' } });
const reply = (body, status = 200) => async () => new Response(JSON.stringify(body), { status });

test('Turnstile check', async () => {
  const realFetch = globalThis.fetch;
  try {
    delete process.env.TURNSTILE_SECRET_KEY;
    assert.equal(await passesTurnstile(req, form('')), true, 'skipped when no secret is set');

    process.env.TURNSTILE_SECRET_KEY = 'secret';
    globalThis.fetch = async () => assert.fail('should not call Cloudflare without a token');
    assert.equal(await passesTurnstile(req, form('')), false, 'missing token fails');

    let sent;
    globalThis.fetch = async (url, opts) => ((sent = opts.body), reply({ success: true })());
    assert.equal(await passesTurnstile(req, form('tok')), true, 'valid token passes');
    assert.equal(sent.get('response'), 'tok');
    assert.equal(sent.get('remoteip'), '203.0.113.9');

    globalThis.fetch = reply({ success: false, 'error-codes': ['invalid-input-response'] });
    assert.equal(await passesTurnstile(req, form('bad')), false, 'rejected token fails');

    globalThis.fetch = reply({}, 500);
    assert.equal(await passesTurnstile(req, form('tok')), true, 'Cloudflare error lets it through');
    globalThis.fetch = async () => { throw new TypeError('network'); };
    assert.equal(await passesTurnstile(req, form('tok')), true, 'Cloudflare unreachable lets it through');
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.TURNSTILE_SECRET_KEY;
  }
});
