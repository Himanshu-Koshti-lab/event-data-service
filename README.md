# EDS — Event Data Service

EDS consumes card swipe events from Kafka and validates each one: does the card exist, is it active, not expired,
is the amount valid and under the card's limit. It saves the result of every swipe (approved, or rejected with a
reason) in PostgreSQL, a database it gets from [PGaas](https://github.com/Himanshu-Koshti-lab/PGaas), and shows how many swipes there were, how many were rejected and why, in a
React UI.

**Watch the video** (64 seconds, with sound):

https://github.com/user-attachments/assets/2182df5c-1c0a-4165-8ef6-7a0e51a607f5

![Dashboard](docs/screenshots/dashboard.png)

- **Dashboard**: swipes, approved, rejected, rejection rate, active cards; swipes over time (approved vs rejected);
  rejections by reason (click one to see those swipes). Window: 15m · 1h · 6h · 24h · all. Refreshes every 2 s.
- **Swipes**: every processed event, newest first, filtered by outcome, reason, card or last four digits; live.
- **Cards**: known cards with their swipe counts; change a card's status (block it, report it lost…) or limit and
  watch its swipes get rejected.
- **Test events** come from [Hawkeye](https://github.com/Himanshu-Koshti-lab/hawkeye)'s **Generate Events** (preset
  *Card swipe (EDS)*): a steady stream at N/s with a share built to be rejected, or N events of one kind.
- **Layout as in Red Skull**: a toolbar with the page title and a consumer strip (topic · group, state, lag,
  processed) and Pause / Resume; the sidebar holds the views (collapse with « or Ctrl+B) and your
  avatar at the top right opens the profile menu (change password, sign out); a status bar shows live polling, the last update and whether actions are on.
- **Sign-in** with two roles, **admin** and **viewer** (read-only): see
  [docs/security.md](docs/security.md).

Stack: Spring Boot 4.2 (Java 25, Spring Kafka, Spring Data JPA, Flyway, PostgreSQL) + React 19 / Vite 8 / TypeScript, the same
design system as Hawkeye.

| Swipes | Cards |
|---|---|
| ![Swipes](docs/screenshots/swipes.png) | ![Cards](docs/screenshots/cards.png) |
| **Users** (admin) | |
| ![Users](docs/screenshots/users.png) | |

**ⓘ About** (top right, or `#about`) shows how an app sends swipes to EDS and reads the approved ones: a moving diagram of who talks to whom, the steps with copyable snippets, code examples and how each call is secured.

| The About page | Who talks to whom, in order |
|---|---|
| ![About: what EDS is and how to connect your app](docs/screenshots/about.png) | ![The moving diagram of the messages between your app and EDS](docs/screenshots/about-flow.gif) |

See all 10 screenshots on one page: [docs/screenshots.md](docs/screenshots.md).

## Run it

Needs Java 25, Node 24, Docker, and the local kind cluster with PGaas. EDS uses the local 3-broker Kafka from the
Hawkeye repo (`HAWKEYE_DIR`, default `../hawkeye`; localhost:19092, :29092, :39092), so Hawkeye can show the
`card-swipes` topic and the `eds` group too.

The database comes from PGaas, through the registry entry `eds/dev`. Once, a PGaas admin issues an app token
(PGaas → Registry → eds/dev), and you deploy EDS to kind, which gets the database:

```sh
make kafka          # start the shared local Kafka (Hawkeye's docker compose)
make pgaas-token    # paste the app token (not echoed)
make deploy         # EDS + pgaas-agent in product-dev; `make port-forward` → http://localhost:8197
```

Then, for development on your machine against the same database (`scripts/pgaas-db.sh` reads the Secret `eds-db`
and port-forwards PGaas's PostgreSQL to localhost:15432):

```sh
make backend     # API on :8097
make frontend    # UI on http://localhost:5175
```

Sign in with the dev profile's logins (`admin` / `admin-dev-password`, `viewer` /
`viewer-dev-password`). For events, start a stream in Hawkeye (**Producer → Generate Events**, preset *Card swipe
(EDS)*, topic `card-swipes`) and watch the dashboard.

Or as one jar (`make build && make run`, http://localhost:8097), or in Docker (`make up` / `make down`), both on the
same PGaas database. `make test` runs the backend tests (one starts its own Kafka and PostgreSQL in Docker) and the
UI type check and lint. Deployment details: [docs/deployment.md](docs/deployment.md).

## Event format

JSON, one event per Kafka record, on the topic `card-swipes`:

```json
{
  "eventId": "7f0c2a6e-3c1b-4a55-9d1e-2b8f0f6a9c11",
  "cardNumber": "4111111111111111",
  "expiry": "08/29",
  "amount": 1250.00,
  "currency": "INR",
  "merchant": "Corner Grocery",
  "merchantCategory": "5411",
  "terminalId": "T-1001",
  "timestamp": "2026-12-12T10:15:00Z"
}
```

`expiry`, `merchantCategory`, `terminalId` and `timestamp` are optional. Validation and the rejection reasons are in
[docs/validation.md](docs/validation.md).

## Approved swipes: `card-swipes-approved`

Every swipe EDS approves is published to `card-swipes-approved` as the event `card-swipe-approved` v1, registered in
[ERS](https://github.com/Himanshu-Koshti-lab/event-register-service) as a **Kafka direct** producer registration:
EDS writes Kafka itself (no ERS call per swipe) and asks ERS every minute whether it still may. Downstream apps such
as [Falcon](https://github.com/Himanshu-Koshti-lab/falcon) register in ERS as consumers of that event.

```json
{"swipeId": "8812", "eventId": "7f0c2a6e-…", "cardLast4": "1111", "amount": 1250, "currency": "INR",
 "merchant": "Corner Grocery", "merchantCategory": "5411", "terminalId": "T-1001",
 "swipedAt": "2026-12-12T10:15:00Z", "approvedAt": "2026-12-12T10:15:00.120Z"}
```

Headers `ers-event`, `ers-version` and `ers-producer: eds`; the Kafka key is the `eventId`. No full card number:
EDS never keeps one.

- **Nothing approved is lost.** The swipe table is the outbox: a swipe is saved first, published afterwards, and
  marked published once Kafka acknowledged it. A stop in between sends it again, so consumers drop repeats by
  `swipeId`.
- **Only while ERS approves.** Without `EDS_ERS_KEY`, or once ERS revokes the registration, swipes are still
  validated and saved; approved ones wait in the outbox (backlog in the status bar) and go out when ERS approves.
- **A database outage loses nothing.** EDS retries the same record (1 s, 2 s, … up to every 30 s) until the database
  is back instead of skipping it; the UI shows *Waiting for the database*. Kafka keeps the records meanwhile. A record
  EDS cannot process for another reason goes to `card-swipes.eds.dlt` after 4 tries, with the error in its headers.

## Docs

- [Validation rules and rejection reasons](docs/validation.md)
- [ERS key and Heimdall secret from Vault Manager](docs/vault.md)
- [Sign-in and roles](docs/security.md)
- [Architecture and data model](docs/architecture.md)
- [Deployment to kind and the PGaas database](docs/deployment.md)
- [Configuration](docs/configuration.md)
- [HTTP API](docs/api.md)
- [Changelog](CHANGELOG.md)
