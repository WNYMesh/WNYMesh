// Shared helpers for the site's form functions (netlify/functions/*.mjs).
//
// Every form works without JavaScript (the function answers with a redirect). When the
// page's script submits it instead, it asks for JSON so it can show problems in place
// and keep what the person typed.

export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const env = (name) => process.env[name]?.trim() || '';

/** Read a submitted form. Returns null if the body can't be read. */
export async function readForm(req) {
  try {
    const form = await req.formData();
    const one = (k, max = 200) => String(form.get(k) ?? '').trim().slice(0, max);
    const all = (k) => form.getAll(k).map((v) => String(v).trim().slice(0, 100)).filter(Boolean);
    return { one, all };
  } catch {
    return null;
  }
}

/** True when a bot filled the hidden honeypot field. */
export const isBot = (form) => !!form.one('website');

/**
 * True when the Cloudflare Turnstile token sent with the form is valid. Never throws.
 * Skipped (true) when TURNSTILE_SECRET_KEY isn't set. If Cloudflare can't be reached, the form is
 * let through, so an outage there never loses a real message; the honeypot still applies.
 */
export async function passesTurnstile(req, form) {
  const secret = env('TURNSTILE_SECRET_KEY');
  if (!secret) return true;
  const response = form.one('cf-turnstile-response', 2048);
  if (!response) return false;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret, response, remoteip: req.headers.get('x-nf-client-connection-ip') || '' }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const data = await res.json();
    if (data.success === true) return true;
    console.error(`Turnstile: check failed (${(data['error-codes'] || []).join(', ') || 'no reason given'}).`);
    if ((data['error-codes'] || []).includes('invalid-input-secret')) console.error('Turnstile rejected the secret key. Check TURNSTILE_SECRET_KEY.');
    return false;
  } catch (err) {
    console.error(`Turnstile: could not be reached (${err.message}); letting the form through.`);
    return true;
  }
}

const wantsJson = (req) => (req.headers.get('accept') || '').includes('application/json');

/** Success: send the browser to a thank-you page. */
export function done(req, path) {
  if (wantsJson(req)) return Response.json({ ok: true, redirect: path });
  return Response.redirect(new URL(path, req.url), 303);
}

/** Failure: `reason` is 'email' (bad address), 'missing' (required field empty), 'challenge' (spam check failed), 'closed' (registration closed), 'full' (no room left), or 'server'. */
export function fail(req, reason, fallbackPath) {
  if (wantsJson(req)) return Response.json({ ok: false, reason }, { status: reason === 'server' ? 502 : 400 });
  return Response.redirect(new URL(`${fallbackPath}?reason=${reason}`, req.url), 303);
}

const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const oneLine = (s) => String(s).replace(/[\r\n]+/g, ' ').trim();

/**
 * Add or update a MailerLite subscriber. Returns true on success. Never throws.
 * If MailerLite rejects a custom field that hasn't been created yet, it retries
 * without the custom fields so the person still gets added.
 */
