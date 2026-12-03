# Security

This document covers the eight threats from `docs/Rota-PRD.md` section 5.1. For each threat: the attack in plain words, how Rota handles it, and where the proof is.

## Threats

### 1. Stolen access token

**Attack in plain words:** Someone steals a user's access token (the short-lived key the app sends on requests) and uses it to act as that user.

**How Rota handles it:** Access tokens are JWTs signed with `JWT_ACCESS_SECRET`, short-lived (15 minutes by default), and verified on every protected request in `server/src/middleware/auth.ts`. The app stores tokens in expo-secure-store, not AsyncStorage (`app/src/features/auth/tokenStorage.ts`). The server never trusts role/team claims from the client; it loads the user and checks membership from the database.

**Proof:** `server/src/modules/auth/auth.test.ts` (access token verification/expiry cases), `app/src/features/auth/tokenStorage.test.ts`, decision `docs/decisions/0012-password-hashing-and-access-tokens.md`, decision `docs/decisions/0016-app-token-storage-and-refresh.md`. Known limit: access tokens remain valid until expiry after logout (see Known limits).

### 2. Stolen or replayed refresh token

**Attack in plain words:** Someone steals a refresh token, or copies an old one, and tries to exchange it for new access tokens.

**How Rota handles it:** Refresh tokens are random opaque values; only SHA-256 hashes are stored (`server/src/lib/refreshToken.ts`, `server/src/modules/auth/repository.ts`). On refresh, the token is consumed atomically (`UPDATE ... WHERE used_at IS NULL ... RETURNING`). A reused/old token returns 401 and revokes the whole token family. Logout-all revokes all refresh tokens for the user. Tokens are rotated on every use.

**Proof:** `server/src/modules/auth/auth.test.ts` (refresh rotation, reuse rejection, family revocation, logout-all cases), decision `docs/decisions/0015-refresh-token-rotation.md`.

### 3. Staff calling manager endpoints directly

**Attack in plain words:** A staff user bypasses the app UI and calls an owner/manager API endpoint directly (for example with Postman/curl).

**How Rota handles it:** Every protected team route checks the user's membership and role from the database using `requireTeamRole` (`server/src/middleware/teamRole.ts`). UI hiding is convenience only; the server enforces the PRD permission matrix. Staff cannot create/edit/delete shifts, approve/reject swaps, manage members/invites, or perform owner billing actions.

**Proof:** `server/src/modules/teams/permissions.test.ts` (RBAC matrix coverage, including staff forbidden on manager/owner routes), route guards in `server/src/modules/shifts/routes.ts`, `server/src/modules/swaps/routes.ts`, `server/src/modules/teams/routes.ts`, `server/src/modules/billing/routes.ts`.

### 4. Cross-team data access

**Attack in plain words:** A user from Team A tries to read or change Team B's shifts, members, feed, swaps, or billing by guessing IDs.

**How Rota handles it:** Team routes require membership lookup by `team_id` and user; missing membership returns 404/403 as appropriate. Team-scoped repositories/services take `teamId` and query by team. Sharded data is routed by `team_id` through the shard directory (`server/src/db/shard.ts`, `server/src/db/shardDirectory.ts`), keeping team data isolated.

**Proof:** `server/src/modules/teams/permissions.test.ts` (non-member gets 404/not found behavior on team routes), `server/src/db/shard.test.ts`, `server/src/db/shardJobs.test.ts`, `server/scripts/shard-check.ts` (real two-shard proof when `SHARD_B_URL` is set), `docs/SHARDING.md`, decision `docs/decisions/0034-directory-based-sharding.md`.

### 5. Secrets extracted from the app bundle

**Attack in plain words:** Someone unpacks the mobile app and looks for API keys, database passwords, or payment secrets.

**How Rota handles it:** Secrets live only in server environment variables. The app only uses public `EXPO_PUBLIC_` variables for non-secret config (API URL, Google web client ID). Payment provider secret keys and webhook hashes are server-only. `.env.example` contains names only; `.env` files are ignored and checked by `scripts/verify.mjs`.

