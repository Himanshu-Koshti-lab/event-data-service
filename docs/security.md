# Sign-in and roles

EDS has its own logins, kept in its PostgreSQL database, with the same design as PGaas.

![Sign-in](screenshots/login.png)

## Roles

| | viewer | admin |
|---|:-:|:-:|
| Dashboard, swipes, cards, consumer status | ✓ | ✓ |
| Change a card's status or limit, add cards | | ✓ |
| Clear swipe history | | ✓ |
| Pause / resume the consumer | | ✓ |
| Manage logins (add, role, reset password, delete) | | ✓ |
| Change your own password | ✓ | ✓ |

The server enforces this (viewers may only `GET` under `/api`); the UI also hides what a viewer cannot do. EDS always
keeps at least one admin.

## First logins

On start, EDS creates the logins configured by `EDS_ADMIN_PASSWORD` (role admin, username `EDS_ADMIN_USERNAME`,
default `admin`) and `EDS_VIEWER_PASSWORD` (role viewer, username `EDS_VIEWER_USERNAME`, default `viewer`) when those
usernames do not exist yet. An existing login is never changed by this; change passwords in the UI. With no logins at
all and no `EDS_ADMIN_PASSWORD`, EDS does not start.

## Dev login

`EDS_DEV_LOGIN=true` lists the configured admin and viewer, with their passwords, on the sign-in page for one-click
sign-in, but only while each password still matches. **It is off everywhere**: not the jar, the image, the `dev`
profile (`make backend`, docker compose) or the kind dev overlay (which runs the `dev` profile). The `dev` profile only
sets the first logins `admin` / `admin-dev-password` and `viewer` / `viewer-dev-password` for a new database.
**Development only**: never turn dev login on where others can reach EDS.

## Sign in with Heimdall

With `EDS_HEIMDALL_CLIENT_SECRET` set, the sign-in page also offers **Sign in with Heimdall** (OpenID Connect,
authorization code with PKCE, via Spring Security `oauth2Login`; Spring checks the ID token's RS256 signature, issuer,
audience, nonce and expiry). Passwords keep working.

- The role comes from the Heimdall account id (`sub`): `EDS_HEIMDALL_ADMINS` → admin, `EDS_HEIMDALL_VIEWERS` → viewer.
  Any other account is refused, and the sign-in page shows its id for an admin to add. Taking an id off the lists
  removes its login at its next attempt; until then its sessions run out as usual.
- The first sign-in creates a login named after the account's email, marked as a Heimdall login (`heimdall_sub`), with
  no password (`password_hash` is `!`, which no bcrypt check matches). Its role is set again from the lists at every
  sign-in, so the Users page shows it with a *Heimdall* tag and no role or password controls. If a password login
  already has that name, the Heimdall sign-in is refused.
- After the sign-in the user gets an ordinary `EDS_SESSION` (SameSite=Lax for this one, since it is set at the end of a
  navigation that started at Heimdall). Spring's HTTP session (`EDS_OIDC`) only holds the sign-in while the browser
  is at Heimdall and is dropped afterwards.
- Sign out ends only the EDS session; Heimdall asks "Continue as …?" next time.

Setup: register a confidential app `eds` at Heimdall (My apps) with the redirect URIs
`http://localhost:8197/login/oauth2/code/heimdall` (kind), `http://localhost:8097/...` and `http://localhost:5175/...`
(local). In kind, store the client secret in Vault Manager ([vault.md](vault.md)); for local runs, `make heimdall-secret`.

## How it works

- **Passwords**: bcrypt (cost 12), 12 to 72 bytes. Five wrong passwords in a row lock a login for 15 minutes;
  an admin's password reset unlocks it. A wrong username takes as long as a wrong password.
- **Passwords never travel in plain text**, even on plain HTTP: the browser fetches `/api/auth/challenge` (an RSA
  public key and a single-use nonce, valid 60 s), encrypts `nonce + "\n" + password` with RSA-OAEP / SHA-256 (Web
  Crypto) and sends only that. The nonce is burnt on use, so a captured request cannot be replayed. Plain-text
  `password` fields are refused. The key pair and nonces are in memory (one EDS instance); a restart makes a new key.
- **Sessions**: a random 256-bit token in the `EDS_SESSION` cookie (HttpOnly, SameSite=Strict, Secure on HTTPS or
  with `EDS_SECURE_COOKIE=true`). The `login_session` table holds only its SHA-256. A session ends after 60 minutes
  without requests or 12 hours after sign-in (`EDS_SESSION_IDLE_MINUTES`, `EDS_SESSION_MAX_HOURS`), on sign-out, on a
  password change (other devices) or when the login is deleted.
- **CSRF**: double-submit cookie (`XSRF-TOKEN` cookie, `X-XSRF-TOKEN` header) on every change.
- **Public without sign-in**: the UI's static files (no data), `/api/auth/{csrf,challenge,login,logout,dev-accounts}`
  and `/actuator/health`. Other actuator endpoints need an admin.
