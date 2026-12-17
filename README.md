# Batchlogg

Batchlogg is a brewing workspace for tracking batches, recipes, inventory, and brewing activity.

## Development

Install dependencies and start the development server:

```bash
npm install
npm run dev
```

The app uses Next.js and Supabase. Configure the required environment variables in `.env.local` before running it locally.

### Page loading and browser tests

Use `PageLoading` from `app/components/PageLoading` for page-level loading
placeholders. It hides the service notice while preserving its space. Set `as`
to `main`, `p`, or `div` to preserve the intended element, and use `active`
when the placeholder can remain mounted after loading finishes. The root
`app/loading.tsx` provides the same behavior for streamed route loads. Do not
use `PageLoading` for independently loading widgets inside an already usable page.

To run the service notice browser tests, start the local development server
with `.env.local` configured, then run:

```powershell
npx playwright install chromium
npm run test:browser
```

The tests run only against `localhost:3000`, mock the service notice and
account data, and do not require a real user account.

## Production domain

The public site is `https://batchlogg.com`. Set `NEXT_PUBLIC_APP_URL` to that
origin in Vercel's production environment and redeploy; billing return URLs,
business invitation links, calendar exports, product QR codes, and staff email
links use this setting. Keep separate values for local and preview environments
where appropriate.

In Supabase Auth, set the Site URL to the production origin and allow
`https://batchlogg.com/auth/reset` and `https://batchlogg.com/business/manage`
as redirect URLs. Keep any existing redirect URLs needed during the transition.
Check the Stripe webhook endpoint separately if it should use the new domain;
updating it may require updating `STRIPE_WEBHOOK_SECRET`. Avoid enabling
duplicate webhook deliveries. Verify sign-in, password reset, invitations,
checkout, and the billing portal after deploying.

For Google Search Console's HTML-tag verification, set the `GOOGLE_SITE_VERIFICATION`
environment variable in Vercel to the verification code Google provides, then
deploy and complete verification for `https://batchlogg.com`. Submit
`https://batchlogg.com/sitemap.xml` in Search Console. The sitemap includes
public recipe pages; indexing and ranking are controlled by Google and are not
instant or guaranteed.

Premium and Pro are monthly Stripe subscriptions. Set `STRIPE_PREMIUM_PRICE_ID`
and `STRIPE_PRO_PRICE_ID` to their recurring Stripe Price IDs. The webhook
grants Pro when a subscription uses the Pro price and Premium otherwise, so
plan changes made in Stripe stay in sync. Premium subscribers who upgrade are
moved to the Pro price immediately and invoiced for the prorated difference;
the price only changes after that payment succeeds. Manually granted Premium
accounts cannot buy Pro themselves.

Premium refund requests let members select a paid subscription payment. Staff
review and approve or deny requests in Admin → Feedback, then issue refunds
manually in Stripe. The tracker synchronizes processing, partial, successful,
and failed refunds from Stripe; staff must verify existing refunds in Stripe
before issuing another. Configure the Stripe webhook to receive `refund.created`,
`refund.updated`, `refund.failed`, `charge.refund.updated`, and `charge.refunded`
in addition to the existing subscription and checkout events. Notifications
appear in-app and, when configured, by email. See
[`docs/email-notifications.md`](./docs/email-notifications.md).

Older requests without payment details require verification with the member.
Stripe subscription search uses the `user_id` metadata added at checkout;
payments from older unlinked subscriptions may need manual support. Apply
`20261208000000_refund_request_status.sql`,
`20261208010000_refund_request_payment_details.sql`, and
`20261208020000_refund_status_sync.sql` in order before deploying this flow.

The BrewCompanion recipe generator calls a separately hosted Cloudflare Worker.
Its CORS configuration must allow `https://batchlogg.com` before the generator
can be used from the new domain. Deploying the Next.js app does not update that
worker. The desktop shell also requires a new release to use the new domain;
existing installations continue to use their configured URL until updated.

## Localization

English and Norwegian Bokmål are available in the interface. Whenever a change
adds or edits user-facing text, update the English source and every available
translation in `lib/i18n/locales/` in the same change. This includes headings,
buttons, labels, placeholders, accessibility text, loading and empty states,
success messages, validation, and errors.

- Use `t("English text")` in client components and
  `<TranslatedText text="English text" />` for static text in server components.
- Keep translation keys and placeholders such as `{count}` consistent across
  locales. If you change an English source string used as a key, update its
  translations and usages too.
- Translate what users see, not the values the app stores or sends. Keep IDs,
  enum values, form values, and saved question identifiers stable; translate
  only their display labels.
- Add app-owned API errors to `lib/i18n/apiErrors.ts` and translate them at the
  UI boundary. Use a localized fallback for network or invalid-response errors;
  preserve unknown server diagnostics instead of hiding them.
- Do not translate user-submitted content (such as recipe names, notes, or
  messages) or admin-only screens.
- Run the localization tests before finishing:

  ```powershell
  node --experimental-strip-types --test "lib\i18n\*.test.mjs"
  ```

The tests catch missing locale keys and mismatched placeholders. For the full
translation workflow and guidance on adding another language, see
[`lib/i18n/README.md`](./lib/i18n/README.md).

## Analytics setup

Apply [`supabase/migrations/20261023210000_analytics_tracking.sql`](./supabase/migrations/20261023210000_analytics_tracking.sql), [`supabase/migrations/20261023220000_user_lifecycle_analytics.sql`](./supabase/migrations/20261023220000_user_lifecycle_analytics.sql), and [`supabase/migrations/20261023230000_page_section_analytics.sql`](./supabase/migrations/20261023230000_page_section_analytics.sql) to the Supabase database to enable aggregate traffic, first-batch conversion, and account-retention analytics. Page views are stored only as daily counts by top-level section.
