# Spido launch and integration guide

## What is implemented

Spido is a Next.js workspace with Supabase Auth, authenticated and RLS-scoped
API routes, contacts and consent records, conversation history, campaigns,
template management, private media storage, analytics, settings, and a
signature-verified Meta WhatsApp webhook. Real provider behavior requires your
own Supabase project, Meta Business assets, credentials, and deployment setup.

The app also has a local-only demo login. Demo data is not production
authentication, and the demo login is rejected in production. Do not deploy a
production site with Supabase credentials missing.

## Required accounts and credentials

### Supabase setup

1. Create a Supabase project and configure its Auth email/password provider.
2. In **Project Settings → API**, copy the project URL and publishable key.
3. In the Supabase SQL editor, run the complete [`supabase/schema.sql`](./supabase/schema.sql).
   It creates the tables, indexes, RLS policies, storage bucket, and campaign
   recipient claim function used by the app.
4. Create the single owner account under **Authentication → Users**. Use that
   email and password on Spido's sign-in page.
5. Copy that user's UUID and set `SUPABASE_OWNER_USER_ID`. The Meta webhook
   uses this owner ID to associate inbound events with the single-owner
   workspace.
6. Add the project URL and publishable key to the environment variables below.
   The service-role key is only needed by the webhook and must stay server-side.

### Meta WhatsApp Cloud API

1. Create a Meta Business Portfolio and developer app, add the WhatsApp product,
   and connect a WhatsApp Business Account and business phone number.
2. Start with Meta's test number. For production, create a system-user token
   with the required WhatsApp permissions and assign it to the correct
   WhatsApp Business Account.
3. Configure the WhatsApp access token, phone number ID, business account ID,
   app secret, webhook verify token, and Graph API version as server-side
   environment variables. Never use a `NEXT_PUBLIC_` prefix for secrets.
4. Deploy Spido at its final HTTPS URL. In Meta's app webhook settings, use
   `https://YOUR_DOMAIN/api/webhooks/whatsapp`, enter the same verify token,
   and subscribe to the `messages` field. Incoming messages and status updates
   are authenticated with `X-Hub-Signature-256`.
5. Sync templates from the Templates page. Meta-reviewed and approved templates
   are required to start business-initiated conversations and for campaigns.

WhatsApp policies still apply: only message people who gave valid, explicit
consent; keep a reliable record of its source and time; honor opt-outs; use
approved templates outside the customer-service window; and follow applicable
privacy and marketing laws. Importing a number does not grant consent.

## Environment variables

Copy `.env.example` to `.env.local` for local development. Set the equivalent
values in your hosting provider's secret/environment-variable settings for
deployment:

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | Public HTTPS site URL; used to display the webhook URL |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase publishable/anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key used to process signed Meta webhooks |
| `CRON_SECRET` | Random server-only bearer secret for the Vercel background worker (minimum 32 characters) |
| `SUPABASE_OWNER_USER_ID` | UUID of the single Supabase Auth owner |
| `WHATSAPP_ACCESS_TOKEN` | Server-only Meta system-user access token |
| `WHATSAPP_APP_ID` | Meta app ID used to upload image/video template header samples |
| `WHATSAPP_PHONE_NUMBER_ID` | Meta Cloud API phone number ID |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | WhatsApp Business Account ID |
| `WHATSAPP_APP_SECRET` | Meta app secret used for webhook signature verification |
| `WHATSAPP_VERIFY_TOKEN` | Random token used during Meta webhook verification |
| `WHATSAPP_GRAPH_API_VERSION` | Supported Graph API version, such as `vXX.0` |

`DEMO_LOGIN_ENABLED`, `DEMO_LOGIN_ID`, `DEMO_LOGIN_PASSWORD`, and
`DEMO_SESSION_SECRET` are only for local demo access. Do not enable the demo
login in production. Do not paste secrets into chat or commit `.env.local`.
Rotate any key that has been exposed.

## Run and deploy

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm exec tsc --noEmit
pnpm build
```

For Vercel, import the project, set the build command to `pnpm build`, configure
the environment variables above, and deploy a preview first. Add the deployed
domain to Supabase Auth's allowed redirect URLs. Once the production URL is
known, set `NEXT_PUBLIC_APP_URL` and register the displayed webhook URL in Meta.
Test login, contact creation, consent/opt-out, template sync, and WhatsApp
messages with a test number before sending to real customers.

## Operational limits to understand before launch

- The selected account model is **single owner**. Team invites and role
  management are not implemented.
- Vercel runs `/api/cron/worker` daily around 04:00 UTC on the selected Hobby
  setup. Due scheduled campaigns catch up on that run; each campaign processes
  up to 10 recipients per daily   run. Up to four due campaigns are checked each
  run (Hobby timing can vary within the scheduled hour). This is not precise scheduling; Vercel Pro is needed for a per-minute
  cron schedule. The authenticated owner can still send additional batches
  manually. Each batch rechecks consent and template approval server-side.
  The current audience query is limited to 500 eligible contacts per campaign.
- Inbound text/button bot flows run after a verified incoming WhatsApp message.
  Wait steps resume during the daily worker run on Hobby, while customer replies
  resume button flows immediately. The worker processes up to two queued bot
  runs per daily execution. Only text, button, wait, handoff, and end steps can
  be activated; other palette actions remain draft-only.
- The open inbox refreshes conversations every 10 seconds and shows in-app
  message alerts while the workspace is open. Native push, email, and alerts
  while the browser is closed are not implemented.
- Apply the current `supabase/schema.sql` before deploying these workers. It
  adds the automation-run queue, the human-handoff marker, and service-role-only
  claim functions.
- Campaign sends are not fully transactional across Meta and Supabase. If Meta
  accepts a message but Spido cannot persist its delivery record, the recipient
  remains in a processing state to avoid accidentally sending a duplicate.
  Reconcile that recipient with Meta before attempting a retry.
- The integration page does not accept or store credentials in the browser.
  Configure secrets in `.env.local` or your deployment provider.
- Set `CRON_SECRET` in Vercel's project
  environment variables. Generate a random value with at least 32 characters.
- Vercel Hobby cron runs once per day with up to an hour of timing variance.
  Use a paid Vercel plan or another scheduler if your business requires
  near-time campaign sends or wait-step execution.
- A privacy policy, terms, support contact, incident response, data retention
  and deletion process, backups, and provider-specific production review are
  still the site owner's responsibility.
