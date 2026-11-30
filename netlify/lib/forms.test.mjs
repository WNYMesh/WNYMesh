// Run with `npm test`. Checks the Turnstile check and email sending without calling Cloudflare.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passesTurnstile, sendEmail } from './forms.mjs';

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

test('sendEmail through Cloudflare', async () => {
  const realFetch = globalThis.fetch;
  const msg = { to: { email: 'a@example.com', name: 'Ann' }, replyTo: { email: 'inbox@example.org', name: 'WNYMesh' }, subject: 'Hi', text: 't', html: '<p>t</p>' };
  try {
    delete process.env.CLOUDFLARE_EMAIL_API_TOKEN;
    globalThis.fetch = async () => assert.fail('should not call Cloudflare without settings');
    assert.equal(await sendEmail(msg), false, 'fails without settings');

    Object.assign(process.env, { CLOUDFLARE_ACCOUNT_ID: 'acct', CLOUDFLARE_EMAIL_API_TOKEN: 'tok', FORM_FROM: 'website@example.org' });
    let url, opts;
    globalThis.fetch = async (u, o) => ((url = u), (opts = o), reply({ success: true })());
    assert.equal(await sendEmail(msg), true);
    assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/acct/email/sending/send');
    assert.equal(opts.headers.Authorization, 'Bearer tok');
    assert.deepEqual(JSON.parse(opts.body), {
      from: { address: 'website@example.org', name: 'WNYMesh website' },
      to: [{ address: 'a@example.com', name: 'Ann' }],
      reply_to: 'inbox@example.org',
      subject: 'Hi',
      text: 't',
      html: '<p>t</p>',
    });

    globalThis.fetch = reply({ success: false }, 403);
    assert.equal(await sendEmail(msg), false, 'API error fails');
    globalThis.fetch = async () => { throw new TypeError('network'); };
    assert.equal(await sendEmail(msg), false, 'unreachable fails');
  } finally {
    globalThis.fetch = realFetch;
    for (const k of ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_EMAIL_API_TOKEN', 'FORM_FROM']) delete process.env[k];
  }
});
