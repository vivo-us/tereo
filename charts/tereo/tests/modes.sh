#!/bin/sh
# Renders the chart in split and single mode, and as an upgrade over an
# existing claim (persistence.liveAccessModes stands in for the live claim
# `lookup` would find). Run from the repository root.
set -eu

chart=charts/tereo
out=$(mktemp)
trap 'rm -f "$out"' EXIT
fail() { echo "FAIL: $1" >&2; exit 1; }
count() { grep -cF -- "$2" "$1" || true; }
has() { grep -qF -- "$2" "$1" || fail "$3"; }
lacks() { ! grep -qF -- "$2" "$1" || fail "$3"; }
render() { helm template t "$chart" -f "$chart/ci/minimal-values.yaml" "$@" >"$out" 2>&1; }

# Single mode: one ROLE=all pod on a ReadWriteOnce volume.
render -f "$chart/ci/single-values.yaml" || fail "single mode did not render: $(cat "$out")"
[ "$(count "$out" 'kind: Deployment')" = 1 ] || fail 'single mode renders more than one Deployment'
has "$out" 'value: all' 'single mode pod is not ROLE=all'
lacks "$out" 'name: t-tereo-worker' 'single mode renders the worker Deployment'
lacks "$out" 'kind: PodDisruptionBudget' 'single mode renders a PDB'
lacks "$out" 'podAntiAffinity' 'single mode renders anti-affinity'
has "$out" 'replicas: 1' 'single mode does not run one pod'
has "$out" 'type: Recreate' 'single mode on ReadWriteOnce does not recreate'
has "$out" '- ReadWriteOnce' 'single mode claim is not ReadWriteOnce'

# Split mode refuses a ReadWriteOnce volume, pointing at single mode.
if render --set 'persistence.accessModes={ReadWriteOnce}'; then
  fail 'split mode rendered on a ReadWriteOnce volume'
fi
has "$out" 'mode: single' 'the ReadWriteOnce refusal does not name mode: single'

# Upgrade over a live ReadWriteOnce claim: split refuses, single keeps it.
if render --set 'persistence.liveAccessModes={ReadWriteOnce}'; then
  fail 'split mode rendered over a live ReadWriteOnce claim'
fi
has "$out" 'mode: single' 'the live-claim refusal does not name mode: single'
render -f "$chart/ci/single-values.yaml" \
  --set 'persistence.accessModes={ReadWriteMany}' \
  --set 'persistence.liveAccessModes={ReadWriteOnce}' \
  --show-only templates/pvc.yaml || fail "single mode over a live claim did not render: $(cat "$out")"
has "$out" '- ReadWriteOnce' 'the live claim lost its access modes'
lacks "$out" '- ReadWriteMany' 'values access modes were templated onto the live claim'

# Upgrade over a live ReadWriteMany claim whose values say ReadWriteOnce.
render --set 'persistence.accessModes={ReadWriteOnce}' \
  --set 'persistence.liveAccessModes={ReadWriteMany}' \
  --show-only templates/pvc.yaml || fail "split over a live RWX claim did not render: $(cat "$out")"
has "$out" '- ReadWriteMany' 'the live RWX claim lost its access modes'

if render --set mode=both; then fail 'rendered with an unknown mode'; fi

echo "modes: ok"
