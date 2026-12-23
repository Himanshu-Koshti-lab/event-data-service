.PHONY: kafka kafka-ready backend frontend build run test image up down kind-load pgaas-token check-token heimdall-secret ers-key deploy status port-forward undeploy clean

# Recipes use bash: `source` and /dev/tcp in scripts/pgaas-db.sh.
SHELL := /bin/bash

VERSION := $(shell awk '/<artifactId>eds<\/artifactId>/{f=1} f && /<version>/{gsub(/.*<version>|<\/version>.*/, ""); print; exit}' backend/pom.xml)
IMAGE ?= eds:$(VERSION)
# EDS uses the local 3-broker Kafka from the Hawkeye repo (localhost:19092, :29092, :39092), so Hawkeye can watch its topic.
HAWKEYE_DIR ?= ../hawkeye

## Start the shared local Kafka (Hawkeye's docker compose)
kafka:
	docker compose -f $(HAWKEYE_DIR)/docker-compose.yml up -d --wait kafka-1 kafka-2 kafka-3

## Local development: `make kafka`, then `make backend` and `make frontend` in two terminals, open http://localhost:5175.
## The backend uses EDS's PGaas database from kind (scripts/pgaas-db.sh), so `make deploy` must have run once.
## Small JVMs for development: Maven only launches the app, the app gets a 256 MiB heap, serial GC and C1 only.
DEV_MAVEN_OPTS ?= -Xmx192m -XX:+UseSerialGC -XX:TieredStopAtLevel=1
DEV_JVM_ARGS ?= -Xms64m -Xmx256m -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xss512k

## Spring profile dev (application-dev.yml): first logins admin / admin-dev-password and viewer / viewer-dev-password,
## created on first start. Quick login stays off.

## "Sign in with Heimdall" works locally too when kind has the client secret (make heimdall-secret) and Heimdall's
## port-forward (8196) runs; the same dev admin and viewer as in kind, by their Heimdall id.
HEIMDALL_SECRET = $$(kubectl -n $(NS) get secret eds-heimdall -o jsonpath='{.data.EDS_HEIMDALL_CLIENT_SECRET}' 2>/dev/null | base64 -d 2>/dev/null)
HEIMDALL_ENV    = EDS_HEIMDALL_CLIENT_SECRET="$(HEIMDALL_SECRET)" \
                  EDS_HEIMDALL_ADMINS=d2e88d69-8c14-4b96-957a-c94d840352c0 EDS_HEIMDALL_VIEWERS=a0b7e4d5-2335-4c35-b15c-18c3fea6a62c

backend:
	source scripts/pgaas-db.sh && cd backend && $(HEIMDALL_ENV) MAVEN_OPTS="$(DEV_MAVEN_OPTS)" ./mvnw spring-boot:run -Dspring-boot.run.profiles=dev -Dspring-boot.run.jvmArguments="$(DEV_JVM_ARGS)"

frontend:
	cd frontend && npm install && npm run dev

## Single jar with the UI bundled in (dev login off), on the PGaas database: open http://localhost:8097.
## A database without logins needs EDS_ADMIN_PASSWORD (12+ characters) to create the admin login.
build:
	cd frontend && npm ci && npm run build
	cd backend && ./mvnw -q -DskipTests package

run: build
	source scripts/pgaas-db.sh && java -jar backend/target/eds-$(VERSION).jar

## Backend tests (needs Docker: the integration test starts its own Kafka and PostgreSQL) and the UI type check + lint
test:
	cd backend && ./mvnw -q test
	cd frontend && npm run build && npm run lint

image:
	docker build -t $(IMAGE) .

## EDS in Docker on http://localhost:8097 (host network), with the shared Kafka and EDS's PGaas database.
## The port-forward to PGaas keeps running until `make down`.
up:
	source scripts/pgaas-db.sh && docker compose up -d --build --wait

down:
	docker compose down
	@PGAAS_DB_FUNCTIONS_ONLY=1 source scripts/pgaas-db.sh && pgaas_db_stop

# ---- kind --------------------------------------------------------------------------------------------------------
# EDS in the local kind cluster: namespace product-$(ENV), its database from PGaas in infra-$(ENV),
# manifests in deploy/overlays/$(ENV)/.
#   make pgaas-token    store the app token a PGaas admin issued for eds/dev (once; asks for it, does not echo it)
#   make deploy         Kafka ready in infra-$(ENV)? → image → load into kind → apply → wait for the database
#   make port-forward   open http://localhost:$(LOCAL_PORT)
#   make undeploy       delete EDS (the shared namespace and the database in PGaas stay)
KIND_CLUSTER ?= learn
ENV          ?= dev
NS           := product-$(ENV)
OVERLAY      := deploy/overlays/$(ENV)
# Local ports per environment: dev 8197 (8097 is the local run).
LOCAL_PORT   ?= 8197

## Kafka in kind is the environment's Strimzi cluster in infra-$(ENV) (Hawkeye repo: `make deploy` there), reached at
## kafka-kafka-bootstrap.infra-$(ENV).svc:9092. EDS creates its topic itself on start-up.
kafka-ready:
	@kubectl -n infra-$(ENV) wait kafka/kafka --for=condition=Ready --timeout=10s >/dev/null 2>&1 || \
	  { echo "Kafka is not running in infra-$(ENV): run make deploy in $(HAWKEYE_DIR) first"; exit 1; }

