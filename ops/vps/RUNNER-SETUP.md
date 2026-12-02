# Self-hosted runner for `Deploy VPS`

The `Deploy VPS` workflow deploys the landing site / Caddyfile / billing to the VPS at a
**private LAN address** (e.g. `192.168.1.211`). A GitHub-hosted runner (`ubuntu-latest`) is on the
public internet and cannot reach it — that is why every dispatch failed with
`ssh: connect to host 192.168.1.211 port 22: Connection timed out` (exit 255). The workflow now
targets a **self-hosted runner on the LAN** (`runs-on: [self-hosted, omp-nuc]`).

## One-time setup (run on the LAN box that can SSH to the VPS — the NUC)

1. Make sure this machine can reach GitHub (the runner dials out to `github.com`) and the VPS.
2. Mint a short-lived registration token from anywhere with `gh` auth (valid ~1 hour):
   ```sh
   gh api repos/spacesarmat/omp/actions/runners/registration-token -X POST --jq .token
   ```
3. On the runner host, from a repo checkout, run:
   ```sh
   RUNNER_TOKEN=<token> bash ops/vps/install-runner.sh
   ```
   Defaults: repo `spacesarmat/omp`, runner name/label `omp-nuc`, dir `$HOME/actions-runner`.
   Override with `RUNNER_REPO` / `RUNNER_LABEL` / `RUNNER_NAME` / `RUNNER_DIR`.
4. Verify it is **Online** with label `omp-nuc`: https://github.com/spacesarmat/omp/settings/actions/runners
5. Confirm the existing repo secrets are set (unchanged): `VPS_HOST`, `VPS_SSH_KEY`, `VPS_KNOWN_HOSTS`.
   If the runner runs on the VPS itself, `VPS_HOST` can be `localhost`/`127.0.0.1` (the workflow still
   SSHes to it) — or keep the LAN IP; both work.
   **If you change `VPS_HOST`, also pin that exact name in `VPS_KNOWN_HOSTS`.** `ssh-deploy.sh` uses that
   secret as `UserKnownHostsFile` with `StrictHostKeyChecking=yes`, so a key stored only for the old address
   will block the new one. Add a line for the chosen host (`ssh-keyscan -t <type> <host>` → paste the result
   into the secret). Do **not** relax host-key checking to work around this.

## Use it

```sh
# preview the plan (no changes)
gh workflow run vps-deploy.yml -f ref=main -f dry_run=true
# real deploy (site + billing/Dockerfile deltas; backup + health + rollback in deploy.sh)
gh workflow run vps-deploy.yml -f ref=main
gh run list --workflow vps-deploy.yml --limit 3
```

## Security notes
- A self-hosted runner executes **any workflow code in this repo** as the runner user. Run it under a
  **dedicated, least-privilege account**, keep the host patched, and scope the runner to **this repository**
  (not the whole org). Prefer a host you would accept running untrusted CI code on.
- The runner needs network egress to GitHub; the box is still LAN-only for inbound (port 22 stays closed
  externally) — the runner makes **outbound** connections only.
- To remove later:
  ```sh
  cd "$HOME/actions-runner" && sudo ./svc.sh stop && sudo ./svc.sh uninstall && ./config.sh remove
  ```

## If you cannot keep a runner online
Alternative (no runner): expose the deploy target on a **public/VPN** address with a pinned host key and
set `VPS_HOST` to it, then a **GitHub-hosted** job can reach it. This requires **also changing `runs-on`
back to `ubuntu-latest`** in `.github/workflows/vps-deploy.yml` — changing only `VPS_HOST` leaves the job
waiting for the `omp-nuc` runner forever. For the VPN variant, the GitHub-hosted runner must be on the VPN
before it SSHes (the default runner is not). That widens the attack surface (open SSH), so the LAN
self-hosted runner is the recommended path.