export async function addToMailerLite({ email, fields = {}, customFields = {}, groups = [] }) {
  const apiKey = env('MAILERLITE_API_KEY');
  if (!apiKey) {
    console.error('MailerLite: MAILERLITE_API_KEY is not available to this function. Check its scopes and deploy contexts, then redeploy.');
    return false;
  }
  const send = async (allFields) => {
    const body = { email, fields: allFields };
    const ids = groups.filter(Boolean);
    if (ids.length) body.groups = ids;
    return fetch('https://connect.mailerlite.com/api/subscribers', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
  };
  try {
    const hasCustom = Object.keys(customFields).length > 0;
    let res = await send({ ...fields, ...customFields });
    if (res.status === 422 && hasCustom) {
      const detail = await res.text();
      if (/field/i.test(detail)) {
        console.error(`MailerLite: a custom field was rejected; saving without it. Create it under Subscribers → Fields. ${detail.slice(0, 300)}`);
        res = await send(fields);
      } else {
        console.error(`MailerLite returned 422. ${detail.slice(0, 500)}`);
        return false;
      }
    }
    if (res.ok) return true;
    // Never log the key or the person's details.
    console.error(`MailerLite returned ${res.status}. ${(await res.text()).slice(0, 500)}`);
    if (res.status === 401) console.error('MailerLite rejected the API key. Create a new key and update MAILERLITE_API_KEY.');
    if (res.status === 422) console.error('If the message mentions groups, check the MAILERLITE_*_GROUP_ID settings.');
    return false;
  } catch (err) {
    console.error(`MailerLite: could not be reached (${err.name}).`);
    return false;
  }
}

/**
 * Send one email through Cloudflare Email Service (REST API). Returns true on success. Never throws.
 * `to` and `replyTo` are { email, name? }. Cloudflare takes reply_to as a bare address, so its name is dropped.
 */
export async function sendEmail({ to, replyTo, fromName = 'WNYMesh website', fromEmail = env('FORM_FROM'), subject, text, html }) {
  const accountId = env('CLOUDFLARE_ACCOUNT_ID');
  const token = env('CLOUDFLARE_EMAIL_API_TOKEN');
  const missing = [!accountId && 'CLOUDFLARE_ACCOUNT_ID', !token && 'CLOUDFLARE_EMAIL_API_TOKEN', !fromEmail && 'FORM_FROM'].filter(Boolean);
  if (missing.length) {
    console.error(`Email: ${missing.join(', ')} not available to this function. Check scopes and deploy contexts, then redeploy.`);
    return false;
  }
  const person = (p) => ({ address: p.email, ...(p.name && { name: oneLine(p.name).slice(0, 100) }) });
  try {
    const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/email/sending/send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        from: { address: fromEmail, name: fromName },
        to: [person(to)],
        ...(replyTo?.email && { reply_to: replyTo.email }),
        subject: oneLine(subject).slice(0, 150),
        text,
        html,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) return true;
    console.error(`Email: Cloudflare returned ${res.status}. ${(await res.text()).slice(0, 500)}`);
    if (res.status === 401) console.error('Cloudflare rejected the API token. Check CLOUDFLARE_EMAIL_API_TOKEN.');
    if (res.status === 403) console.error('Check the token has Email Sending permission, the from domain is onboarded in Email Sending, and the account is on Workers Paid (Free only sends to verified addresses).');
    if (res.status === 404) console.error('Check CLOUDFLARE_ACCOUNT_ID.');
    return false;
  } catch (err) {
    console.error(`Email: Cloudflare could not be reached (${err.name}).`);
    return false;
  }
}

/** A simple two-column table of [label, value] rows, as HTML and plain text. Empty values are skipped. */
export function detailsTable(rows) {
  const filled = rows.filter(([, v]) => v);
  return {
    text: filled.map(([k, v]) => `${k}: ${v}`).join('\n'),
    html:
      '<table cellpadding="6" style="font-family:sans-serif;font-size:15px;border-collapse:collapse">' +
      filled
        .map(([k, v]) => `<tr><th align="left" valign="top" style="color:#1d3a4c;white-space:nowrap">${escapeHtml(k)}</th><td style="white-space:pre-wrap">${escapeHtml(v)}</td></tr>`)
        .join('') +
      '</table>',
  };
}

export { escapeHtml };

/**
 * Email a form submission to the organization's inbox (FORM_INBOX).
 * Replying to the email replies to the person who filled in the form.
 * `rows` is a list of [label, value] pairs. Returns true on success. Never throws.
 */
export async function emailInbox({ subject, replyTo, rows }) {
  const to = env('FORM_INBOX');
  if (!to) {
    console.error('Email: FORM_INBOX not available to this function. Check scopes and deploy contexts, then redeploy.');
    return false;
  }
  const filled = rows.filter(([, v]) => v);
  const note = 'Sent from the form on wnymesh.org. Reply to this email to answer them.';
  const text = filled.map(([k, v]) => `${k}:\n${v}`).join('\n\n') + `\n\n${note}`;
  const html = detailsTable(rows).html + `<p style="font-family:sans-serif;color:#4d5e68;font-size:13px">${note}</p>`;
  return sendEmail({ to: { email: to }, replyTo, subject, text, html });
}