kind-load: image
	kind load docker-image $(IMAGE) --name $(KIND_CLUSTER)

## The token from PGaas → Registry → eds/dev → issue token. pgaas-agent uses it to ask for the database.
pgaas-token:
	@kubectl apply -f $(OVERLAY)/namespace.yaml >/dev/null
	@printf "PGaas app token for eds/$(ENV): "; stty -echo 2>/dev/null; read token; stty echo 2>/dev/null; echo; \
	  test -n "$$token" || { echo "no token given"; exit 1; }; \
	  kubectl -n $(NS) create secret generic eds-pgaas-token --from-literal=PGAAS_TOKEN="$$token" \
	    --dry-run=client -o yaml | kubectl apply -f - >/dev/null && echo "secret/eds-pgaas-token saved"
	@kubectl -n $(NS) rollout restart deploy/eds >/dev/null 2>&1 || true

## The client secret Heimdall showed once when the app "eds" was registered (Heimdall → My apps). For local runs
## (`make backend`): in kind EDS takes it from Vault Manager (docs/vault.md).
heimdall-secret:
	@kubectl apply -f $(OVERLAY)/namespace.yaml >/dev/null
	@printf "Heimdall client secret for eds: "; stty -echo 2>/dev/null; read secret; stty echo 2>/dev/null; echo; \
	  test -n "$$secret" || { echo "no secret given"; exit 1; }; \
	  kubectl -n $(NS) create secret generic eds-heimdall --from-literal=EDS_HEIMDALL_CLIENT_SECRET="$$secret" \
	    --dry-run=client -o yaml | kubectl apply -f - >/dev/null && echo "secret/eds-heimdall saved"
	@kubectl -n $(NS) rollout restart deploy/eds >/dev/null 2>&1 || true

check-token:
	@kubectl -n $(NS) get secret eds-pgaas-token >/dev/null 2>&1 || \
	  { echo "No PGaas app token yet: ask a PGaas admin to issue one for eds/$(ENV), then run: make pgaas-token"; exit 1; }

## The access key of EDS's producer registration in ERS (event card-swipe-approved, Kafka direct). Asks for it and
## does not echo it. Only for an overlay without vault-agent: otherwise EDS takes the key from Vault Manager (docs/vault.md).
ers-key:
	@kubectl apply -f $(OVERLAY)/namespace.yaml >/dev/null
	@printf "ERS access key for eds (ers_…): "; stty -echo 2>/dev/null; read key; stty echo 2>/dev/null; echo; \
	  case "$$key" in ers_*) ;; *) echo "that does not look like an ERS key (ers_…)"; exit 1;; esac; \
	  kubectl -n $(NS) create secret generic eds-ers-key --from-literal=EDS_ERS_KEY="$$key" \
	    --dry-run=client -o yaml | kubectl label --local -f - app.kubernetes.io/part-of=eds -o yaml | kubectl apply -f - >/dev/null && echo "secret/eds-ers-key saved"
	@kubectl -n $(NS) rollout restart deploy/eds >/dev/null 2>&1 || true

deploy: kafka-ready kind-load check-token
	@# Same image tag after a rebuild: if it was already running, restart it so the pod picks up the new image.
	@existed=$$(kubectl -n $(NS) get deploy/eds -o name 2>/dev/null); \
	  kubectl apply -k $(OVERLAY) && \
	  if [ -n "$$existed" ]; then kubectl -n $(NS) rollout restart deploy/eds; fi
	@# pgaas-agent used to be a Deployment of its own; it is a sidecar in EDS's pod now, so the old one goes.
	@kubectl -n $(NS) delete deploy/eds-pgaas-agent --ignore-not-found >/dev/null
	@# EDS waits for the Secret eds-db, which its pgaas-agent sidecar writes once PGaas sends the credentials.
	kubectl -n $(NS) rollout status deploy/eds --timeout=300s || \
	  { echo "Still waiting for the database: kubectl -n $(NS) logs deploy/eds -c pgaas-agent"; exit 1; }
	@# The pod's ServiceAccount used to be called eds-pgaas-agent; now that no pod runs as it, it goes.
	@kubectl -n $(NS) delete serviceaccount/eds-pgaas-agent --ignore-not-found >/dev/null
	@echo "Now: make port-forward  ->  http://localhost:$(LOCAL_PORT)"

status:
	kubectl -n $(NS) get pods,svc -o wide
	@db=$$(kubectl -n $(NS) get secret eds-db -o jsonpath='{.data.PGDATABASE}' 2>/dev/null | base64 -d); \
	  echo "database: $${db:-not delivered yet (kubectl -n $(NS) logs deploy/eds -c pgaas-agent)}"

port-forward:
	kubectl -n $(NS) port-forward svc/eds $(LOCAL_PORT):8097

## The namespace is shared with the other product apps, so only EDS's own objects go. The database stays in PGaas.
undeploy:
	kubectl -n $(NS) delete -k deploy/base --ignore-not-found
	kubectl -n $(NS) delete secret -l app.kubernetes.io/part-of=eds --ignore-not-found
	kubectl -n $(NS) delete secret/eds-pgaas-token secret/eds-db --ignore-not-found

clean:
	rm -rf backend/target frontend/dist
