#!/usr/bin/env bash
# =============================================================================
#  setup-db.sh — create or repair the local PostgreSQL database for the API
# =============================================================================
#  Reads DATABASE_URL from .env and makes PostgreSQL match it:
#    1. starts PostgreSQL if it isn't running
#    2. creates the database user, or resets its password to the one in .env
#    3. creates the database (owned by that user) if it doesn't exist
#    4. tests the connection exactly the way the app will connect
#
#  Safe to run as often as you like — it never deletes data.
#
#  Usage (from the project folder):
#      ./scripts/setup-db.sh
#  You'll be asked for YOUR computer password once (needed to act as the
#  PostgreSQL administrator). The database password is never printed.
#
#  Optional overrides:
#      ENV_FILE=other.env ./scripts/setup-db.sh        (default: .env)
#      DB_ADMIN_CMD="psql" ./scripts/setup-db.sh        (macOS/Homebrew, where
#          your own account is the PostgreSQL admin; default: sudo -u postgres psql)
# =============================================================================
set -euo pipefail

cd "$(dirname "$0")/.."   # project root, wherever the script is run from

red()   { printf '\033[31m%s\033[0m\n' "$*"; }
green() { printf '\033[32m%s\033[0m\n' "$*"; }
step()  { printf '\n\033[36m▶ %s\033[0m\n' "$*"; }

env_file="${ENV_FILE:-.env}"
admin_cmd="${DB_ADMIN_CMD:-sudo -u postgres psql}"

# ── 1. Read DATABASE_URL from .env ───────────────────────────────────────────
step "Reading DATABASE_URL from $env_file"
if [[ ! -f "$env_file" ]]; then
  red "No $env_file file found. Copy the example first:  cp .env.example .env"
  exit 1
fi
url=$(grep -E '^DATABASE_URL=' "$env_file" | tail -n 1 | cut -d= -f2- | sed -E 's/^"(.*)"$/\1/; s/^'\''(.*)'\''$/\1/')
if [[ -z "$url" ]]; then
  red "DATABASE_URL is missing from $env_file"
  exit 1
fi

# postgres://USER:PASSWORD@HOST:PORT/DATABASE   (port optional)
re='^postgres(ql)?://([^:@/]+):([^@]*)@([^:/]+)(:([0-9]+))?/([^?]+)'
if [[ ! "$url" =~ $re ]]; then
  red "DATABASE_URL must look like  postgres://USER:PASSWORD@localhost:5432/DATABASE"
  exit 1
fi
db_user="${BASH_REMATCH[2]}"
db_pass=$(printf '%b' "${BASH_REMATCH[3]//%/\\x}")   # undo URL-encoding, e.g. %40 → @
db_host="${BASH_REMATCH[4]}"
db_port="${BASH_REMATCH[6]:-5432}"
db_name="${BASH_REMATCH[7]}"
echo "   user: $db_user   database: $db_name   server: $db_host:$db_port   (password hidden)"

if [[ "$db_host" != "localhost" && "$db_host" != "127.0.0.1" ]]; then
  red "This script only manages a PostgreSQL server on this computer (host = localhost)."
  echo "For a hosted database, create the user/database in your provider's dashboard."
  exit 1
fi

# ── 2. Make sure PostgreSQL is running ───────────────────────────────────────
step "Checking that PostgreSQL is running"
if pg_isready -h 127.0.0.1 -p "$db_port" -q; then
  green "   PostgreSQL is running on port $db_port"
else
  echo "   PostgreSQL isn't answering on port $db_port — starting it..."
  sudo systemctl start postgresql
  for _ in $(seq 1 15); do pg_isready -h 127.0.0.1 -p "$db_port" -q && break; sleep 1; done
  if ! pg_isready -h 127.0.0.1 -p "$db_port" -q; then
    red "   PostgreSQL still isn't running. See TROUBLESHOOTING.md → 'PostgreSQL is not running'."
    exit 1
  fi
  green "   Started"
fi

# ── 3. Create / repair the user and the database ─────────────────────────────
step "Creating or repairing user '$db_user' and database '$db_name' (asks for your computer password)"
# SQL-escape values: ' → '' inside literals, " → "" inside identifiers
lit() { printf "'%s'" "${1//\'/\'\'}"; }
ident() { printf '"%s"' "${1//\"/\"\"}"; }

# The SQL is sent on stdin, so the password never appears in the process list.
{
  printf 'DO $setup$\nBEGIN\n'
  printf '  IF EXISTS (SELECT FROM pg_roles WHERE rolname = %s) THEN\n' "$(lit "$db_user")"
  printf '    ALTER ROLE %s WITH LOGIN PASSWORD %s;\n' "$(ident "$db_user")" "$(lit "$db_pass")"
  printf '    RAISE NOTICE %s;\n' "$(lit "user already existed — password reset to match .env")"
  printf '  ELSE\n'
  printf '    CREATE ROLE %s WITH LOGIN PASSWORD %s;\n' "$(ident "$db_user")" "$(lit "$db_pass")"
  printf '    RAISE NOTICE %s;\n' "$(lit "user created")"
  printf '  END IF;\nEND\n$setup$;\n'
  # CREATE DATABASE can't run inside DO, so let psql run it only when missing
  printf "SELECT format('CREATE DATABASE %%I OWNER %%I', %s, %s) WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = %s)\\\\gexec\n" \
    "$(lit "$db_name")" "$(lit "$db_user")" "$(lit "$db_name")"
  printf 'ALTER DATABASE %s OWNER TO %s;\n' "$(ident "$db_name")" "$(ident "$db_user")"
} | $admin_cmd -p "$db_port" -v ON_ERROR_STOP=1 -q -X -d postgres

# ── 4. Test the connection the same way the app does ─────────────────────────
step "Testing the connection with the settings from .env"
if PGPASSWORD="$db_pass" PGCONNECT_TIMEOUT=5 psql -h "$db_host" -p "$db_port" -U "$db_user" -d "$db_name" -X -Atqc "SELECT 1" >/dev/null 2>&1; then
  green "   ✔ Connected as '$db_user' to '$db_name'. You can start the server now:  cargo run"
else
  red "   ✘ Still can't connect. See TROUBLESHOOTING.md for the next steps."
  PGPASSWORD="$db_pass" PGCONNECT_TIMEOUT=5 psql -h "$db_host" -p "$db_port" -U "$db_user" -d "$db_name" -X -Atqc "SELECT 1" 2>&1 | head -2
  exit 1
fi
