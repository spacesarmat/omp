#!/usr/bin/env bash
# After the update pull request exists and CI has been started: wait until every
# check is green, squash-merge only a chore/torrserver-* or chore/player2160-*
# branch, tag the merge, and start Release. A failed check does not merge.
# Env: PR, BRANCH, SHA, NOTICE, GITHUB_REPOSITORY, GH_TOKEN.
set -euo pipefail

: "${PR:?}"
: "${BRANCH:?}"
: "${SHA:?}"
: "${NOTICE:?}"
: "${EXPECTED:?}"
: "${GITHUB_REPOSITORY:?}"
: "${GH_TOKEN:?}"

node scripts/upstream-gate.mjs allow "$BRANCH"

deadline=$((SECONDS + 45 * 60))
verdict="wait"
trusted=""
trusted_ok=0

# The gate keys on workflow names, and a dispatch's inputs are not exposed by the API, so the concrete
# runs are checked: every expected workflow needs a successful run this updater dispatched, and the
# Desktop one must really have built Windows packages (packaging is skipped by a smoke_only dispatch).
# A missing answer or a failed lookup returns non-zero instead of aborting, so one unlucky snapshot or a
# transient API error keeps the loop polling rather than killing an otherwise eligible release.
trust_runs() {
  local wf id pkg api_code chosen
  local -a run_ids expected_workflows
  trusted=""
  # Not a `while read` loop: node consumes the inherited stdin and the loop would stop after the very
  # first workflow, silently skipping the Desktop packaging proof. An array has no such dependency.
  IFS=',' read -ra expected_workflows <<< "$EXPECTED"
  for wf in "${expected_workflows[@]}"; do
    wf="$(printf '%s' "$wf" | tr -d '[:space:]')"
    [ -n "$wf" ] || continue
    mapfile -t run_ids < <(printf '%s' "$json" | node scripts/upstream-gate.mjs dispatched "$wf")
    if [ "${#run_ids[@]}" -eq 0 ] || [ -z "${run_ids[0]}" ]; then
      echo "no successful dispatched $wf run yet" >&2
      return 1
    fi
    if [ "$wf" != "Desktop" ]; then
      trusted="$trusted $wf=${run_ids[0]}"
      continue
    fi
    chosen=""
    for id in "${run_ids[@]}"; do
      [ -n "$id" ] || continue
      set +e
      pkg="$(gh api "repos/${GITHUB_REPOSITORY}/actions/runs/${id}/jobs" --jq '.jobs[] | select(.name == "package-windows") | .conclusion')"
      api_code=$?
      set -e
      if [ "$api_code" -ne 0 ]; then
        echo "Desktop run $id jobs lookup failed with $api_code" >&2
        return 1
      fi
      if [ "$pkg" = "success" ]; then
        chosen="$id"
        break
      fi
    done
    if [ -z "$chosen" ]; then
      echo "no dispatched Desktop run built Windows packages yet" >&2
      return 1
    fi
    trusted="$trusted Desktop=$chosen"
  done
  return 0
}

while [ "$SECONDS" -lt "$deadline" ]; do
  set +e
  json=$(gh run list --repo "$GITHUB_REPOSITORY" --commit "$SHA" --json name,conclusion,status,headSha,event,databaseId,createdAt 2>/dev/null)
  set -e
  if [ -z "${json:-}" ]; then
    json='[]'
  fi
  verdict=$(printf '%s' "$json" | node scripts/upstream-gate.mjs runs)
  case "$verdict" in
    pass)
      if trust_runs; then
        trusted_ok=1
        break
      fi
      sleep 30
      ;;
    fail)
      echo "::error::Checks failed for $BRANCH. Not merging and not releasing."
      exit 1
      ;;
    wait) sleep 30 ;;
    *) echo "::error::Bad checks verdict: $verdict"; exit 1 ;;
  esac
done
if [ "$verdict" != "pass" ]; then
  echo "::error::Checks did not pass within 45 minutes. Not merging and not releasing."
  exit 1
fi
# The decision is the return status of trust_runs, not whether the string happens to be filled: an
# empty variable would let a future early return look like success.
if [ "$trusted_ok" != "1" ]; then
  echo "::error::Checks were green, but the dispatched runs never proved a full Desktop build. Not merging and not releasing."
  exit 1
fi
echo "trusted runs:$trusted"

head=$(gh pr view "$PR" --repo "$GITHUB_REPOSITORY" --json headRefOid --jq .headRefOid)
if [ "$head" != "$SHA" ]; then
  echo "::error::Pull request head moved ($head), refusing to merge $SHA"
  exit 1
fi

# Required checks, when main has them, hold auto-merge until they are green.
# The direct merge runs only when auto-merge itself is unavailable. Both commands
# refuse a head that is no longer the commit whose checks passed.
set +e
gh pr merge "$PR" --repo "$GITHUB_REPOSITORY" --squash --auto --match-head-commit "$SHA"
auto_code=$?
set -e
if [ "$auto_code" -eq 0 ]; then
  echo "auto-merge enabled, waiting until the pull request merges"
  merge_deadline=$((SECONDS + 30 * 60))
  state=$(gh pr view "$PR" --repo "$GITHUB_REPOSITORY" --json state --jq .state)
  while [ "$state" != "MERGED" ] && [ "$SECONDS" -lt "$merge_deadline" ]; do
    head=$(gh pr view "$PR" --repo "$GITHUB_REPOSITORY" --json headRefOid --jq .headRefOid)
    if [ "$head" != "$SHA" ]; then
      gh pr merge "$PR" --repo "$GITHUB_REPOSITORY" --disable-auto || true
      echo "::error::Pull request head moved ($head), auto-merge disabled"
      exit 1
    fi
    sleep 15
    state=$(gh pr view "$PR" --repo "$GITHUB_REPOSITORY" --json state --jq .state)
  done
  if [ "$state" != "MERGED" ]; then
    gh pr merge "$PR" --repo "$GITHUB_REPOSITORY" --disable-auto || true
    echo "::error::Auto-merge did not finish. It was disabled so a later merge cannot skip the release."
    exit 1
  fi
else
  echo "auto-merge was not accepted, merging this commit directly"
  head=$(gh pr view "$PR" --repo "$GITHUB_REPOSITORY" --json headRefOid --jq .headRefOid)
  if [ "$head" != "$SHA" ]; then
    echo "::error::Pull request head moved ($head), refusing to merge $SHA"
    exit 1
  fi
  gh pr merge "$PR" --repo "$GITHUB_REPOSITORY" --squash --match-head-commit "$SHA"
fi

merge=$(gh pr view "$PR" --repo "$GITHUB_REPOSITORY" --json mergeCommit --jq .mergeCommit.oid)
ver=$(gh api "repos/${GITHUB_REPOSITORY}/contents/package.json?ref=${merge}" --jq .content | base64 -d | node -e 'let s="";process.stdin.on("data",d=>s+=d);process.stdin.on("end",()=>process.stdout.write(JSON.parse(s).version))')
git fetch --no-tags origin "$merge"
git push origin "${merge}:refs/tags/v${ver}"
gh workflow run release.yml --repo "$GITHUB_REPOSITORY" --ref "v${ver}" \
  -f "tag=v${ver}" -f publish=true -f "notice=${NOTICE}"
echo "Release v${ver} started for ${NOTICE}"
