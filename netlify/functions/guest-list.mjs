// Private guest list for event registrations (GET /api/guest-list).
// The browser asks for a password: any username, and the password in GUEST_LIST_PASSWORD.
//   /api/guest-list                          events that have registrations
//   /api/guest-list?event=fall-meetup        the list, with a head count (good for the door)
//   /api/guest-list?event=fall-meetup&format=csv   the same as a spreadsheet download
//   POST /api/guest-list (event, remove=<email>...)   remove registrations (e.g. spam), from the list page
import { timingSafeEqual, createHash } from 'node:crypto';
import { env, escapeHtml } from '../lib/forms.mjs';
import { listRsvps, listRsvpEvents, cleanId, deleteRsvp } from '../lib/rsvps.mjs';

// Slows down password guessing. Each page view can take two requests (the password prompt, then the page).
export const config = { path: '/api/guest-list', method: ['GET', 'POST'], rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] } };

const PRIVATE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };

const digest = (s) => createHash('sha256').update(s).digest();

function authorized(req) {
  const password = env('GUEST_LIST_PASSWORD');
  if (!password) return false;
  const header = req.headers.get('authorization') || '';
  if (!header.startsWith('Basic ')) return false;
  const decoded = Buffer.from(header.slice(6), 'base64').toString();
  const given = decoded.slice(decoded.indexOf(':') + 1);
  return timingSafeEqual(digest(given), digest(password));
}

export default async (req) => {
  if (!env('GUEST_LIST_PASSWORD')) {
    console.error('Guest list: GUEST_LIST_PASSWORD is not set. Add it in Netlify and redeploy.');
    return new Response('The guest list password has not been set up yet. See the README under "Event registration".', {
      status: 503,
      headers: PRIVATE,
    });
  }
  if (!authorized(req)) {
    return new Response('Password required.', {
      status: 401,
      headers: { ...PRIVATE, 'WWW-Authenticate': 'Basic realm="WNYMesh guest list", charset="UTF-8"' },
    });
  }

  const url = new URL(req.url);
  if (req.method === 'POST') return remove(req, url);
  const eventId = cleanId(url.searchParams.get('event'));
  const removed = parseInt(url.searchParams.get('removed') || '', 10);
  try {
    if (!eventId) {
      const ids = await listRsvpEvents();
      const items = ids.map((id) => `<li><a href="?event=${encodeURIComponent(id)}">${escapeHtml(id)}</a></li>`).join('');
      return page('Guest lists', ids.length ? `<ul>${items}</ul>` : '<p>No one has registered for anything yet.</p>');
    }

    const rows = await listRsvps(eventId);
    const total = rows.reduce((n, r) => n + (r.party || 1), 0);
    if (url.searchParams.get('format') === 'csv') {
      // Quote every cell, and stop spreadsheet apps treating a name like "=SUM(...)" as a formula.
      const cell = (v) => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
      const when = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York' });
      const csv = [
        ['Name', 'Email', 'People', 'Registered'],
        ...rows.map((r) => [r.name, r.email, r.party, when(r.registeredAt)]),
        [],
        ['Total people', '', total, ''],
      ]
        .map((r) => r.map(cell).join(','))
        .join('\r\n');
      return new Response('﻿' + csv, {
        headers: {
          ...PRIVATE,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="guest-list-${eventId.replace(/[^\w-]/g, '')}.csv"`,
        },
      });
    }

    const body = rows.length
      ? `<p class="count"><strong>${total}</strong> ${total === 1 ? 'person' : 'people'} from <strong>${rows.length}</strong> ${rows.length === 1 ? 'registration' : 'registrations'}</p>
         <p><a href="?event=${encodeURIComponent(eventId)}&amp;format=csv">Download as a spreadsheet (CSV)</a></p>
         <form method="POST" onsubmit="var n=this.querySelectorAll('input[name=remove]:checked').length;return n&gt;0&amp;&amp;confirm('Remove '+n+' registration'+(n===1?'':'s')+' from the guest list? This cannot be undone.')">
         <input type="hidden" name="event" value="${escapeHtml(eventId)}">
         <table><thead><tr><th>Here</th><th>Name</th><th>People</th><th>Email</th><th>Remove</th></tr></thead><tbody>${rows
           .map(
             (r) =>
               `<tr><td><input type="checkbox" aria-label="Checked in"></td><td>${escapeHtml(r.name)}</td><td>${r.party}</td><td>${escapeHtml(r.email)}</td><td><input type="checkbox" name="remove" value="${escapeHtml(r.email)}" aria-label="Remove ${escapeHtml(r.name)}"></td></tr>`
           )
           .join('')}</tbody></table>
         <p class="small">The "Here" checkboxes are for ticking people off at the door. They aren't saved.</p>
         <p><button type="submit" class="danger">Remove checked registrations</button></p>
         <p class="small">Use "Remove" for spam or for people who cancel. It frees their spots and can't be undone. They aren't emailed.</p>
         </form>`
      : '<p>No one has registered for this event yet.</p>';
    const notice = removed >= 0 ? `<p class="notice">Removed ${removed} ${removed === 1 ? 'registration' : 'registrations'}.</p>` : '';
    return page(`Guest list: ${eventId}`, notice + body);
  } catch (err) {
    console.error(`Guest list: could not read registrations (${err.name}: ${err.message}).`);
    return new Response('Could not load the guest list. Try again in a minute.', { status: 502, headers: PRIVATE });
  }
};

// Remove the checked registrations, then go back to the list.
async function remove(req, url) {
  // Browsers resend the guest-list password on their own, so only accept removals sent from
  // this site's own page (not a form on some other website).
  const site = req.headers.get('sec-fetch-site');
  const origin = req.headers.get('origin');
  if ((site && site !== 'same-origin') || (origin && origin !== url.origin)) {
    return new Response('Removals must be made from the guest list page.', { status: 403, headers: PRIVATE });
  }
  let form;
  try {
    form = await req.formData();
  } catch {
    return new Response('Could not read the form.', { status: 400, headers: PRIVATE });
  }
  const eventId = cleanId(String(form.get('event') ?? '').slice(0, 100));
  if (!eventId) return new Response('Missing event.', { status: 400, headers: PRIVATE });
  // Not trimmed or shortened: each value must match the saved email exactly.
  const emails = form.getAll('remove').map(String).filter(Boolean).slice(0, 500);
  let removed = 0;
  for (const email of emails) if (await deleteRsvp(eventId, email)) removed++;
  console.log(`Guest list: removed ${removed} of ${emails.length} registrations from ${eventId}.`);
  return Response.redirect(new URL(`/api/guest-list?event=${encodeURIComponent(eventId)}&removed=${removed}`, url), 303);
}

function page(title, body) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${escapeHtml(title)}</title>
<style>
body{font-family:system-ui,sans-serif;margin:0;padding:16px;color:#1f2a30;background:#fff;max-width:900px}
h1{font-size:1.4rem}.count{font-size:1.2rem}table{border-collapse:collapse;width:100%}
th,td{text-align:left;padding:10px 8px;border-bottom:1px solid #d8e0e4;vertical-align:top}
td:nth-child(4){word-break:break-all}input{width:22px;height:22px}.small{color:#4d5e68;font-size:.9rem}
.notice{background:#e8f0e6;border-left:5px solid #4f7a4a;padding:10px 14px}
button.danger{font:inherit;font-weight:700;color:#fff;background:#b4412b;border:0;border-radius:8px;padding:10px 16px;cursor:pointer}
</style></head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`;
  return new Response(html, { headers: { ...PRIVATE, 'Content-Type': 'text/html; charset=utf-8' } });
}
