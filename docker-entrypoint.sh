#!/bin/sh
# Gets the database ready, then hands off to the server.
#
# `migrate deploy` -- never `migrate dev`. deploy only applies the migration
# files already committed under prisma/migrations and never invents or resets
# anything, which is the only safe behaviour against a database holding data.
#
# Nothing is seeded: the demo logins have a published password and must never
# exist on a live server.
set -e

for name in DATABASE_URL MIGRATE_DATABASE_URL AUTH_DATABASE_URL; do
    eval "value=\${$name}"
    if [ -z "$value" ]; then
        echo "entrypoint: $name is not set" >&2
        exit 1
    fi
done

node scripts/db-roles.js before

echo "entrypoint: applying migrations"
node /opt/prisma/node_modules/prisma/build/index.js migrate deploy

node scripts/db-roles.js after

exec "$@"
