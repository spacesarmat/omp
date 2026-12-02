#!/usr/bin/env bash
# Register a GitHub Actions self-hosted runner on this (LAN) machine so the manual
# "Deploy VPS" workflow (.github/workflows/vps-deploy.yml, runs-on: [self-hosted, omp-nuc])
# can reach the private VPS host. Run this ON the box that can SSH to the VPS (the NUC).
#
# One-time registration token (expires ~1h). Mint it on a machine with gh auth:
#   gh api repos/spacesarmat/omp/actions/runners/registration-token -X POST --jq .token
# Then, on the runner host:
#   RUNNER_TOKEN=<token> bash ops/vps/install-runner.sh
#
# Security: a self-hosted runner executes any workflow in the repo as this user. Run it
# under a dedicated, least-privilege account, keep the host patched, and prefer a runner
# scoped to this repository (not org-wide). Do not reuse the deploy key's owner shell.
set -euo pipefail

REPO="${RUNNER_REPO:-spacesarmat/omp}"
LABEL="${RUNNER_LABEL:-omp-nuc}"
NAME="${RUNNER_NAME:-omp-nuc}"
DIR="${RUNNER_DIR:-$HOME/actions-runner}"
TOKEN="${RUNNER_TOKEN:-}"
[ -n "$TOKEN" ] || { echo "Set RUNNER_TOKEN (from: gh api repos/$REPO/actions/runners/registration-token -X POST --jq .token)"; exit 1; }

command -v curl >/dev/null && command -v tar >/dev/null || { echo "curl and tar are required"; exit 1; }
ARCH="$(uname -m)"; case "$ARCH" in
  x86_64|amd64) PLAT=x64 ;;
  aarch64|arm64) PLAT=arm64 ;;
  *) echo "unsupported arch: $ARCH"; exit 1 ;;
esac

VER="$(curl -fsSL https://api.github.com/repos/actions/runner/releases/latest | sed -n 's/.*"tag_name":[[:space:]]*"v\([0-9.]*\)".*/\1/p' | head -1)"
[ -n "$VER" ] || { echo "could not resolve the latest actions/runner version"; exit 1; }
echo "installing actions-runner v$VER ($PLAT) into $DIR as '$NAME' [$LABEL]"

mkdir -p "$DIR"
if [ ! -f "$DIR/run.sh" ]; then
  curl -fsSL -o "$DIR/runner.tar.gz" "https://github.com/actions/runner/releases/download/v${VER}/actions-runner-linux-${PLAT}-${VER}.tar.gz"
  tar -xzf "$DIR/runner.tar.gz" -C "$DIR"
  rm -f "$DIR/runner.tar.gz"
fi
cd "$DIR"

# --replace removes any prior registration under this name; --unattended for non-interactive.
# If the runner is already registered (.runner present, e.g. a previous run failed at the service
# step), skip re-configuring (config.sh refuses an already-configured runner) and just (re)install the service.
if [ -f "$DIR/.runner" ]; then
  echo "runner already registered in $DIR; skipping config — re-running the service step"
else
  ./config.sh --url "https://github.com/${REPO}" --token "$TOKEN" --name "$NAME" --labels "$LABEL" --work "_work" --replace --unattended
fi

# Install/start as a systemd service so it survives reboots. Needs sudo; runs under the invoking user.
if command -v systemctl >/dev/null; then
  # If svc install fails after registration, registration is preserved; fix the cause and re-run.
  sudo ./svc.sh install "$(id -un)" || { echo "svc install failed; registration kept — fix and re-run this script"; exit 1; }
  sudo ./svc.sh start
  echo "runner service installed and started (systemd). Status: cd $DIR && sudo ./svc.sh status"
else
  echo "systemctl not found; start manually: cd $DIR && ./run.sh"
fi

echo "Done. Verify the runner is online (label '$LABEL') at:"
echo "  https://github.com/${REPO}/settings/actions/runners"
