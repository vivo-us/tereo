#!/bin/sh
# Brings the database up to date: moves a database from tereo 0.x onto the 1.0
# baseline migration (a no-op for any other), applies migrations, then runs the
# idempotent seed. Run once per deploy — compose's `migrate` service, a Kubernetes Job, or
# by hand — not on every replica's start. Runs from the package
# directory, where the image puts it.
set -e

# The OTel SDK isn't needed for this short-lived job.
export NODE_OPTIONS=""

echo "Adopting the 1.0 migration baseline if needed..." >&2
node dist/scripts/adoptBaseline.js

echo "Running database migrations..." >&2
npx prisma migrate deploy

echo "Running database seed..." >&2
node dist/scripts/seed.js
