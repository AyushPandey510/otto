#!/usr/bin/env bash
# One command to run LinkVault locally: DynamoDB Local (Docker) + API + web app.
#
#   ./dev.sh            DynamoDB Local + API (:8000) + web app (:5173)
#   ./dev.sh --phone    same, but the API listens on your Wi-Fi so the phone app can reach it,
#                       and apps/mobile/.env is pointed at this laptop
#   ./dev.sh api        DynamoDB Local + API only
#   ./dev.sh check      end-to-end check against the running API (sign up, save, file, search)
#   ./dev.sh test       backend tests (no Docker or AWS needed)
#   ./dev.sh stop       stop DynamoDB Local (your data stays in the Docker volume)
#
# Safe to re-run: it creates .venv and .env when missing, reinstalls Python packages only when
# requirements change, picks a free port for DynamoDB Local if 8001 is taken, and waits until
# DynamoDB answers before starting the API.
set -euo pipefail
cd "$(dirname "$0")"
ROOT=$PWD

say()  { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!!\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31mxx\033[0m %s\n' "$*" >&2; exit 1; }

MODE=all PHONE=0
if [ "${1:-}" = test ]; then MODE=test; shift; PYTEST_ARGS=("$@"); set --; fi
for arg in "$@"; do
  case "$arg" in
    api|check|stop) MODE=$arg ;;
    --phone) PHONE=1 ;;
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) die "unknown option: $arg (try ./dev.sh --help)" ;;
  esac
done

# ---------------------------------------------------------------- python
setup_python() {
  local py
  py=$(command -v python3 || true)
  [ -n "$py" ] || die "python3 not found. Install Python 3.11+ (sudo apt install python3 python3-venv)."
  "$py" -c 'import sys; sys.exit(sys.version_info < (3, 11))' || die "Python 3.11+ needed, found $("$py" -V)."
  if [ ! -x .venv/bin/python ]; then
    say "Creating .venv"
    "$py" -m venv .venv || die "python3 -m venv failed. On Ubuntu/Debian: sudo apt install python3-venv"
  fi
  PY=$ROOT/.venv/bin/python
  local want have
  want=$(cat requirements*.txt | sha256sum | cut -c1-16)
  have=$(cat .venv/.requirements-hash 2>/dev/null || true)
  if [ "$want" != "$have" ]; then
    say "Installing Python packages"
    "$PY" -m pip install -q --upgrade pip
    "$PY" -m pip install -q -r requirements-dev.txt
    echo "$want" > .venv/.requirements-hash
  fi
}

# ---------------------------------------------------------------- .env
setenv_line() {  # setenv_line FILE KEY VALUE: set or add KEY=VALUE
  if grep -q "^$2=" "$1" 2>/dev/null; then
    sed -i.bak "s|^$2=.*|$2=$3|" "$1" && rm -f "$1.bak"
  else
    printf '%s=%s\n' "$2" "$3" >> "$1"
  fi
}

load_env() {
  if [ ! -f .env ]; then
    say "Creating .env from .env.example"
    cp .env.example .env
  fi
  set -a; . ./.env; set +a
  if [ -z "${DYNAMODB_PORT:-}" ]; then  # older .env files only had the URL
    DYNAMODB_PORT=$(printf '%s' "${DYNAMODB_ENDPOINT_URL:-}" | sed -n 's|.*:\([0-9][0-9]*\).*|\1|p')
    DYNAMODB_PORT=${DYNAMODB_PORT:-8001}
    setenv_line .env DYNAMODB_PORT "$DYNAMODB_PORT"
  fi
}

port_free() {
  "$PY" - "$1" <<'EOF'
import socket, sys
s = socket.socket()
s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
try:
    s.bind(("0.0.0.0", int(sys.argv[1])))
except OSError:
    sys.exit(1)
EOF
}

# ---------------------------------------------------------------- DynamoDB Local
compose() {
  if docker compose version >/dev/null 2>&1; then docker compose "$@"
  elif command -v docker-compose >/dev/null; then docker-compose "$@"
  else die "Docker Compose not found. Install Docker Desktop or the docker-compose-plugin package."
  fi
}

