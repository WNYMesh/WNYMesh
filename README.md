# wnymesh.org

The website for **WNYMesh Inc.**, a Western New York community communication network.

The technical home of our MeshCore network is a separate site, [wnymeshcore.org](https://wnymeshcore.org), kept in its own repository.

## Editing the site (no coding needed)

1. Create a free GitHub account if you don't have one, and ask the President to add you to this repository.
2. Go to **https://app.pagescms.org**, sign in with GitHub, and open this repository.
3. You can edit:
   - **Events**: add, change, or hide events. For a paid event, add the cost and a Square payment link.
   - **Page text**: the About and Be Ready pages.
   - **Site settings**: tagline, contact email, mailing address, board list, and tax status.
4. Save. Netlify rebuilds and publishes the site in about a minute.

Before showing a big change to the public, you can save it to a separate branch. Netlify creates a preview link for review.

## Where things live

| What | File |
| --- | --- |
| Contact email, address, tagline, board list | `src/data/site.json` |
| About and Be Ready page text | `src/content/pages/*.md` |
| Events | `src/content/events/*.md` |
| Home, Network, Get Involved, Contact, Transparency, Donate pages | `src/pages/*.astro` |
| Form handling (MailerLite, Cloudflare Email Service) | `netlify/functions/`, `netlify/lib/forms.mjs` |
| Downloadable documents (bylaws, etc.) | `public/documents/` |
| Colors and fonts | `src/styles/global.css` |

## Forms

All three forms are handled by small Netlify Functions in `netlify/functions/` (shared code in `netlify/lib/forms.mjs`). Netlify Forms is not used.

| Form | Where | What happens |
| --- | --- | --- |
| Stay in the loop | Home and Events pages | Added to MailerLite, in the Newsletter group. |
| Get Involved | `/get-involved/` | Emailed to the form inbox. Added to MailerLite in the Volunteers group, with their interests. Also added to the Newsletter group if they tick "Also send me the newsletter". |
| Contact | `/contact/` | Emailed to the form inbox. Also added to the Newsletter group if they tick "Also send me the newsletter". |

Form emails, registration confirmations and donation receipts are sent through **Cloudflare Email Service** (Email Sending). MailerLite is only for the newsletter and volunteer lists. Hit **Reply** to answer the person directly.

### Settings

Set these in **Netlify → Site configuration → Environment variables**. Each must include the **Functions** scope and the deploy contexts you use (Production, and Deploy Previews for testing). Redeploy after changing them.

| Name | Value |
| --- | --- |
| `MAILERLITE_API_KEY` | MailerLite API key (**Integrations → API**). Secret. |
| `MAILERLITE_NEWSLETTER_GROUP_ID` | ID of the MailerLite **Newsletter** group (open the group; the number is in the address bar). |
| `MAILERLITE_VOLUNTEERS_GROUP_ID` | ID of the MailerLite **Volunteers** group. |
| `CLOUDFLARE_ACCOUNT_ID` | The Cloudflare account ID (shown on the account's home page and in the dashboard URL). |
| `CLOUDFLARE_EMAIL_API_TOKEN` | Cloudflare API token with the **Email Sending: Edit** permission (see "Sending email" below). Secret. |
| `FORM_INBOX` | Where Contact and Get Involved messages are sent, e.g. `airin@wnymeshcore.org`. Change it here when the shared inbox is ready. No code change needed. |
| `FORM_FROM` | Address the form emails come from. Must be on a domain onboarded in Cloudflare Email Sending, e.g. `website@wnymeshcore.org`. It doesn't need to be a real mailbox. |
| `PUBLIC_TURNSTILE_SITE_KEY` | Cloudflare Turnstile **site key** (see "Spam protection" below). Needs the **Builds** scope as well as Functions, because it goes into the pages. |
| `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile **secret key**. Secret. Set both Turnstile keys or neither: with only the secret set, every form submission fails. |

In MailerLite:
- Create a text field named **Interests** under **Subscribers → Fields** so volunteers' interests are saved. Without it, volunteers are still added, just without their interests.
- Send newsletters to the **Newsletter** group, not to all subscribers, so volunteers who didn't ask for the newsletter don't get it.
- **Double opt-in for API and integrations** (**Account settings → Subscribe settings**) sends new subscribers a confirmation email.

### Sending email (Cloudflare)

One-time setup in the Cloudflare dashboard:
1. The sending domain (`wnymeshcore.org`, or whichever domain `FORM_FROM` and `DONATION_FROM` use) must use **Cloudflare DNS**. Email Service doesn't work with outside DNS.
2. Open **Compute → Email Service → Email Sending → Onboard Domain** and pick that domain. Cloudflare adds the SPF, DKIM and bounce records itself, on a `cf-bounce` subdomain, so the domain's own mail (MX) is untouched. It also adds a DMARC record only if there isn't one. Records take 5 to 15 minutes to go live.
3. The account needs the **Workers Paid** plan. On the free plan Cloudflare only sends to addresses you've verified, so donors and registrants wouldn't get email. Paid includes 3,000 emails a month, then $0.35 per 1,000.
4. Create an API token (**My Profile → API Tokens → Create Token → Custom token**) with the account permission **Email Sending: Edit**, limited to the WNYMesh account. Put it in `CLOUDFLARE_EMAIL_API_TOKEN`, and the account ID in `CLOUDFLARE_ACCOUNT_ID`.
5. Redeploy, then send a test from the Contact form.

Failures are logged under **Netlify → Logs → Functions** as `Email: Cloudflare returned ...`, with a hint for the usual causes (bad token, domain not onboarded, free plan).

### Spam protection

Every form has a hidden "leave this empty" field that catches simple bots. The Contact, Get Involved, Stay in the loop and event registration forms also use **Cloudflare Turnstile**, a free check that most visitors never see (it shows a checkbox only when Cloudflare isn't sure). It needs JavaScript, so a visitor with JavaScript turned off can't send these forms; the problem page tells them to turn it on or email us. The Donate form doesn't use it; Stripe protects its own payment page.

To set it up:
1. In the Cloudflare dashboard, open **Turnstile → Add widget**. Name it `wnymesh.org`, add the hostname `wnymesh.org`, and choose **Managed** mode.
2. Copy the site key and secret key into the two `TURNSTILE` settings above, for **Production**.
3. For **Deploy Previews**, use Cloudflare's test keys, which always pass: site key `1x00000000000000000000AA`, secret key `1x0000000000000000000000000000000AA`.
4. Redeploy.

If Cloudflare can't be reached, forms still go through, so an outage there doesn't lose messages. Failed checks are logged under **Netlify → Logs → Functions** as `Turnstile: check failed`.

Event registration and the guest list also have rate limits (set in their functions): 5 registrations a minute, and 20 guest-list page loads a minute, from any one visitor. Past that, the visitor gets an error for the rest of the minute. Netlify's free plan allows two such limits per site.

### When something goes wrong

The visitor sees the problem on the form, and what they typed is kept. Without JavaScript they see `/signup-problem/` or `/form-problem/` instead. The reason is in **Netlify → Logs → Functions** under the form's function (`subscribe`, `get-involved` or `contact`).

## Event registration

For a free event, tick **Free registration on our site** on the event in the CMS. The event's page (for example `wnymesh.org/events/fall-meetup/`, set by the event's short web address) then shows a form asking for name, email and how many people are coming. Share that page's link on social media.

When someone registers:
- They're added to the event's guest list. Registering again with the same email updates their entry instead of adding a second one.
- They get a confirmation email with the time, place and the event's **Note for people who register**. Replies to it go to the form inbox.
- The form inbox gets an email about it, with a link to the guest list.

Registration closes on its own after the event day, or when you tick **Stop taking registrations**. To limit the number of guests, fill in **Most people who can register**: it counts everyone in each group, and once the guest list reaches it, new registrations are turned away with a message that the event is full.

People who register are not added to MailerLite or the newsletter.

### Guest list

Open `wnymesh.org/api/guest-list` (or the link in any registration email). Your browser asks for a username and password: type anything as the username, and the `GUEST_LIST_PASSWORD` below as the password. Pick an event to see the names, a head count, and checkboxes for the door. You can also download the list as a spreadsheet.

| Name | Value |
| --- | --- |
| `GUEST_LIST_PASSWORD` | Password for the guest list. Pick a long one and share it only with organizers. Secret. |

Registration also uses the Cloudflare email settings, `FORM_FROM` and `FORM_INBOX` from the Forms settings above. The guest list is kept in Netlify Blobs, which needs no setup.

## Developers

Requires Node 22.

```sh
npm install
npm run dev      # local preview at http://localhost:4321
npm run build    # production build into dist/
```

Netlify settings are in `netlify.toml` (build command `npm run build`, publish directory `dist`).

## Donations and payments

WNYMesh is a 501(c)(3). Payouts go to the corporate bank account.

### Donations (Stripe)

The **Donate** page (`/donate/`) takes one-time and monthly gifts ($5 to $10,000) through **Stripe Checkout**:

1. `netlify/functions/donate.mjs` creates a Checkout session and sends the donor to Stripe's secure payment page.
2. When the payment succeeds, Stripe calls `netlify/functions/stripe-webhook.mjs`. It checks Stripe's signature, then emails the donor a tax receipt through Cloudflare Email Service: amount, date, reference, our EIN, 501(c)(3) status, and "no goods or services were provided". It also sends a short "New donation" note to `FORM_INBOX`. Monthly donors get a receipt every month.
3. The donor lands on `/donate/thanks/?sid=...&v=...&f=...`. The query string feeds the Google Ads donation conversion (below); the page itself ignores it.

### Google Ads conversion tracking

The Google tag (`AW-18560057917`) loads on every page from `src/layouts/BaseLayout.astro`. Two thank-you pages report conversions through `src/components/AdsConversion.astro`:

- `/donate/thanks/` reports **Donation**, with the gift amount as its value and the Stripe Checkout session as the transaction ID, so a refresh isn't counted twice. It fires only when Stripe sent the donor there.
- `/thanks/subscribed/` reports **Newsletter signup**.

Each is off until its conversion label is filled in under **Site settings → Google Ads conversion tracking** in Pages CMS (or `googleAds` in `src/data/site.json`). The label is the part after the slash in the event snippet's `send_to` value (Google Ads → Goals → Conversions → the action → Tag setup). The amount in the URL is for ad reporting only; Stripe is the record of what was given.

Only payments started from our Donate page get receipts. Other Stripe activity is ignored.

Settings (**Netlify → Site configuration → Environment variables**, Functions scope). Use Stripe **test** keys for Deploy Previews and **live** keys for Production:

| Name | Value |
| --- | --- |
| `STRIPE_SECRET_KEY` | Stripe secret key (`sk_test_...` for Deploy Previews, `sk_live_...` for Production). Secret. A restricted key also works if it can write Checkout Sessions. |
| `STRIPE_WEBHOOK_SECRET` | The signing secret (`whsec_...`) of the webhook endpoint below. Test mode and live mode each have their own. Secret. |
| `DONATION_FROM` | Optional. Address receipts come from, e.g. `donations@wnymeshcore.org`. Defaults to `FORM_FROM`. Replies go to `FORM_INBOX`. |

In Stripe (**Developers → Webhooks → Add endpoint**), point the webhook at `https://wnymesh.org/api/stripe-webhook` (live), or at the Deploy Preview's address (test). Send these events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`. Then turn off Stripe's own receipt emails (**Settings → Customer emails → Successful payments**) so donors don't get two.

To change or cancel someone's monthly gift, find the subscription in the Stripe dashboard (**Customers**, or **Billing → Subscriptions**).

### Merch shop (Fourthwall)

The **Shop** (`/shop/`) shows our merch from **Fourthwall**, which also runs `shop.wnymesh.org`. Visitors browse products, pick a color and size, and fill a cart on wnymesh.org. The cart lives in their browser. **Check out** sends it to Fourthwall's checkout on `shop.wnymesh.org`, which takes payment, adds shipping and sales tax, and has the order printed and shipped. Orders, refunds and returns are all handled in the Fourthwall dashboard, as before.

- Products load from the **Fourthwall Storefront API** when the site is built (`src/lib/fourthwall.mjs`). Add, edit or hide products in Fourthwall, then redeploy the site (or let a Fourthwall webhook trigger a Netlify build hook) to update `/shop/`.
- Setting (**Netlify → Site configuration → Environment variables**, Builds scope): `FOURTHWALL_STOREFRONT_TOKEN`, from Fourthwall **Settings → For developers → Storefront token**. It's a read-only token meant for public storefronts.
- Without the token, or if Fourthwall can't be reached during a build, `/shop/` uses the product list in `src/data/shop-fallback.json` and each product links straight to `shop.wnymesh.org`. The build log says `[shop] ... using the fallback product list` when this happens.
- Bundles aren't shown here; they stay on `shop.wnymesh.org`.

### Paid event registration (Square)

**Square** handles paid event registration. In the Square Dashboard, create a payment link (**Payments → Payment links → Create link**) for the event, then paste the `https://square.link/u/...` address into the event's **Square payment link** field in Pages CMS. A **Register** button appears on the event. Leave the field empty for free events.

### Tax status

**501(c)(3) effective date** is in Site settings and shows on the Transparency page. The IRS determination letter (Letter 947, issued October 27, 2026) is at `public/documents/wnymesh-irs-determination-letter-2026-10-27.pdf` and linked from the Transparency page. It also says an annual Form 990, 990-EZ, or 990-N must be filed.

## Planned later

- Real photos, full board roster and bios.
