# Deployment (kind)

EDS runs in the local kind cluster (`learn`) in the namespace **product-dev**, next to TaskManager. Manifests are
Kustomize: `deploy/base/` (the same in every environment) and `deploy/overlays/dev/` (what differs). See the result
with `kubectl kustomize deploy/overlays/dev`.

| Object | What it is |
|---|---|
| Deployment / Service `eds` | the app, one replica, port 8097 |
| Sidecar in the `eds` pod + Service `eds-pgaas-agent` | [pgaas-agent](https://github.com/Himanshu-Koshti-lab/PGaas/tree/main/agent): receives the database credentials from PGaas and writes the Secret `eds-db` |
| Secret `eds-db` | `SPRING_DATASOURCE_*` (and `PG*`, `DATABASE_URL`), written by pgaas-agent; EDS reads it with `envFrom` |
| Secret `eds-pgaas-token` | the app token a PGaas admin issued (`make pgaas-token`) |
| Secret `eds-logins-…` | the first admin and viewer passwords (dev overlay, dev-only values) |
| `namespace.yaml` | the shared product-dev namespace, network policies and quota: kept identical in every product repo |

## pgaas-agent as a sidecar

pgaas-agent runs **in EDS's pod**, as a native sidecar (an init container with `restartPolicy: Always`), not as a
Deployment of its own. It starts first; on the very first start EDS waits for the Secret `eds-db` that the agent
writes once PGaas delivers. Every EDS pod has its own agent; any of them can receive the delivery, and the
credentials stay the same when an agent asks again.

- **Only the agent has a Kubernetes token.** The pod runs as the ServiceAccount `eds` with
  `automountServiceAccountToken: false`; the projected volume `agent-sa` (token, CA, namespace) is mounted into the
  agent container alone.
- **The registry address did not change.** The Service `eds-pgaas-agent` selects the EDS pods and forwards its port
  8080 to the sidecar's port 9080 (not 8080: the agent shares the pod's network with the app), so
  `http://eds-pgaas-agent.product-dev.svc.cluster.local:8080` still works.
- **The Service also routes to pods that are not Ready yet** (`publishNotReadyAddresses`). A pod is Ready only when
  the app is, and the app needs the Secret first: without this a first install could never receive the delivery.
- Logs: `kubectl -n product-dev logs deploy/eds -c pgaas-agent`.

## Database from PGaas

1. `registry/databases.json` in the PGaas repo lists
   `{"app": "eds", "env": "dev", "url": "http://eds-pgaas-agent.product-dev.svc.cluster.local:8080"}`.
2. A PGaas admin issues an app token for eds/dev (PGaas → Registry); `make pgaas-token` stores it.
3. On `make deploy`, pgaas-agent asks PGaas for the database. PGaas creates `eds-dev-host-request-db` and POSTs
   the credentials, signed, to the agent, which writes `eds-db`. EDS starts once that Secret exists; Flyway creates
   the tables, and the test cards and first logins are seeded.

## Kafka

In kind, EDS uses the environment's Kafka: three brokers run by Strimzi in `infra-dev`, deployed from the Hawkeye
repo (`make deploy` there). Pods reach it at `kafka-kafka-bootstrap.infra-dev.svc:9092`; Kafka accepts clients from
dev namespaces only. `make deploy` checks that it is ready first (`make kafka-ready`). EDS creates its topic on
start-up. Local runs (`make backend`, docker compose) still use the Docker brokers from `make kafka`.

## Commands

```sh
make pgaas-token     # once per environment
make deploy          # Kafka ready? → image → load into kind → apply → wait
make status          # pods, and which database was delivered
make port-forward    # http://localhost:8197
make undeploy        # removes EDS's objects; the namespace and the database in PGaas stay
```

`ENV` picks the overlay (only `dev` exists so far).

## Local runs on the same database

`make backend`, `make run` and `make up` source `scripts/pgaas-db.sh`: it reads `eds-db` from the cluster, starts a
port-forward to PGaas's PostgreSQL on localhost:15432 (or reuses one), and exports `SPRING_DATASOURCE_*`. The
password is never printed or written to disk. The local run and the in-cluster EDS share the same data, and both
consume with the group `eds`, so they split the partitions between them.
