# Changelog

## 4.5.0 — 2026-12-23
### Changed
- **Full name in Kubernetes: `event-data-service`** (was `eds`). The Deployment, Service, container, image, ServiceAccount and labels, and
  `event-data-service-pgaas-agent` (was `eds-pgaas-agent`). The Vault Manager application is `event-data-service` too.
- Unchanged on purpose: the PGaas app name `eds` (it names the database), the `eds-…` Secrets, the Kafka group `eds`, the Heimdall
  client id and the settings `EDS_…`. No data moves.
- Upgrading a cluster that has the old names: see [docs/vault.md](docs/vault.md) for the vault, change the PGaas registry address,
  deploy, then delete the old Deployment, Services, ServiceAccount, Role and RoleBinding.

## 4.4.0 — 2026-12-23
### Added
- **ERS key and Heimdall client secret from Vault Manager.** In kind, the `vault-agent` init container reads them each time
  the pod starts, with the pod's own ServiceAccount token: no vault credential is stored. Setup: `docs/vault.md`.

### Changed
- **The pod's ServiceAccount is now `eds`** (was `eds-pgaas-agent`), named after the app. The Service, Role and RoleBinding
  `eds-pgaas-agent` keep their names, so the PGaas registry entry is unchanged. `make deploy` removes the old account.
- In kind, a new EDS pod does not start when the vault is down, refuses access or lacks a key. The Secret `eds-ers-key` is
  no longer used, and `make heimdall-secret` now only serves `make backend`.

## 4.3.1 — 2026-12-23
### Changed
- **Bolder text.** The base font weight is 500 instead of 400, so body text no longer looks faint.

## 4.3.0 — 2026-12-22
### Added
- **About** (`ⓘ About` at the top right, `#about`): how an app sends swipes to EDS and reads the approved ones. A moving diagram plays the messages
  between your app and EDS in order, followed by the steps with copyable snippets, code examples and a
  who-talks-to-whom table. No API change.

### Removed
- **Dark theme.** EDS is light only: the Dark / Light switch is gone from the login page and the profile menu,
  and a saved `eds.theme` choice is ignored.

## 4.2.0 — 2026-12-19
### Changed
- **Ocean-blue palette.** The accent is now the shared scale `#0077b6 #0096c7 #00b4d8 #48cae4 #90e0ef #ade8f4
  #caf0f8` (cyan on dark with dark text on solid buttons, deep ocean blue on light), like Vault Manager 2.5.0.
  Highlights, glows, the avatar and the favicon follow it; status colours are unchanged.
- **Light theme by default.** Until you pick one with the Dark / Light switch, the app opens in the light theme
  (it used to follow the system setting). A saved choice is kept.

## 4.1.0 — 2026-12-19

### Changed
- **Full width.** The views use the whole window, as in Red Skull: no padding and no frames round the content. The
  stats, the cards of a page and the two columns are split by thin lines instead of gaps.

## 4.0.0 — 2026-12-18

### Breaking
- **The test generator moved to Hawkeye.** The *Test generator* screen, `/api/dev/generator/*` and `EDS_DEV_GENERATOR`
  are gone. Test card swipes now come from Hawkeye's **Generate Events** (sidebar → Producer, preset *Card swipe (EDS)*,
  topic `card-swipes`): the same 13 scenarios, the same test cards and the same record key (a hash of the card number),
  plus streams per topic that keep running with the page closed. EDS still seeds the test cards. The integration test
  keeps sending one event of each rejection kind, built by the same event builder, now in test code.

### Changed
- **kind dev runs the Spring profile `dev`** (`SPRING_PROFILES_ACTIVE=dev` in `deploy/overlays/dev/`), and **quick login
  is off**: the sign-in page no longer lists logins with their passwords, in kind or locally. The new `dev` profile
  (`application-dev.yml`, used by `make backend` and docker compose too) only sets the first logins `admin` /
  `admin-dev-password` and `viewer` / `viewer-dev-password` for a new database. `EDS_DEV_LOGIN=true` still turns quick
  login on for a local run.

