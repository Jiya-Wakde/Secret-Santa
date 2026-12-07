# My Santa

A mobile-first Secret Santa PWA with the existing Christmas artwork, stationery styling, responsive layouts, and footer preserved. The app now uses Supabase Auth, PostgreSQL/RLS, transactional RPCs, Realtime mailbox updates, and a Web Push Edge Function.

## Requirements

- Node.js 20 or newer
- Supabase project
- Supabase CLI for migration deployment and database tests
- Docker Desktop only if you choose to run the local Supabase database; it was not installed by this implementation
- SMTP provider for verification and password-reset mail to non-team users
- VAPID public/private keys for browser push

## Frontend setup

1. Copy `.env.example` to `.env`.
2. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from the intended Supabase project.
3. Optionally set `VITE_VAPID_PUBLIC_KEY` to the public VAPID key. Do not use a service-role or secret key in any `VITE_*` variable.
4. Install dependencies with `npm install`.
5. Start the app with `npm run dev`.
6. Run `npm test` for local migration/client contract tests and `npm run build` for the production bundle.

The app keeps Auth sessions in browser storage using Supabase Auth persistence. Protected screens require a current session and confirmed email. Database policies also check the current Auth user’s `email_confirmed_at` value.

## Supabase Dashboard configuration

Before applying the migration:

- Confirm this is the intended My Santa project and back it up.
- Under Auth > Providers > Email, enable email signups and require email confirmation.
- Configure a custom SMTP provider and sender identity. The default testing sender is not suitable for inviting all friends.
- Add local and production app URLs to Auth’s allowed redirect URLs, including `/auth/callback` and `/reset-password`.
- Under API settings, expose `public` and `graphql_public` only. Do **not** expose the `private` schema. The repository’s `supabase/config.toml` configures the local CLI schema list; check the hosted Dashboard separately.
- Ensure Realtime is enabled for `public.messages`. The migration adds it to `supabase_realtime` when that publication exists.

The migration has not been applied to any remote project by this implementation.

## Database migration

Use the Supabase CLI with the actual project ref from the Dashboard:

```powershell
npx supabase login
npx supabase link --project-ref <YOUR_SUPABASE_PROJECT_REF>
npx supabase migration list --remote
npx supabase db push --dry-run --remote
```

Review the target, existing migration history, backup, and dry-run output before the mutation step. Only after that review, apply the migration with:

```powershell
npx supabase db push --remote
```

Do not run the final command against a project you have not confirmed. The migration is versioned and should be deployed through the CLI, not pasted into the remote SQL editor, so migration history remains consistent.

For the pgTAP schema smoke test, use a local Supabase database and run `npx supabase test db`. That local database path requires Supabase CLI and Docker. The implementation did not install either.

## Web Push

The Edge Function is `supabase/functions/push-notifications/index.ts`. Before deploying it, set these Edge Function secrets in the intended project:

- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `VAPID_SUBJECT` (a valid `mailto:` or HTTPS contact URI)
- `ALLOWED_ORIGINS` (comma-separated exact origins, including local development and the production Vercel origin)

Supabase supplies `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` in the Edge Function runtime. The service-role key is used only server-side. Push content is generic and contains neither letter text nor sender identity.

Deploying the Edge Function is a separate remote action and has not been done:

```powershell
npx supabase functions deploy push-notifications
```

## Vercel

The Vercel rewrite routes client-side paths back to `index.html`. Configure these frontend environment variables in Vercel:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_VAPID_PUBLIC_KEY` (optional until Web Push is configured)

Do not configure service-role keys as frontend variables. Production deployment has not been performed.

## Data and authorization

- Profiles contain display names only; addresses live in `private_addresses`.
- An Auth insert trigger creates a profile and private address transactionally, then removes address fields from user metadata. Trigger failure rolls back signup.
- Group creation, joining, readiness, draw start, packet opening, address reveal, letter send, and read-state updates use authenticated PostgreSQL RPCs.
- The draw assigns a complete random derangement before envelopes are opened. Uniqueness/check constraints enforce one giver row, unique recipients, unique claimed packets, and no self-assignment.
- Assignment reads are limited to the current giver after their packet is claimed. The host has no mapping-wide policy.
- Recipient-facing messages omit sender identity. Sender audit rows are private, and composite foreign keys tie an audit record to the exact message, group, recipient, and assignment.
- Direct client writes to group, draw, address, message, audit, and subscription data are denied. The Edge Function validates JWTs before managing subscriptions or sending generic push notices.

## Current validation limits

The frontend production build and local Vitest migration-contract tests can run without a connected Supabase database. The pgTAP smoke test, live Auth flow, RLS behavior, RPC concurrency tests, Realtime delivery, and Web Push delivery require a configured Supabase environment and have not been verified against the hosted project. Do not treat the SQL migration as production-applied until those checks pass.

## Main paths

- `src/main.jsx` — routes and preserved Christmas UI connected to Supabase
- `src/services/authService.js` — Auth registration, verification, session actions, reset
- `src/services/santaService.js` — RPC calls, group data, Realtime, mailbox and push invocation
- `src/supabase.js` — publishable-key-only browser client
- `supabase/migrations/` — versioned PostgreSQL schema, RLS and transactional RPCs
- `supabase/functions/push-notifications/` — authenticated Web Push operations
- `supabase/tests/` — pgTAP smoke test
- `src/sw.js` — PWA precache and generic push notifications

# Secret-Santa
