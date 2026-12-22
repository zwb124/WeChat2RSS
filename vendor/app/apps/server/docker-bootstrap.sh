#!/bin/sh
set -eu

# Apply database migrations before starting the API server.
: "${DATABASE_URL:?DATABASE_URL must be configured}"
DATABASE_URL="$DATABASE_URL" npx prisma migrate deploy
exec node dist/main
