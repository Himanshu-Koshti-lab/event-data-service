# EDS's secrets from Vault Manager

In kind, EDS reads its ERS key and its Heimdall client secret from
[Vault Manager](https://github.com/Himanshu-Koshti-lab/vault-manager/blob/main/docs/kubernetes-access.md) each time its pod
starts. No vault credential is stored: the init container `vault-agent` signs in with the pod's ServiceAccount token and
writes one file per key to an in-memory volume. Spring Boot reads them (`SPRING_CONFIG_IMPORT=configtree:/vault/secrets/`).

The database password still comes from pgaas-agent (Secret `eds-db`), and the first dev logins from the overlay.

## Set it up (once)

This needs Vault Manager 3.0.0 or later in `infra-dev`.

1. In the vault-manager repo: `make agent-image`.
2. In Vault Manager: create the application `event-data-service`. In **dev**, add the secrets `EDS_ERS_KEY` and `EDS_HEIMDALL_CLIENT_SECRET`.
3. On its **Kubernetes access** tab, add namespace `product-dev`, ServiceAccount `event-data-service` (the one EDS's pod runs as).
4. Here: `make deploy`. Then check `kubectl -n product-dev logs deploy/event-data-service -c vault-agent`.

**Changing a value:** update it in Vault Manager, then `kubectl -n product-dev rollout restart deploy/event-data-service`.

**The old Secrets are no longer used in kind.** `eds-ers-key` can be deleted. Keep `eds-heimdall` (`make heimdall-secret`) if
you run EDS locally: `make backend` reads it, and without it only password logins work there.

**Turning it off:** remove `components` from `deploy/overlays/dev/kustomization.yaml` and deploy. EDS uses the two Secrets
again: create them first with `make ers-key` and `make heimdall-secret`.

If the vault is down, access is refused or a key is missing, a new pod does not start. The old one keeps running.
