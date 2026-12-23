# Configuration

Environment variables (defaults in `backend/src/main/resources/application.yml`):

| Variable | Default | |
|---|---|---|
| `PORT` | `8097` | HTTP port |
| `KAFKA_BOOTSTRAP_SERVERS` | `localhost:19092,localhost:29092,localhost:39092` | the shared local Kafka |
| `EDS_TOPIC` | `card-swipes` | topic to consume |
| `EDS_TOPIC_PARTITIONS` | `3` | used only when EDS creates the topic |
| `EDS_TOPIC_REPLICATION` | `3` | used only when EDS creates the topic |
| `EDS_GROUP_ID` | `eds` | consumer group |
| `EDS_CONCURRENCY` | `3` | consumer threads (one per partition is best) |
| `SPRING_DATASOURCE_URL` / `_USERNAME` / `_PASSWORD` | none | the PostgreSQL database: in kind from the Secret `eds-db` (pgaas-agent), locally from `scripts/pgaas-db.sh` |
| `EDS_DB_POOL_MAX` | `10` | connection pool size |
| `EDS_SEED_CARDS` | `true` | seed the test cards into an empty database |
| `EDS_ADMIN_USERNAME` / `EDS_ADMIN_PASSWORD` | `admin` / empty | admin login created at start when missing; required when there are no logins |
| `EDS_VIEWER_USERNAME` / `EDS_VIEWER_PASSWORD` | `viewer` / empty | optional viewer login, created the same way |
| `EDS_SESSION_IDLE_MINUTES` | `60` | session ends after this long without requests |
| `EDS_SESSION_MAX_HOURS` | `12` | … or this long after sign-in |
| `EDS_SECURE_COOKIE` | `false` | mark the session cookie Secure (behind an HTTPS proxy) |
| `EDS_HEIMDALL_CLIENT_SECRET` | empty (off) | EDS's client secret at Heimdall. Set = **Sign in with Heimdall** next to passwords ([security.md](security.md#sign-in-with-heimdall)). In kind from Vault Manager ([vault.md](vault.md)) |
| `EDS_HEIMDALL_CLIENT_ID` | `eds` | EDS's client id at Heimdall |
| `HEIMDALL_ISSUER` | `http://localhost:8196` | Heimdall's address as browsers see it, and the `iss` of its tokens |
| `HEIMDALL_URL` | the issuer | where EDS itself reaches Heimdall for tokens and keys (kind: `http://heimdall.infra-dev.svc.cluster.local:8096`) |
| `EDS_HEIMDALL_ADMINS` / `EDS_HEIMDALL_VIEWERS` | empty | Heimdall account ids (`sub`), comma-separated, that sign in as admin / viewer. Other accounts are refused |
| `EDS_DEV_LOGIN` | `false` | one-click logins on the sign-in page; off everywhere, the `dev` profile included; development only |
| `SPRING_PROFILES_ACTIVE` | | `dev` (`make backend`, docker compose, kind dev): first logins `admin` / `admin-dev-password`, `viewer` / `viewer-dev-password` |

`scripts/pgaas-db.sh` reads `EDS_NS` (default `product-dev`), `PGAAS_NS` (`infra-dev`) and `PGAAS_LOCAL_PORT`
(`15432`, shared with the other apps' scripts).

Ports: backend 8097, kind port-forward 8197, Vite dev server 5175 (proxies `/api` to 8097; `API_TARGET` points it elsewhere). Hawkeye uses
8095 / 5174, so both run side by side.
