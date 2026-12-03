#!/bin/sh
# Renders the chart and checks its Deployments, PodDisruptionBudgets, probes
# and the refusals of values written for the old single-Deployment layout.
# Run from the repository root.
set -eu

chart=charts/tereo
out=$(mktemp)
trap 'rm -f "$out"' EXIT
fail() { echo "FAIL: $1" >&2; exit 1; }
count() { grep -cF -- "$2" "$1" || true; }
has() { grep -qF -- "$2" "$1" || fail "$3"; }

helm template t "$chart" -f "$chart/ci/minimal-values.yaml" \
  --show-only templates/deployment.yaml >"$out"
[ "$(count "$out" 'kind: Deployment')" = 2 ] || fail 'not two Deployments'
has "$out" 'name: t-tereo' 'api Deployment not named <fullname>'
has "$out" 'name: t-tereo-worker' 'worker Deployment not named <fullname>-worker'
has "$out" 'value: api' 'no ROLE=api pod'
has "$out" 'value: worker' 'no ROLE=worker pod'
[ "$(count "$out" 'replicas: 2')" = 2 ] || fail 'api and worker do not default to 2 replicas'
[ "$(count "$out" 'preferredDuringSchedulingIgnoredDuringExecution')" = 2 ] ||
  fail 'a Deployment has no default preferred anti-affinity'
[ "$(count "$out" 'path: /health/live')" = 4 ] ||
  fail 'startup and liveness probes are not /health/live on both Deployments'
[ "$(count "$out" 'path: /health/ready')" = 2 ] ||
  fail 'readiness probes are not /health/ready on both Deployments'

# 25 s drain + 5 s margin (+ the API's 5 s preStop sleep), following
# env.SHUTDOWN_TIMEOUT_SECONDS.
has "$out" 'terminationGracePeriodSeconds: 35' 'api grace period is not 25 + 5 + 5'
has "$out" 'terminationGracePeriodSeconds: 30' 'worker grace period is not 25 + 5'
helm template t "$chart" -f "$chart/ci/minimal-values.yaml" \
  --set env.SHUTDOWN_TIMEOUT_SECONDS=60 --show-only templates/deployment.yaml >"$out"
has "$out" 'terminationGracePeriodSeconds: 70' 'api grace period ignores SHUTDOWN_TIMEOUT_SECONDS'
has "$out" 'terminationGracePeriodSeconds: 65' 'worker grace period ignores SHUTDOWN_TIMEOUT_SECONDS'

helm template t "$chart" -f "$chart/ci/minimal-values.yaml" \
  --show-only templates/pdb.yaml >"$out"
[ "$(count "$out" 'kind: PodDisruptionBudget')" = 2 ] || fail 'not two PDBs'
[ "$(count "$out" 'minAvailable: 1')" = 2 ] || fail 'PDBs do not keep one pod'

# A budget on a lone pod would block every node drain.
helm template t "$chart" -f "$chart/ci/minimal-values.yaml" \
  --set api.replicaCount=1 --show-only templates/pdb.yaml >"$out" 2>&1 || true
[ "$(count "$out" 'kind: PodDisruptionBudget')" = 1 ] ||
  fail 'a PDB was rendered for a single-replica Deployment'
has "$out" 'name: t-tereo-worker' 'the worker PDB is missing'

if helm template t "$chart" -f "$chart/ci/minimal-values.yaml" \
  --set worker.replicaCount=0 >"$out" 2>&1; then
  fail 'rendered with no worker pod'
fi
has "$out" 'must each be at least 1' 'no message for worker.replicaCount 0'

for old in replicaCount=3 resources.limits.memory=1Gi preStopSleepSeconds=5 worker.enabled=true; do
  if helm template t "$chart" -f "$chart/ci/minimal-values.yaml" \
    --set "$old" >"$out" 2>&1; then
    fail "rendered with the removed key $old"
  fi
  grep -qE 'moved to|was removed' "$out" || fail "no upgrade hint for $old"
done

if helm template t "$chart" -f "$chart/ci/minimal-values.yaml" \
  --set 'persistence.accessModes={ReadWriteOnce}' >"$out" 2>&1; then
  fail 'rendered with a ReadWriteOnce volume shared by several pods'
fi

version=$(sed -n 's/^appVersion: *"*\([^"]*\)"*$/\1/p' "$chart/Chart.yaml")
helm template t "$chart" -f "$chart/ci/minimal-values.yaml" \
  --show-only templates/migrate-job.yaml >"$out"
has "$out" "image: ghcr.io/vivo-us/tereo-migrate:$version" \
  'migrate Job does not run the migrate image at the chart appVersion'

echo "deployments: ok"