**Proof:** `scripts/verify.mjs` secret scans/env-ignore checks, `.env.example`, `app/src/api/apiUrl.test.ts`, `app/src/features/auth/googleSignIn.ts`/tests (public client ID only), README "Public environment variables" section.

### 6. Brute force on login and reset

**Attack in plain words:** An attacker tries many passwords or reset/invite attempts quickly.

**How Rota handles it:** Redis fixed-window rate limits protect auth and sensitive endpoints (`server/src/middleware/rateLimit.ts`). Login, signup, refresh, forgot/reset password, invite creation/accept, payment start/quote, and expensive list endpoints have limits. Rate limits fail closed (503) when Redis is unavailable, except the billing webhook route has the documented narrow fail-open-on-Redis-unavailable behavior for delivery reliability.

**Proof:** `server/src/middleware/rateLimit.test.ts`, `server/src/middleware/newRateLimits.test.ts`, `server/src/modules/auth/auth.test.ts`, `server/src/modules/auth/reset.test.ts`, decisions `docs/decisions/0013-rate-limits-fail-closed.md`, `docs/decisions/0029-billing-webhook-failure-and-proof-data.md`.

### 7. Forged or replayed payment webhooks

**Attack in plain words:** An attacker sends a fake webhook, or replays a real webhook, to mark a payment as paid without real money.

**How Rota handles it:** Flutterwave webhooks are verified by `verif-hash` before body parsing/storage (`server/src/modules/billing/webhook.ts`, provider in `server/src/providers/payments/flutterwave.ts`). Events are stored with a unique event key, duplicates are detected, and processing is queued in BullMQ. The worker verifies the transaction with Flutterwave and checks `tx_ref`, integer cents, and currency before applying payment effects. Webhook body status/amount/currency are not trusted for money decisions.

**Proof:** `server/src/modules/billing/webhook.test.ts`, `server/src/modules/billing/worker.test.ts`, `server/src/providers/payments/flutterwave.test.ts`, `server/scripts/billing-pipeline-check.ts`, decision `docs/decisions/0029-billing-webhook-failure-and-proof-data.md`.

### 8. Double payment from retries

**Attack in plain words:** A network retry, duplicate webhook delivery, or repeated checkout request causes the same payment effect to be applied twice.

**How Rota handles it:** Payment requests require idempotency keys (`server/src/modules/billing/idempotency.ts`). Repeating the same key with the same request returns the stored result; conflicting reuse is rejected. Webhook event IDs/keys are deduped in `webhook_events`. The worker applies verified payments through guarded payment apply logic and append-only ledger rows; duplicate/replayed events do not create extra paid effects.

**Proof:** `server/src/modules/billing/idempotency.test.ts`, `server/src/modules/billing/idempotency.behavior.test.ts`, `server/src/modules/billing/webhook.test.ts`, `server/src/modules/billing/worker.test.ts`, `server/src/modules/billing/paymentApply.test.ts`, `server/scripts/billing-pipeline-check.ts`.

## Known limits

- **Access tokens stay valid for up to 15 minutes after logout.** Access tokens are short-lived JWTs and are not stored in a server-side revocation blacklist. Revoking refresh tokens stops new access tokens from being minted, but an already-issued access token can work until it expires.
- **The free Render plan sleeps.** After idle time, the first request can be slow while the service wakes up. A startup catch-up job helps billing maintenance after wake.
- **Webhook `verif-hash` is a shared secret, so we always verify the transaction with the API.** The hash proves the sender knew the shared secret, but Rota still verifies the transaction with Flutterwave and checks amount/currency/tx_ref before marking paid.
- **The read pool points at the primary unless `DATABASE_READ_URL` is set.** Without a real replica, read/write routing still works logically but uses the same primary database.
- **Email is not sent in production (reset links log only in development).** Password reset/invite flows generate tokens and links; development email sender logs reset links, and production email delivery is not fully wired.
