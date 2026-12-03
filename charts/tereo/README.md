# Tereo Helm chart

Deploys [Tereo](https://github.com/vivo-us/tereo) core: its API, admin UI and background workers,
from `ghcr.io/vivo-us/tereo`. Each install is one app's core. Postgres and Redis are yours: the
chart reads their URLs from a Secret and deploys neither.

The chart is released with the image, at the same version:

```sh
helm install core oci://ghcr.io/vivo-us/charts/tereo --version 0.8.4 -f values.yaml
```

## Before installing

Create the Secret core reads. Every key becomes an environment variable:

| Key              |                                                                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`   | Postgres connection string                                                                                                   |
| `CORE_KEK`       | `openssl rand -base64 32`. Encrypts the keys core stores; without it they cannot be read, so keep a copy outside the cluster |
| `REDIS_URL`      | Redis, e.g. `redis://:password@redis:6379`                                                                                   |
| `REDIS_PASSWORD` | Instead of `REDIS_URL`, with `redis.sentinels` and `redis.masterName` set                                                    |

To share one Redis between several cores, give each its own `redis.keyPrefix` (e.g. `app1:`), and
optionally its own `redis.db` (0–15, overriding a database in `REDIS_URL`'s path). Pub/sub channels
span database indexes, so the prefix is what keeps cores apart; app services pass the same prefix
to the SDK as `channelPrefix`.

```sh
kubectl create secret generic tereo-secrets \
  --from-literal=DATABASE_URL='postgresql://…' \
  --from-literal=REDIS_URL='redis://…' \
  --from-literal=CORE_KEK="$(openssl rand -base64 32)"
```

Or set `secrets.externalSecret` to have [External Secrets Operator](https://external-secrets.io)
build it from your store.

## Values

The ones every install sets:

```yaml
publicUrl: https://core.example.com # core's https:// URL
trustProxy: "1" # the proxies in front of core
secrets:
  existingSecret: tereo-secrets
ingress:
  enabled: true
  className: nginx
  tls:
    - secretName: core-tls
      hosts: [core.example.com]
```

[values.yaml](https://github.com/vivo-us/tereo/blob/master/charts/tereo/values.yaml) describes the rest; [`ci/`](https://github.com/vivo-us/tereo/tree/master/charts/tereo/ci) has complete examples. Core's own
settings go under `env` (see [configuration](https://github.com/vivo-us/tereo/blob/master/packages/tereo/docs/configuration.md)).

Rendering fails, rather than core failing at start, on a missing `publicUrl` or `trustProxy`, a
non-https `publicUrl`, `trustProxy: "true"`, or no secret.

### `trustProxy` and who can reach the pod

Core takes the client's address — rate-limit keys, and the IP in auth logs, access logs and audit
entries — from `X-Forwarded-For`, as far as `trustProxy` says to believe it. A hop count such as
`"1"` trusts **whoever connects to the pod**, not only the ingress controller: a workload in the
cluster that reaches the Service or pod directly can send any `X-Forwarded-For` and be taken for
that address, getting a fresh per-IP rate-limit key with every request. Requests arriving through
the ingress cannot do this. So with a hop count, only the ingress controller and workloads you
trust may be able to connect to core. Either:

- set `trustProxy` to the ingress controller's address range (a CIDR list) instead of a count, so
  the header is believed only from it; or
- enable `networkPolicy` and list in `networkPolicy.ingressFrom` the peers allowed to connect to
  the API pods — the ingress controller, and the app services that call core through the Service:

  ```yaml
  networkPolicy:
    enabled: true
    ingressFrom:
      - namespaceSelector:
          matchLabels:
            kubernetes.io/metadata.name: ingress-nginx
      - podSelector:
          matchLabels:
            app.kubernetes.io/name: billing
  ```

The policy is off by default and takes effect only where the cluster's network plugin enforces
NetworkPolicy. Rendering fails when it is enabled with no peer listed. A listed app service is
still a direct peer and, with a hop count, is believed about `X-Forwarded-For`; the CIDR form
closes that too. The policy covers the API pods' HTTP port and leaves egress alone.
[`ci/networkpolicy-values.yaml`](https://github.com/vivo-us/tereo/blob/master/charts/tereo/ci/networkpolicy-values.yaml)
is a complete example.

## How it runs

- **Migrations.** A Job runs the migrate image (`ghcr.io/vivo-us/tereo-migrate`, same tag as core's) as a pre-install and pre-upgrade
  hook, so the schema is current before core's pods start. ArgoCD runs it as a PreSync hook.
- **Files.** Core keeps file blobs on a volume (`persistence`), kept when the release is
  uninstalled. Every api and worker pod mounts it, so it is `ReadWriteMany` (see _Two
  Deployments_).
- **Workers.** The background workers run in their own Deployment (`ROLE=worker`, health on port
  4002); the API pods run `ROLE=api`.
- **External secrets.** The ExternalSecret is a hook too, ahead of the migration Job, so the
  Secret exists before anything reads it. It is recreated on each upgrade; the Secret it fills is
  orphaned and retained, so running pods never lose it.
- **Uninstall** leaves the files claim, and with `secrets.externalSecret` the ExternalSecret and its
  Secret, since Helm does not delete hooks. A reinstall picks them up again; delete them by hand to
  remove the app for good.
- **Probes.** Startup and liveness are `/health/live`, which only asks whether the process
  answers, so a Postgres or Redis outage does not restart core. Readiness is `/health/ready`,
  which fails once core starts shutting down, never for a dependency (core listens only once
  start-up has finished): a
  Postgres slowed by load would otherwise fail every pod at once and empty the Service. Point an
  external load balancer's health check at `/health/ready` too.
- **Stopping.** An API pod sleeps `api.preStopSleepSeconds` (5) before core gets SIGTERM, so the ingress
  has stopped routing to it before it shuts down. Raise it if your ingress is slower to notice.
  Core then drains requests and stops its jobs for up to `SHUTDOWN_TIMEOUT_SECONDS` (25), then
  closes its connections. Every pod's `terminationGracePeriodSeconds` follows `env.SHUTDOWN_TIMEOUT_SECONDS`
  (default 25): that timeout plus 5 seconds, plus `api.preStopSleepSeconds` on API pods, so raising
  it in `env` lengthens the grace period too. (Set it in `env`, not through `extraEnvFrom` or a Secret,
  or the chart cannot see it.)

## Two Deployments

The chart runs core as two Deployments: `api` (`ROLE=api`, core's HTTP API, the admin UI and
`/ws`) and `worker` (`ROLE=worker`: jobs, the outbox, webhook and notification delivery, websocket
messages; health on port 4002). Each defaults to 2 replicas, with a PodDisruptionBudget keeping one
pod available and a preferred pod anti-affinity spreading them across nodes (`affinity` replaces
it). Core keeps no session in memory: rate limits, socket.io's cross-pod messages and the job
queues are in Redis, and each scheduled job runs once however many pods there are. Clients reach
`/ws` over WebSocket only, so no sticky sessions are needed.

Every pod mounts the files volume, so it must be **`ReadWriteMany`** (the default
`persistence.accessModes`), or an `existingClaim` you know is shared. Rendering fails when a
`ReadWriteOnce` volume would be mounted by more than one pod. Check your storage class offers
ReadWriteMany before installing.
[`ci/replicas-values.yaml`](https://github.com/vivo-us/tereo/blob/master/charts/tereo/ci/replicas-values.yaml)
is a complete example.

### Single mode

On a cluster without ReadWriteMany storage, set `mode: single`: one pod (`ROLE=all`) serves the
API and runs the workers, on a `ReadWriteOnce` volume. There is no worker Deployment, no
PodDisruptionBudget and no default anti-affinity, and the pod is recreated rather than rolled on
upgrade, so expect a short outage then.
[`ci/single-values.yaml`](https://github.com/vivo-us/tereo/blob/master/charts/tereo/ci/single-values.yaml)
is a complete example.

### Existing claims

A claim's access modes cannot change. On an upgrade the chart keeps the live claim's modes (it
looks the claim up) whatever `persistence.accessModes` says, and fails rendering if a
`ReadWriteOnce` claim would be mounted by more than one pod, naming `mode: single`.

## Postgres and Redis in production

The chart deploys neither. Core expects:

- **Postgres** with high availability (a managed service or an operator with failover) and
  point-in-time-recovery backups. Every connection sets `statement_timeout` to
  `DB_STATEMENT_TIMEOUT_MS` (30 s); work known to take longer raises it for its own transaction.
  Keep (api + worker replicas) × `DB_POOL_MAX` under `max_connections`, with room for migrations.
- **Redis** with persistence (AOF) and failover (Sentinel: `redis.sentinels` and
  `redis.masterName`), and `maxmemory-policy noeviction`: the job queues must not be evicted. Every
  command times out after `REDIS_COMMAND_TIMEOUT_MS` (2 s).

## Upgrading from the single-Deployment layout

Values written for earlier charts fail rendering with the key's new name:

| Old                   | New                                                 |
| --------------------- | --------------------------------------------------- |
| `replicaCount`        | `api.replicaCount`                                  |
| `resources`           | `api.resources` (`worker.resources` defaults to it) |
| `preStopSleepSeconds` | `api.preStopSleepSeconds`                           |
| `worker.enabled`      | removed: the worker Deployment always runs          |

The default files volume is now `ReadWriteMany`, for new claims. An existing release on a
`ReadWriteOnce` claim keeps it: set `mode: single` to upgrade in place, or move the files to a
shared claim (`persistence.existingClaim`) to run split. Sticky-session annotations for socket.io
are no longer needed and can be removed.

## Provisioning

Declare services, login clients and roles as provisioning documents under `provisioning.documents`,
a map of name to document ([reference](https://github.com/vivo-us/tereo/blob/master/packages/tereo/docs/provisioning.md)).
The chart renders each as `<name>.json` in a ConfigMap, mounts it at `/etc/tereo/provisioning` and
sets `PROVISIONING_PATH`; with none, none of that is rendered. Or set `provisioning.existingConfigMap`
to mount a ConfigMap you manage. Core applies the documents at start, and a `post-install,post-upgrade`
Job (`provisioning.job`: backoff, deadline, resources) runs `provision` with core's environment, so a change takes effect without
restarting the pods. `provisioning.job.annotations` are merged onto the Job's hook annotations,
overriding any they share — with ArgoCD, which runs it as a PostSync hook, set
`argocd.argoproj.io/hook` to move it. `provisioning.job.enabled: false` renders no Job: the
ConfigMap and `PROVISIONING_PATH` stay, and core still applies the documents when its pods start,
so a changed document then takes effect only once the pods restart (a document change alone
does not roll them). Never write a secret there: `secretFrom` names an environment variable, which
must be a key of the Secret in `secrets.existingSecret` (or come from `extraEnvFrom`). See
[`ci/provisioning-values.yaml`](https://github.com/vivo-us/tereo/blob/master/charts/tereo/ci/provisioning-values.yaml).

## First start

Core logs a one-time setup token until the first admin exists:

```sh
kubectl logs deploy/core-tereo | grep "not set up"
```

Complete setup at `${publicUrl}/setup`. To run it unattended, add `SETUP_TOKEN` (24 characters or
more) to the Secret: core then accepts it, logs no token, and ignores it once setup is done.