### Upgrading
- Drop `EDS_DEV_GENERATOR` from your environment (it is ignored now). For test events use Hawkeye 1.0.0's **Generate
  Events**; in kind, Hawkeye's dev overlay turns on `HAWKEYE_GENERATOR`.
- Scripts that called `/api/dev/generator/*` get 404 now: produce to `card-swipes` directly, or call Hawkeye's
  `/api/clusters/{id}/generator`.
- Sign in with a password or Heimdall: the sign-in page no longer lists the dev logins. For the old one-click list on a
  local run, set `EDS_DEV_LOGIN=true`.

## 3.2.0 — 2026-12-18

### Changed
- **Profile menu at the top right.** Your avatar at the right end of the top bar opens a menu with who you are (name,
  role, what it may do), the **Dark / Light** switch, **Change password** (**Account** for Heimdall users) and
  **Sign out**. It closes on Escape or a click elsewhere. The sidebar no longer has the session block at its foot
  (nor the collapsed rail's avatar, theme and sign-out icons): it is the views only.

## 3.1.0 — 2026-12-18

### Added
- **Sign in with Heimdall** next to the password login (OpenID Connect, Spring Security oauth2Login, PKCE). On when
  `EDS_HEIMDALL_CLIENT_SECRET` is set. Roles by Heimdall account id (`EDS_HEIMDALL_ADMINS` / `_VIEWERS`); other
  accounts are refused with their id shown. The first sign-in creates a passwordless login named after the email
  (migration: `app_user.heimdall_sub`, usernames up to 254 characters); the Users page tags it *Heimdall*.
  `GET /api/auth/options`, `provider` in `/api/auth/me`, optional Secret `eds-heimdall`, `make heimdall-secret`.

## 3.0.0 — 2026-12-13

Major release: EDS publishes every swipe it approves to `card-swipes-approved`, the start of the EDS → Falcon chain, and no longer loses swipes while its database is down.

### Breaking
- **A database outage now holds the partition** instead of skipping records: while PostgreSQL is down nothing
  after the waiting record is processed, and lag grows until it is back. Before, those swipes were lost.
- New topics `card-swipes-approved` (created by ERS) and `card-swipes.eds.dlt` (created by EDS at start-up), and
  Flyway V2 on start-up.

### Added
- **Approved swipes are published** to `card-swipes-approved` (event `card-swipe-approved` v1 in ERS): swipeId,
  eventId, cardLast4, amount, currency, merchant, merchantCategory, terminalId, swipedAt, approvedAt, with the ERS
  headers. EDS writes Kafka itself and only while ERS says its DIRECT producer registration is approved (checked
  every minute, `EDS_ERS_KEY` from Secret `eds-ers-key`, `make ers-key`). The swipe table is the outbox
  (`published_at`, Flyway V2), so a crash never loses an approval; swipes approved before this release are marked
  published. Status bar: where they go, ERS state and backlog (`GET /api/publish`).
- **Dead-letter topic** `card-swipes.eds.dlt` for records EDS cannot process for a reason of its own, instead of
  dropping them. The status bar counts them.

### Fixed
- **A database outage no longer loses swipes.** EDS gave up on a record after 3 tries a second apart and moved on, so
  every swipe that arrived while PostgreSQL was down for more than about 3 s was skipped for good. It now retries the
  same record until the database is back (1 s doubling to 30 s) and shows *Waiting for the database*.

## 2.1.1 — 2026-12-13

Patch release: docs only, no code changes.

### Changed
- Every screenshot in `docs/screenshots` retaken on 2.1.0 (sign-in, dashboard, swipes, cards, test generator, users);
  the README has a screenshot table and describes the Red Skull layout.

## 2.1.0 — 2026-12-13

Minor release: the UI takes the Red Skull layout. No API, database or deploy changes.

### Changed
- Layout as in Red Skull: one toolbar with the page title and a consumer strip (topic and group, state, lag, processed), the Pause button on the right, and a status bar at the bottom (live polling, last update, refresh, actions on or read-only).
- The sidebar keeps only the views and the signed-in session, now pinned to the bottom; the consumer box moved to the strip. Collapse with « or Ctrl+B (the [ key still works).
- The dashboard drops its Consumer lag tile: lag is in the strip.

## 2.0.0 — 2026-12-13

Major release: EDS moves from H2 to PostgreSQL from PGaas and runs in the kind cluster, with its Kafka in kind and
the PGaas agent as a sidecar.

### Breaking
- **H2 is gone: the database is PostgreSQL from PGaas** (registry entry `eds/dev`, database
  `eds-dev-host-request-db`). Flyway owns the schema (`db/migration`, history table `eds_schema_history`); Hibernate
  only validates it. Nothing is copied from an H2 file: stats and cards start fresh. `EDS_DB_URL`, `EDS_DB_USER`,
  `EDS_DB_PASSWORD` and `EDS_H2_CONSOLE` are gone; the connection comes from `SPRING_DATASOURCE_*`.
- **Local runs use the same database** through a port-forward (`scripts/pgaas-db.sh`, sourced by `make backend`,
  `make run` and `make up`), so a kind deploy (`make deploy`) is needed once first. `docker compose` uses the host
  network.

### Added
- **kind deploy** in `product-dev` (Kustomize: `deploy/base` + `deploy/overlays/dev`), with `make pgaas-token`,
  `make deploy`, `make status`, `make port-forward` (http://localhost:8197) and `make undeploy`. Dev turns on the
  test generator and one-click dev login.
- Tests run on a Testcontainers PostgreSQL 17.

### Changed
- **pgaas-agent is a sidecar in EDS's pod** instead of a Deployment of its own, as in Falcon. Only the agent container
  gets a Kubernetes token (projected volume); the app has none. The agent listens on 9080 inside the pod; the Service
  `eds-pgaas-agent` keeps its name and port 8080, so the PGaas registry entry is unchanged. `make deploy` removes the
  old agent Deployment; agent logs: `kubectl logs deploy/eds -c pgaas-agent`.
- Kafka in kind: the dev overlay uses the Strimzi Kafka in `infra-dev` (`kafka-kafka-bootstrap.infra-dev.svc:9092`,
  deployed from the Hawkeye repo) instead of the Docker brokers attached to the kind network. `make kafka-kind` is
  replaced by `make kafka-ready`, which `make deploy` runs first. Local runs keep the Docker brokers.

## 1.0.0 — 2026-12-12

First major release: card swipe validation from Kafka, the stats UI, and sign-in.

- Sign-in, same design as PGaas: logins in H2 with bcrypt hashes, two roles (**admin**: everything; **viewer**:
  read-only), sessions in the database (hashed tokens, idle and absolute timeouts), passwords sent only encrypted
  (RSA-OAEP with a single-use nonce), CSRF protection, lockout after 5 wrong passwords.
- First admin and viewer from `EDS_ADMIN_PASSWORD` / `EDS_VIEWER_PASSWORD`; EDS refuses to start without any login.
- One-click dev login on the sign-in page (`EDS_DEV_LOGIN`, on in `make backend` and docker compose).
- Users screen for admins (add, change role, reset password, delete) and a change-password screen for everyone.
- The UI hides admin-only controls from viewers; the API returns 403 for them.

## 0.1.0 — 2026-12-12

First version.

- Consumes card swipe events from Kafka (`card-swipes`, group `eds`) and validates them: format, duplicate event,
  card number (Luhn), unknown card, card status, expiry, amount, per-swipe limit.
- Saves every outcome with its reason in H2; card numbers are stored only as a hash and last four digits.
- Dashboard (totals, rejection rate, lag, swipes over time, rejections by reason), Swipes, Cards (change status and
  limit, add cards) and a test generator.
- Pause / resume the consumer; consumer lag per partition.
- Unit tests for the rules; an integration test through a real Kafka (Testcontainers).