start_dynamodb() {
  command -v docker >/dev/null || die "Docker not found. Install it: https://docs.docker.com/engine/install/"
  docker info >/dev/null 2>&1 || die "Docker is not running, or your user can't use it.
   Start it (sudo systemctl start docker) and, once, run: sudo usermod -aG docker \$USER  (then log out and in)."

  local running
  running=$(compose ps --status running -q dynamodb 2>/dev/null || true)
  if [ -n "$running" ]; then
    DYNAMODB_PORT=$(compose port dynamodb 8001 | sed 's/.*://')
  elif ! port_free "$DYNAMODB_PORT"; then
    local p
    for p in $(seq 8001 8030); do
      if port_free "$p"; then
        warn "Port $DYNAMODB_PORT is used by another program; DynamoDB Local will use $p."
        DYNAMODB_PORT=$p
        break
      fi
    done
    port_free "$DYNAMODB_PORT" || die "No free port between 8001 and 8030 for DynamoDB Local."
  fi
  setenv_line .env DYNAMODB_PORT "$DYNAMODB_PORT"
  setenv_line .env DYNAMODB_ENDPOINT_URL "http://127.0.0.1:$DYNAMODB_PORT"
  export DYNAMODB_PORT DYNAMODB_ENDPOINT_URL="http://127.0.0.1:$DYNAMODB_PORT"

  if [ -z "$running" ]; then
    say "Starting DynamoDB Local on port $DYNAMODB_PORT"
    compose up -d dynamodb >/dev/null
  fi
  say "Waiting for DynamoDB Local"
  "$PY" - "$DYNAMODB_ENDPOINT_URL" <<'EOF' || { compose logs --tail 30 dynamodb; die "DynamoDB Local did not start (logs above)."; }
import sys, time, urllib.error, urllib.request
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
for _ in range(60):
    try:
        opener.open(urllib.request.Request(sys.argv[1], data=b"{}"), timeout=2)
        sys.exit(0)
    except urllib.error.HTTPError:  # any HTTP answer means it is up (it wants signed requests)
        sys.exit(0)
    except Exception:
        time.sleep(0.5)
sys.exit(1)
EOF
}

# ---------------------------------------------------------------- helpers
lan_ip() {
  "$PY" - <<'EOF'
import socket
s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
try:
    s.connect(("10.255.255.255", 1))
    print(s.getsockname()[0])
except OSError:
    print("127.0.0.1")
EOF
}

wait_http() {  # wait_http URL SECONDS
  "$PY" - "$1" "$2" <<'EOF'
import sys, time, urllib.request
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
end = time.time() + float(sys.argv[2])
while time.time() < end:
    try:
        opener.open(sys.argv[1], timeout=2)
        sys.exit(0)
    except Exception:
        time.sleep(0.5)
sys.exit(1)
EOF
}

PIDS=()
cleanup() {
  trap - INT TERM EXIT
  local p
  for p in "${PIDS[@]}"; do pkill -TERM -P "$p" 2>/dev/null || true; kill "$p" 2>/dev/null || true; done
  wait 2>/dev/null || true
  echo; say "Stopped. DynamoDB Local keeps running in Docker (./dev.sh stop to stop it)."
}

# ---------------------------------------------------------------- modes
setup_python

case "$MODE" in
  test)
    exec "$PY" -m pytest -q "${PYTEST_ARGS[@]}"
    ;;
  stop)
    compose stop dynamodb
    exit 0
    ;;
  check)
    exec "$PY" scripts/smoke.py "http://127.0.0.1:${API_PORT:-8000}"
    ;;
esac

load_env
start_dynamodb

API_PORT=${API_PORT:-8000}
HOST=127.0.0.1
if [ "$PHONE" = 1 ]; then
  HOST=0.0.0.0
  IP=$(lan_ip)
  [ -f apps/mobile/.env ] || cp apps/mobile/.env.example apps/mobile/.env
  setenv_line apps/mobile/.env EXPO_PUBLIC_API_URL "http://$IP:$API_PORT"
fi
port_free "$API_PORT" || die "Port $API_PORT is busy (an old API still running?). Stop it, or run API_PORT=8010 ./dev.sh"

trap cleanup INT TERM EXIT
say "Starting the API on http://$HOST:$API_PORT"
"$PY" -m uvicorn linkvault.api:app --reload --reload-dir linkvault --host "$HOST" --port "$API_PORT" &
PIDS+=($!)
wait_http "http://127.0.0.1:$API_PORT/readyz" 60 || die "The API did not become ready (see its log above)."
say "API ready: http://127.0.0.1:$API_PORT/docs"

if [ "$MODE" = all ]; then
  if command -v npm >/dev/null; then
    if [ ! -d apps/web/node_modules ] || [ apps/web/package.json -nt apps/web/node_modules/.package-lock.json ]; then
      say "Installing web app packages"
      (cd apps/web && npm install --no-audit --no-fund)
    fi
    say "Starting the web app"
    (cd apps/web && LINKVAULT_API="http://127.0.0.1:$API_PORT" exec npm run dev -- --strictPort) &
    PIDS+=($!)
    wait_http "http://127.0.0.1:5173/" 60 || warn "The web app is slow to start; check its log above."
  else
    warn "npm not found, so the web app was not started. Install Node.js 20+ (https://nodejs.org)."
  fi
fi

echo
say "LinkVault is running"
[ "$MODE" = all ] && echo "    Web app:   http://localhost:5173"
echo "    API docs:  http://127.0.0.1:$API_PORT/docs"
echo "    Check it:  ./dev.sh check      (in another terminal)"
if [ "$PHONE" = 1 ]; then
  echo "    Phone:     API at http://$IP:$API_PORT (written to apps/mobile/.env). In another terminal:"
  echo "               cd apps/mobile && npm install && npx expo run:android"
  echo "               Phone and laptop must be on the same Wi-Fi; allow port $API_PORT in your firewall if asked."
else
  echo "    Phone:     run ./dev.sh --phone instead"
fi
echo "    Stop:      Ctrl+C"
wait -n "${PIDS[@]}" || true
