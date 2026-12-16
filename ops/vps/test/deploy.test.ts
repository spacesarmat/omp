import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const IMAGE = 'ghcr.io/spacesarmat/omp-billing:local';
const SEED_ID = `sha256:${'b'.repeat(64)}`;
const SECRET = 'INDEXER_HASH=$2a$14$SECRETVALUEKEEPTHESEBYTES';

const DOCKER = `#!/usr/bin/env bash
set -euo pipefail
log="\${DEPLOY_TEST_DOCKER_LOG:?}"
state="\${DEPLOY_TEST_DOCKER_STATE:?}"
mkdir -p "$state"
printf '%s\\n' "$*" >> "$log"

idfile() {
  local enc
  enc="\$(printf '%s' "$1" | base64 -w0 | tr '/+' '__')"
  printf '%s/%s' "$state" "$enc"
}

seed_one() {
  local name="$1"
  local id="$2"
  local f
  [[ -n "$name" && -n "$id" ]] || return 0
  f="\$(idfile "$name")"
  if [[ ! -f "$f" ]]; then
    printf '%s' "$id" > "$f"
  fi
}

seed() {
  if [[ "\${DEPLOY_TEST_NO_SEED:-}" == 1 ]]; then
    return 0
  fi
  seed_one "\${DEPLOY_TEST_SEED_IMAGE:-}" "\${DEPLOY_TEST_SEED_ID:-}"
  seed_one "\${DEPLOY_TEST_DHT_IMAGE:-omp-dht-peers:local}" "\${DEPLOY_TEST_DHT_SEED_ID:-}"
}
seed

cmd="\${1:-}"
if [[ \$# -gt 0 ]]; then
  shift
fi

case "$cmd" in
  info) exit 0 ;;
  compose)
    printf 'dht-env DHT_IMAGE=%s DHT_CONTAINER=%s\\n' "\${DHT_IMAGE-}" "\${DHT_CONTAINER-}" >> "$log"
    if [[ "\${1:-}" == version ]]; then
      printf 'Docker Compose version v2\\n'
      exit 0
    fi
    # "config" is the compose subcommand. "caddy reload --config" is not.
    if [[ "$*" == *" config "* || "$*" == *" config" ]]; then
      if [[ "$*" != *"config -q"* && "$*" != *"--quiet"* ]]; then
        printf 'compose config without -q\\n' >&2
        exit 1
      fi
      if [[ "\${DEPLOY_TEST_COMPOSE_CONFIG_FAIL:-}" == 1 ]]; then
        printf '%s\\n' 'INDEXER_HASH=$2a$14$SECRETVALUEKEEPTHESEBYTES' >&2
        exit 1
      fi
      if [[ "\${DEPLOY_TEST_COMPOSE_CONFIG_LEAK:-}" == 1 ]]; then
        printf '%s\\n' 'INDEXER_HASH=$2a$14$SECRETVALUEKEEPTHESEBYTES'
      fi
      exit 0
    fi
    if [[ "$*" == *reload* && "\${DEPLOY_TEST_DOCKER_RELOAD_FAIL:-}" == 1 ]]; then
      printf 'reload failed\\n' >&2
      exit 1
    fi
    if [[ "$*" == *"up -d"* && "$*" == *billing* ]]; then
      if [[ "$*" != *"--no-deps"* ]]; then
        printf 'billing up without --no-deps\\n' >&2
        exit 1
      fi
      if [[ "\${DEPLOY_TEST_DOCKER_UP_FAIL:-}" == 1 ]]; then
        printf 'up failed\\n' >&2
        exit 1
      fi
      img="\${OMP_BILLING_IMAGE:-\${DEPLOY_TEST_SEED_IMAGE:-}}"
      [[ -n "$img" ]] || { printf 'no seed image\\n' >&2; exit 1; }
      cp "\$(idfile "$img")" "$state/running-billing"
      exit 0
    fi
    if [[ "$*" == *"up -d"* && "$*" == *"docker-restart"* ]]; then
      if [[ "$*" != *"--profile restart"* || "$*" != *"--no-deps"* || "$*" != *"--force-recreate"* ]]; then
        printf 'docker-restart up must set --profile restart, --no-deps and --force-recreate\\n' >&2
        exit 1
      fi
      if ! grep -q 'docker-restart:' "\${OMP_VPS_ROOT:?}/docker-compose.yml"; then
        printf 'no such service docker-restart\\n' >&2
        exit 1
      fi
      printf 'on' > "$state/running-restart"
      exit 0
    fi
    if [[ "$*" == *"up -d"* && "$*" == *"dht-peers"* ]]; then
      if [[ "$*" != *"--profile dht"* || "$*" != *"--no-deps"* ]]; then
        printf 'dht up must set --profile dht and --no-deps\\n' >&2
        exit 1
      fi
      if [[ "\${DEPLOY_TEST_DOCKER_DHT_UP_FAIL:-}" == 1 ]]; then
        printf 'dht up failed\\n' >&2
        exit 1
      fi
      img="\${DHT_IMAGE:-\${OMP_DHT_IMAGE:-omp-dht-peers:local}}"
      cp "\$(idfile "$img")" "$state/running-dht"
      exit 0
    fi
    if [[ "$*" == *"stop dht-peers"* ]]; then
      if [[ "$*" != *"--profile dht"* ]]; then
        printf 'dht stop without profile\\n' >&2
        exit 1
      fi
      # After the old compose is restored this service is not defined.
      if ! grep -q 'dht-peers:' "\${OMP_VPS_ROOT:?}/docker-compose.yml"; then
        printf 'no such service dht-peers\\n' >&2
        exit 1
      fi
      rm -f "$state/running-dht"
      exit 0
    fi
    if [[ "$*" == *" up "* || "$*" == up* ]]; then
      printf 'refusing compose up without one service\\n' >&2
      exit 1
    fi
    exit 0
    ;;
  inspect)
    format=""
    name=""
    while [[ \$# -gt 0 ]]; do
      case "$1" in
        --format|-f) format="\${2:-}"; shift 2 ;;
        *) name="$1"; shift ;;
      esac
    done
    if [[ "$name" == "omp-docker-restart" ]]; then
      [[ -f "$state/running-restart" ]] || { printf 'no such container\\n' >&2; exit 1; }
      if [[ "$format" == "{{.State.Running}}" ]]; then
        printf 'true\\n'
        exit 0
      fi
      printf 'unexpected restart inspect format\\n' >&2
      exit 1
    fi
    if [[ "$name" == "omp-dht-peers" ]]; then
      [[ -f "$state/running-dht" ]] || { printf 'no such container\\n' >&2; exit 1; }
      if [[ "$format" == "{{.State.Running}}" ]]; then
        printf 'true\\n'
        exit 0
      fi
      if [[ "$format" == "{{.Image}}" ]]; then
        cat "$state/running-dht"
        printf '\\n'
        exit 0
      fi
      printf 'unexpected dht inspect format\\n' >&2
      exit 1
    fi
    [[ "$name" == "omp-billing" ]] || { printf 'unexpected inspect %s\\n' "$name" >&2; exit 1; }
    [[ -f "$state/running-billing" ]] || { printf 'no such container\\n' >&2; exit 1; }
    [[ "$format" == "{{.Image}}" ]] || { printf 'unexpected inspect format\\n' >&2; exit 1; }
    cat "$state/running-billing"
    printf '\\n'
    exit 0
    ;;
  image)
    sub="\${1:-}"
    if [[ \$# -gt 0 ]]; then shift; fi
    [[ "$sub" == inspect ]] || { printf 'unexpected image %s\\n' "$sub" >&2; exit 1; }
    format=""
    name=""
    while [[ \$# -gt 0 ]]; do
      case "$1" in
        --format) format="\${2:-}"; shift 2 ;;
        *) name="$1"; shift ;;
      esac
    done
    f="\$(idfile "$name")"
    if [[ ! -f "$f" ]]; then
      printf 'no such image %s\\n' "$name" >&2
      exit 1
    fi
    if [[ -n "$format" ]]; then
      cat "$f"
      printf '\\n'
    fi
    exit 0
    ;;
  tag)
    cp "\$(idfile "\${1:?}")" "\$(idfile "\${2:?}")"
    exit 0
    ;;
  rmi)
    rm -f "\$(idfile "\${1:?}")"
    exit 0
    ;;
  stop)
    if [[ "\${1:-}" == "omp-docker-restart" ]]; then
      rm -f "$state/running-restart"
      exit 0
    fi
    [[ "\${1:-}" == "omp-dht-peers" ]] || { printf 'unexpected stop %s\\n' "\${1:-}" >&2; exit 1; }
    if [[ "\${DEPLOY_TEST_DOCKER_STOP_FAIL:-}" == 1 ]]; then
      printf 'stop failed\\n' >&2
      exit 1
    fi
    rm -f "$state/running-dht"
    exit 0
    ;;
  build)
    if [[ "\${DEPLOY_TEST_DOCKER_BUILD_FAIL:-}" == 1 ]]; then
      printf 'build failed\\n' >&2
      exit 1
    fi
    tag=""
    while [[ \$# -gt 0 ]]; do
      case "$1" in
        -t|--tag) tag="\${2:-}"; shift 2 ;;
        *) shift ;;
      esac
    done
    [[ -n "$tag" ]] || { printf 'build without tag\\n' >&2; exit 1; }
    count="$state/build-count"
    n=0
    [[ -f "$count" ]] && n="\$(cat "$count")"
    n=\$((n + 1))
    printf '%s' "$n" > "$count"
    printf 'sha256:%064x' "$n" > "\$(idfile "$tag")"
    exit 0
    ;;
  run)
    # node --check in a container (hosts without node, the NUC)
    if [[ -n "\${DEPLOY_TEST_DOCKER_RUN_FAIL_ON:-}" && "$*" == *"\${DEPLOY_TEST_DOCKER_RUN_FAIL_ON}"* ]]; then
      printf 'SyntaxError\\n' >&2
      exit 1
    fi
    exit 0
    ;;
  *)
    printf 'unexpected docker command: %s\\n' "$cmd" >&2
    exit 1
    ;;
esac
`;

const CURL = `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "\${DEPLOY_TEST_CURL_LOG:?}"
out=""
dump=""
method="GET"
url=""
write_out=0
while [[ \$# -gt 0 ]]; do
  case "$1" in
    --output|-o) out="\${2:-}"; shift 2 ;;
    --dump-header|-D) dump="\${2:-}"; shift 2 ;;
    --request|-X) method="\${2:-}"; shift 2 ;;
    --head|-I) method="HEAD"; shift ;;
    --write-out|-w) write_out=1; shift 2 ;;
    --header|-H|--retry|--retry-delay|--max-time|--connect-timeout|--resolve|--max-redirs)
      shift 2 ;;
    --fail|--silent|--show-error|--location|--http1.1) shift ;;
    http://*|https://*) url="$1"; shift ;;
    *) shift ;;
  esac
done
if [[ "$url" == *"/tarball/"* ]]; then
  [[ -n "$out" ]] || exit 1
  cp "\${DEPLOY_TEST_TARBALL:?}" "$out"
  exit 0
fi
if [[ "\${DEPLOY_TEST_HEALTH_FAIL:-}" == 1 ]]; then
  [[ -n "$dump" ]] && printf 'HTTP/1.1 500\\r\\nContent-Type: text/plain\\r\\n\\r\\n' > "$dump"
  [[ -n "$out" ]] && printf 'nope' > "$out"
  [[ "$write_out" -eq 1 ]] && printf '500'
  exit 0
fi
status=200
body='{"ok":true}'
allow=""
case "$method" in
  OPTIONS)
    status=204
    body=""
    allow=\$'Allow: GET, HEAD, POST, OPTIONS\\r\\n'
    ;;
  HEAD)
    status=200
    body=""
    ;;
  *)
    if [[ "$url" == *"/admin"* ]]; then
      body='<html>admin</html>'
    elif [[ "$url" != *"/health"* ]]; then
      body='<html>landing</html>'
    fi
    ;;
esac
frame=\$'X-Frame-Options: DENY\\r\\n'
if [[ "$url" != *"billing."* && "\${DEPLOY_TEST_LANDING_DENY:-}" != 1 ]]; then
  frame=\$'Content-Security-Policy: default-src \\'self\\'; frame-ancestors \\'self\\' https://metrika.yandex.ru https://metrika.yandex.by\\r\\n'
fi
if [[ -n "$dump" ]]; then
  printf 'HTTP/1.1 %s\\r\\nStrict-Transport-Security: max-age=15552000; includeSubDomains\\r\\nX-Content-Type-Options: nosniff\\r\\n%sReferrer-Policy: strict-origin-when-cross-origin\\r\\n%sContent-Type: text/plain\\r\\n\\r\\n' "$status" "$frame" "$allow" > "$dump"
fi
if [[ -n "$out" ]]; then
  printf '%s' "$body" > "$out"
fi
if [[ "$write_out" -eq 1 ]]; then
  printf '%s' "$status"
fi
`;

const REAL_CURL = `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "\${DEPLOY_TEST_CURL_LOG:?}"
out=""
url=""
args=("$@")
i=0
while [[ $i -lt \${#args[@]} ]]; do
  case "\${args[$i]}" in
    --output|-o)
      i=$((i + 1))
      out="\${args[$i]}"
      ;;
    http://*|https://*)
      url="\${args[$i]}"
      ;;
  esac
  i=$((i + 1))
done
if [[ "$url" == *"/tarball/"* ]]; then
  [[ -n "$out" ]] || exit 1
  cp "\${DEPLOY_TEST_TARBALL:?}" "$out"
  exit 0
fi
exec /usr/bin/curl "$@"
`;

const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=15552000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function listen(server: Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      resolve((server.address() as AddressInfo).port);
    });
  });
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.close(() => resolve());
  });
}

const NODE = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "\${DEPLOY_TEST_NODE_LOG:?}"
if [[ "\${DEPLOY_TEST_NODE_FAIL:-}" == 1 ]]; then
  exit 1
fi
if [[ -n "\${DEPLOY_TEST_NODE_FAIL_ON:-}" && "$*" == *"\${DEPLOY_TEST_NODE_FAIL_ON}"* ]]; then
  exit 1
fi
exit 0
`;

type Run = { status: number; stdout: string; stderr: string };
type World = {
  parent: string;
  root: string;
  env: NodeJS.ProcessEnv;
  dockerLog: string;
  curlLog: string;
  nodeLog: string;
};

function writeExe(file: string, body: string) {
  writeFileSync(file, body);
  chmodSync(file, 0o755);
}

function text(value: string | Buffer | undefined): string {
  if (value == null) return '';
  return Buffer.isBuffer(value) ? value.toString('utf8') : value;
}

function release(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    'ops/vps/Caddyfile': 'old caddy\n',
    'ops/vps/Caddyfile.nuc': 'old caddy nuc\n',
    'ops/vps/docker-compose.yml': 'name: omp-vps\n',
    'ops/vps/dht-peers/Dockerfile': 'FROM dht-old\n',
    'ops/vps/dht-peers/package.json': '{"name":"dht-peers"}\n',
    'ops/vps/dht-peers/src/main.mjs': 'export const peers = 1;\n',
    'ops/vps/site/index.html': 'old landing\n',
    'ops/vps/Dockerfile': 'FROM old\n',
    'ops/billing/package.json': '{"name":"omp-billing"}\n',
    'ops/billing/src/server.mjs': 'export const version = 1;\n',
    'ops/billing/start.sh': '#!/bin/sh\nexit 0\n',
    'ops/billing/public/index.html': '<html>admin</html>\n',
    'ops/billing/.env': 'SECRET=from-git\n',
    'README.md': 'not deployed\n',
    ...overrides,
  };
}

function vpsPath(rel: string): string | null {
  if (rel.startsWith('ops/vps/site/')) return `site/${rel.slice('ops/vps/site/'.length)}`;
  if (rel.startsWith('ops/vps/dht-peers/')) return rel.slice('ops/vps/'.length);
  if (rel === 'ops/vps/Caddyfile') return 'Caddyfile';
  if (rel === 'ops/vps/Caddyfile.nuc') return 'Caddyfile.nuc';
  if (rel === 'ops/vps/docker-compose.yml') return 'docker-compose.yml';
  if (rel === 'ops/vps/Dockerfile') return 'Dockerfile.billing';
  if (rel.startsWith('ops/billing/')) return `billing-src/${rel.slice('ops/billing/'.length)}`;
  return null;
}

function makeArchive(dir: string, files: Record<string, string>): string {
  const src = path.join(dir, 'archive-src');
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(src, 'omp-src', rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  const archive = path.join(dir, 'src.tar.gz');
  execFileSync('tar', ['-czf', archive, '-C', src, 'omp-src']);
  return archive;
}

function envFile(): string {
  return `TZ=Europe/Moscow\n${SECRET}\nBILLING_IMAGE='${IMAGE}'\n`;
}

function protectedNow(root: string): Record<string, string> {
  return {
    env: readFileSync(path.join(root, '.env'), 'utf8'),
    db: readFileSync(path.join(root, 'data/billing/billing.db'), 'utf8'),
    compose: readFileSync(path.join(root, 'docker-compose.yml'), 'utf8'),
    jacred: readFileSync(path.join(root, 'jacred/init.yaml'), 'utf8'),
    billingEnv: readFileSync(path.join(root, 'billing-src/.env'), 'utf8'),
    localDb: readFileSync(path.join(root, 'billing-src/data/local.db'), 'utf8'),
  };
}

function world(files: Record<string, string>, extra: Record<string, string> = {}): World {
  const parent = path.join(tmpdir(), `omp-deploy-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const root = path.join(parent, 'vps');
  const bin = path.join(parent, 'bin');
  mkdirSync(bin, { recursive: true });
  writeExe(path.join(bin, 'docker'), DOCKER);
  writeExe(path.join(bin, 'curl'), CURL);
  writeExe(path.join(bin, 'node'), NODE);
  mkdirSync(path.join(root, 'data/billing'), { recursive: true });
  mkdirSync(path.join(root, 'jacred'), { recursive: true });
  for (const [rel, content] of Object.entries(release())) {
    const dest = vpsPath(rel);
    if (!dest || dest === 'billing-src/.env') continue;
    const full = path.join(root, dest);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  writeFileSync(path.join(root, '.env'), envFile());
  writeFileSync(path.join(root, 'billing-src/.env'), 'SECRET=keep\n');
  mkdirSync(path.join(root, 'billing-src/data'), { recursive: true });
  writeFileSync(path.join(root, 'billing-src/data/local.db'), 'local-db\n');
  writeFileSync(path.join(root, 'data/billing/billing.db'), 'sqlite-bytes-do-not-touch');
  writeFileSync(path.join(root, 'docker-compose.yml'), 'name: omp-vps\n');
  writeFileSync(path.join(root, 'jacred/init.yaml'), 'apikey: keep\n');
  const dockerLog = path.join(parent, 'docker.log');
  const curlLog = path.join(parent, 'curl.log');
  const nodeLog = path.join(parent, 'node.log');
  const state = path.join(parent, 'docker-state');
  writeFileSync(dockerLog, '');
  writeFileSync(curlLog, '');
  writeFileSync(nodeLog, '');
  const archive = makeArchive(parent, files);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ''}`,
    OMP_VPS_ROOT: root,
    OMP_BACKUP_PREFIX: path.join(parent, 'omp-vps-backup'),
    OMP_BILLING_IMAGE: IMAGE,
    OMP_HEALTH_ATTEMPTS: '1',
    OMP_HEALTH_SLEEP: '0',
    OMP_REPO: 'spacesarmat/omp',
    DEPLOY_TEST_TARBALL: archive,
    DEPLOY_TEST_DOCKER_LOG: dockerLog,
    DEPLOY_TEST_DOCKER_STATE: state,
    DEPLOY_TEST_CURL_LOG: curlLog,
    DEPLOY_TEST_NODE_LOG: nodeLog,
    DEPLOY_TEST_SEED_IMAGE: IMAGE,
    DEPLOY_TEST_SEED_ID: SEED_ID,
    ...extra,
  };
  return { parent, root, env, dockerLog, curlLog, nodeLog };
}

function runDeploy(env: NodeJS.ProcessEnv, args: string[]): Run {
  const result = spawnSync('bash', [path.resolve('ops/vps/deploy.sh'), ...args], {
    env,
    encoding: 'utf8',
  });
  return { status: result.status ?? 1, stdout: text(result.stdout), stderr: text(result.stderr) };
}

function runDeployLive(env: NodeJS.ProcessEnv, args: string[]): Promise<Run> {
  // spawn, not spawnSync: an in-process HTTP server cannot answer while the event loop is blocked.
  return new Promise((resolve) => {
    const child = spawn('bash', [path.resolve('ops/vps/deploy.sh'), ...args], { env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('close', (status) => {
      resolve({ status: status ?? 1, stdout, stderr });
    });
  });
}

function log(file: string): string {
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function linesStarting(file: string, command: string): string[] {
  return log(file)
    .split('\n')
    .filter((line) => line === command || line.startsWith(`${command} `));
}

function backupFrom(stdout: string): string {
  const found = [...stdout.matchAll(/^deploy: backup=(.+)$/gm)].map((match) => match[1]);
  expect(found.length).toBeGreaterThan(0);
  return found[found.length - 1];
}

function imageId(env: NodeJS.ProcessEnv, name = IMAGE): string {
  return execFileSync('docker', ['image', 'inspect', '--format', '{{.Id}}', name], {
    env,
    encoding: 'utf8',
  }).trim();
}

// Every case here runs deploy.sh or ssh-deploy.sh as a real subprocess (bash, shellcheck, docker stubs), which
// on a loaded runner takes longer than the default 5 s. The suite says how long it may take.
const SHELL = { timeout: 30000 };

describe('ops/vps deploy', SHELL, () => {
  it('is shellcheck clean', () => {
    execFileSync('shellcheck', ['ops/vps/deploy.sh', 'ops/vps/ssh-deploy.sh'], { stdio: 'inherit' });
  });

  it('documents the manual workflow secrets', () => {
    const workflow = readFileSync('.github/workflows/vps-deploy.yml', 'utf8');
    const readme = readFileSync('ops/vps/README.md', 'utf8');
    expect(workflow).toContain('workflow_dispatch');
    expect(workflow).not.toContain('push:');
    expect(workflow).toContain('VPS_HOST');
    expect(workflow).toContain('VPS_SSH_KEY');
    expect(workflow).toContain('VPS_KNOWN_HOSTS');
    expect(workflow).toContain('ops/vps/ssh-deploy.sh');
    expect(workflow).toContain('ref: ${{ github.sha }}');
    expect(workflow).not.toContain('ref: ${{ inputs.ref }}');
    expect(workflow).toContain('REF: ${{ inputs.ref }}');
    expect(readme).toContain('workflow\'s own revision');
    expect(readme).toContain('deploy.sh');
    expect(readme).toContain('--dry-run');
    expect(readme).toContain('--rollback');
    expect(readme).toContain('VPS_HOST');
    expect(readme).toContain('VPS_SSH_KEY');
    expect(readme).toContain('does not run on push');
  });

  it('syncs the release paths, restarts billing, and reloads caddy', () => {
    const files = release({
      'ops/vps/Caddyfile': 'new caddy\n',
      'ops/vps/site/index.html': 'new landing\n',
      'ops/vps/Dockerfile': 'FROM new\n',
      'ops/billing/src/server.mjs': 'export const version = 2;\n',
    });
    const box = world(files);
    writeFileSync(path.join(box.root, 'site/extra.html'), 'keep\n');
    const before = protectedNow(box.root);
    const result = runDeploy(box.env, ['main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(readFileSync(path.join(box.root, 'Caddyfile'), 'utf8')).toBe('new caddy\n');
    expect(readFileSync(path.join(box.root, 'site/index.html'), 'utf8')).toBe('new landing\n');
    expect(existsSync(path.join(box.root, 'site/extra.html'))).toBe(false);
    expect(readFileSync(path.join(box.root, 'Dockerfile.billing'), 'utf8')).toBe('FROM new\n');
    expect(readFileSync(path.join(box.root, 'billing-src/src/server.mjs'), 'utf8')).toBe('export const version = 2;\n');
    expect(existsSync(path.join(box.root, 'README.md'))).toBe(false);
    expect(protectedNow(box.root)).toEqual(before);
    const backup = backupFrom(result.stdout);
    expect(backup).toMatch(/omp-vps-backup-main-[0-9]{8}T[0-9]+Z$/);
    expect(readFileSync(path.join(backup, 'Caddyfile'), 'utf8')).toBe('old caddy\n');
    expect(readFileSync(path.join(backup, 'site/extra.html'), 'utf8')).toBe('keep\n');
    expect(readFileSync(path.join(backup, 'backup.manifest'), 'utf8')).toContain('had_billing_src=1');
    expect(existsSync(path.join(backup, '.env'))).toBe(false);
    expect(existsSync(path.join(backup, 'data'))).toBe(false);
    const docker = log(box.dockerLog);
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(1);
    expect(docker).toContain('up -d --no-deps billing');
    expect(docker).toContain('caddy reload');
    expect(docker).not.toContain('compose down');
    expect(docker).not.toContain(SECRET);
    for (const line of linesStarting(box.dockerLog, 'compose')) {
      if (line.includes(' up ')) expect(line).toContain('up -d --no-deps billing');
    }
    expect(log(box.curlLog)).toContain('https://api.github.com/repos/spacesarmat/omp/tarball/main');
    expect(log(box.curlLog)).toContain('--head');
    expect(log(box.curlLog)).not.toContain('--request HEAD');
    expect(log(box.curlLog)).toContain('--request OPTIONS');
    expect(log(box.curlLog)).toContain('https://billing.omp-player.online/health');
    expect(log(box.curlLog)).toContain('https://billing.omp-player.online/admin');
    expect(log(box.curlLog)).toContain('https://omp-player.online/');
    expect(log(box.nodeLog)).toContain('billing-src/src/server.mjs');
    expect(imageId(box.env)).not.toBe(SEED_ID);
    expect(result.stdout).not.toContain('SECRET');
    expect(result.stderr).not.toContain('SECRET');
  });

  it('does not rebuild or reload when nothing changed', () => {
    const box = world(release());
    const before = protectedNow(box.root);
    const result = runDeploy(box.env, ['main']);
    expect(result.status, result.stderr).toBe(0);
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(0);
    expect(log(box.dockerLog)).not.toContain('up -d');
    expect(log(box.dockerLog)).not.toContain('caddy reload');
    expect(linesStarting(box.dockerLog, 'tag')).toHaveLength(1);
    expect(protectedNow(box.root)).toEqual(before);
    expect(imageId(box.env)).toBe(SEED_ID);
  });

  it('reloads caddy without rebuilding when only the Caddyfile changes', () => {
    const box = world(release({ 'ops/vps/Caddyfile': 'new caddy\n' }));
    const result = runDeploy(box.env, ['main']);
    expect(result.status, result.stderr).toBe(0);
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(0);
    expect(log(box.dockerLog)).not.toContain('up -d');
    expect(log(box.dockerLog)).toContain('caddy reload');
  });

  it('rebuilds billing without reloading caddy when only billing changes', () => {
    const box = world(release({ 'ops/billing/src/server.mjs': 'export const version = 2;\n' }));
    const result = runDeploy(box.env, ['main']);
    expect(result.status, result.stderr).toBe(0);
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(1);
    expect(log(box.dockerLog)).toContain('up -d --no-deps billing');
    expect(log(box.dockerLog)).not.toContain('caddy reload');
  });

  it('updates the bind-mounted site without a service restart', () => {
    const box = world(release({ 'ops/vps/site/index.html': 'new landing\n' }));
    const result = runDeploy(box.env, ['main']);
    expect(result.status, result.stderr).toBe(0);
    expect(readFileSync(path.join(box.root, 'site/index.html'), 'utf8')).toBe('new landing\n');
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(0);
    expect(log(box.dockerLog)).not.toContain('up -d');
    expect(log(box.dockerLog)).not.toContain('caddy reload');
    expect(log(box.curlLog)).toContain('https://omp-player.online/');
  });

  it('dry-run prints the plan and does not change the VPS', () => {
    const files = release({ 'ops/vps/Caddyfile': 'new caddy\n' });
    const box = world(files);
    const beforeTree = readFileSync(path.join(box.root, 'Caddyfile'), 'utf8');
    const before = protectedNow(box.root);
    const result = runDeploy(box.env, ['--dry-run', 'main']);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('dry-run complete');
    expect(result.stdout).toContain('would back up');
    expect(result.stdout).toContain('would reload caddy');
    expect(readFileSync(path.join(box.root, 'Caddyfile'), 'utf8')).toBe(beforeTree);
    expect(protectedNow(box.root)).toEqual(before);
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(0);
    expect(linesStarting(box.dockerLog, 'tag')).toHaveLength(0);
    expect(log(box.dockerLog)).not.toContain('up -d');
    expect(log(box.dockerLog)).not.toContain('caddy reload');
    expect(readdirSync(box.parent).filter((name) => name.startsWith('omp-vps-backup-'))).toEqual([]);
    expect(result.stdout).toContain('omp-vps-backup-main-');
  });

  it('rolls back files and the image when health checks fail', () => {
    const files = release({
      'ops/vps/Caddyfile': 'new caddy\n',
      'ops/vps/site/index.html': 'new landing\n',
      'ops/billing/src/server.mjs': 'export const version = 2;\n',
    });
    const box = world(files, { DEPLOY_TEST_HEALTH_FAIL: '1' });
    writeFileSync(path.join(box.root, 'site/extra.html'), 'keep\n');
    const before = protectedNow(box.root);
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain('rolling back');
    expect(readFileSync(path.join(box.root, 'Caddyfile'), 'utf8')).toBe('old caddy\n');
    expect(readFileSync(path.join(box.root, 'site/index.html'), 'utf8')).toBe('old landing\n');
    expect(readFileSync(path.join(box.root, 'site/extra.html'), 'utf8')).toBe('keep\n');
    expect(readFileSync(path.join(box.root, 'billing-src/src/server.mjs'), 'utf8')).toBe('export const version = 1;\n');
    expect(protectedNow(box.root)).toEqual(before);
    expect(imageId(box.env)).toBe(SEED_ID);
    expect(linesStarting(box.dockerLog, 'build').length).toBeGreaterThan(0);
    expect(log(box.dockerLog)).toContain('up -d --no-deps billing');
  });

  it('fails health when the landing still sends X-Frame-Options DENY', () => {
    const box = world(release({ 'ops/vps/site/index.html': 'new landing\n' }), { DEPLOY_TEST_LANDING_DENY: '1' });
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain("X-Frame-Options is 'DENY', want none");
    expect(result.stdout).toContain('Content-Security-Policy has no Metrika frame-ancestors');
    expect(result.stdout).not.toMatch(/billing\.omp-player\.online\/\S* X-Frame-Options/);
    expect(readFileSync(path.join(box.root, 'site/index.html'), 'utf8')).toBe('old landing\n');
  });

  it('reloads the restored Caddyfile before rollback health checks', () => {
    const box = world(
      release({
        'ops/vps/Caddyfile': 'new caddy\n',
        'ops/billing/src/server.mjs': 'export const version = 2;\n',
      }),
      { DEPLOY_TEST_HEALTH_FAIL: '1' },
    );
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    const reloadAt = result.stdout.lastIndexOf('reloading restored Caddyfile');
    const failedAt = result.stdout.lastIndexOf('health checks failed');
    expect(reloadAt, result.stdout).toBeGreaterThan(-1);
    expect(failedAt, result.stdout).toBeGreaterThan(reloadAt);
    expect(readFileSync(path.join(box.root, 'Caddyfile'), 'utf8')).toBe('old caddy\n');
    expect(log(box.dockerLog).split('\n').filter((line) => line.includes('caddy reload'))).toHaveLength(2);
  });

  it('restores the billing image when Caddy reload fails during rollback', () => {
    const box = world(
      release({
        'ops/vps/Caddyfile': 'new caddy\n',
        'ops/billing/src/server.mjs': 'export const version = 2;\n',
      }),
      { DEPLOY_TEST_DOCKER_RELOAD_FAIL: '1' },
    );
    const result = runDeploy(box.env, ['main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).not.toBe(0);
    const out = result.stdout;
    const reloadAt = out.lastIndexOf('reloading restored Caddyfile');
    const restartAt = out.lastIndexOf('restarting billing');
    expect(reloadAt, out).toBeGreaterThan(-1);
    expect(restartAt, out).toBeGreaterThan(reloadAt);
    expect(out.slice(restartAt)).not.toContain('health checks passed');
    expect(out).toContain('restored Caddyfile reload failed');
    expect(readFileSync(path.join(box.root, 'Caddyfile'), 'utf8')).toBe('old caddy\n');
    expect(readFileSync(path.join(box.root, 'billing-src/src/server.mjs'), 'utf8')).toBe('export const version = 1;\n');
    expect(imageId(box.env)).toBe(SEED_ID);
    expect(readFileSync(path.join(box.parent, 'docker-state', 'running-billing'), 'utf8').trim()).toBe(SEED_ID);
    expect(log(box.dockerLog).split('\n').filter((line) => line.includes('up -d --no-deps billing'))).toHaveLength(2);
    expect(result.stderr).toContain('reload failed');
  });

  it('rebuilds billing from the restored source when the backup has no image', () => {
    const box = world(release({ 'ops/vps/Dockerfile': 'FROM restored\n' }), { DEPLOY_TEST_NO_SEED: '1' });
    const deployed = runDeploy(box.env, ['main']);
    expect(deployed.status, `${deployed.stdout}\n${deployed.stderr}`).toBe(0);
    const backup = backupFrom(deployed.stdout);
    const manifest = readFileSync(path.join(backup, 'backup.manifest'), 'utf8');
    expect(manifest).toMatch(/^image_id=$/m);
    expect(manifest).toMatch(/^image_tag=$/m);
    const built = imageId(box.env);
    expect(built).toMatch(/^sha256:[0-9a-f]{64}$/);
    const rolled = runDeploy(box.env, ['--rollback', backup]);
    expect(rolled.status, `${rolled.stdout}\n${rolled.stderr}`).toBe(0);
    expect(rolled.stdout).toContain('backup image tag missing; rebuilding restored billing source');
    expect(readFileSync(path.join(box.root, 'Dockerfile.billing'), 'utf8')).toBe('FROM old\n');
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(2);
    const restoredId = imageId(box.env);
    expect(restoredId).not.toBe(built);
    expect(readFileSync(path.join(box.parent, 'docker-state', 'running-billing'), 'utf8').trim()).toBe(restoredId);
  });

  it('on the NUC: compose with both files, health over http :80, node --check in a container', () => {
    const box = world(release({ 'ops/billing/src/server.mjs': 'export const version = 2;\n' }), { OMP_NODE_CHECK: 'docker' });
    writeFileSync(path.join(box.root, 'docker-compose.nuc.yml'), 'services: {}\n');
    const result = runDeploy(box.env, ['main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(result.stdout).toContain('compose files: docker-compose.yml docker-compose.nuc.yml');
    const files = `-f ${box.root}/docker-compose.yml -f ${box.root}/docker-compose.nuc.yml`;
    const composeLines = linesStarting(box.dockerLog, 'compose').filter((l) => !l.includes('version') && !l.includes(' config '));
    expect(composeLines.length).toBeGreaterThan(0);
    for (const line of composeLines) expect(line).toContain(files);
    expect(composeLines.some((l) => l.includes(`${files} up -d --no-deps billing`))).toBe(true);
    const configLines = linesStarting(box.dockerLog, 'compose').filter((l) => l.includes(' config '));
    expect(configLines).toHaveLength(1);
    expect(configLines[0]).toContain('config -q');
    expect(configLines[0]).toContain('ops/vps/docker-compose.yml');
    expect(configLines[0]).toContain(`-f ${box.root}/docker-compose.nuc.yml`);
    expect(configLines[0]).not.toContain(SECRET);
    const curl = log(box.curlLog);
    expect(curl).toContain('http://billing.omp-player.online/health');
    expect(curl).toContain('http://omp-player.online/');
    expect(curl).toContain('billing.omp-player.online:80:127.0.0.1');
    expect(curl).not.toContain('https://billing.omp-player.online');
    // no host node: the check ran in the billing image, without network, source read-only
    expect(log(box.nodeLog)).toBe('');
    const runs = linesStarting(box.dockerLog, 'run');
    expect(runs.length).toBeGreaterThanOrEqual(2);
    for (const line of runs) {
      expect(line).toContain('--rm --network none');
      expect(line).toMatch(/:\/src:ro /);
      expect(line).toContain(IMAGE);
      expect(line).toContain('node --check');
    }
  });

  it('with no node on PATH and OMP_NODE_CHECK unset, the check runs in docker by itself', () => {
    const box = world(release({ 'ops/billing/src/server.mjs': 'export const version = 2;\n' }));
    // PATH without any node: the fakes (minus node) plus links to every other system tool.
    const bin = path.join(box.parent, 'bin');
    rmSync(path.join(bin, 'node'));
    const sys = path.join(box.parent, 'sys');
    mkdirSync(sys);
    for (const dir of (process.env.PATH ?? '').split(':')) {
      if (!dir || dir === bin || !existsSync(dir)) continue;
      for (const name of readdirSync(dir)) {
        if (name === 'node' || existsSync(path.join(sys, name)) || existsSync(path.join(bin, name))) continue;
        try {
          symlinkSync(path.join(dir, name), path.join(sys, name));
        } catch {
          /* duplicate or unreadable entry */
        }
      }
    }
    const env = { ...box.env, PATH: `${bin}:${sys}` };
    delete env.OMP_NODE_CHECK;
    expect(spawnSync('bash', ['-c', 'command -v node'], { env }).status).not.toBe(0);
    const result = runDeploy(env, ['main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(result.stdout).toContain('node --check: docker');
    expect(linesStarting(box.dockerLog, 'run').length).toBeGreaterThanOrEqual(2);
  });

  it('without node on the host a failing check in the container stops the deploy', () => {
    const box = world(release({ 'ops/billing/src/server.mjs': 'export const version = 2;\n' }), {
      OMP_NODE_CHECK: 'docker',
      DEPLOY_TEST_DOCKER_RUN_FAIL_ON: 'billing-src',
    });
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain('node --check failed (in ' + IMAGE + ')');
    expect(readFileSync(path.join(box.root, 'billing-src/src/server.mjs'), 'utf8')).toBe('export const version = 1;\n');
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(0);
  });

  it('OMP_COMPOSE_FILES and OMP_HEALTH_* override the defaults; bad values are refused', () => {
    const box = world(release({ 'ops/billing/src/server.mjs': 'export const version = 2;\n' }), {
      OMP_COMPOSE_FILES: 'docker-compose.yml',
      OMP_HEALTH_SCHEME: 'https',
    });
    writeFileSync(path.join(box.root, 'docker-compose.nuc.yml'), 'services: {}\n');
    const result = runDeploy(box.env, ['main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(linesStarting(box.dockerLog, 'compose').filter((l) => l.includes(' up ')).every((l) => l.includes(`-f ${box.root}/docker-compose.yml up`))).toBe(true);
    expect(log(box.curlLog)).toContain('https://billing.omp-player.online/health');
    const bad = runDeploy({ ...box.env, OMP_COMPOSE_FILES: '../etc/passwd' }, ['--dry-run', 'main']);
    expect(bad.status).not.toBe(0);
    expect(bad.stderr).toContain('bad compose file name');
    const missing = runDeploy({ ...box.env, OMP_COMPOSE_FILES: 'nope.yml' }, ['--dry-run', 'main']);
    expect(missing.stderr).toContain('compose file not found');
    const mode = runDeploy({ ...box.env, OMP_NODE_CHECK: 'maybe' }, ['--dry-run', 'main']);
    expect(mode.stderr).toContain('bad OMP_NODE_CHECK');
  });

  it('rolls back a sync when node --check fails before the image is rebuilt', () => {
    const box = world(release({ 'ops/billing/src/server.mjs': 'export const version = 2;\n' }), {
      DEPLOY_TEST_NODE_FAIL_ON: 'billing-src',
    });
    const before = protectedNow(box.root);
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain('node --check failed');
    expect(readFileSync(path.join(box.root, 'billing-src/src/server.mjs'), 'utf8')).toBe('export const version = 1;\n');
    expect(protectedNow(box.root)).toEqual(before);
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(0);
    expect(imageId(box.env)).toBe(SEED_ID);
  });

  it('restores the previous files when the image build fails', () => {
    const box = world(release({ 'ops/billing/src/server.mjs': 'export const version = 2;\n' }), {
      DEPLOY_TEST_DOCKER_BUILD_FAIL: '1',
    });
    const before = protectedNow(box.root);
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    expect(readFileSync(path.join(box.root, 'billing-src/src/server.mjs'), 'utf8')).toBe('export const version = 1;\n');
    expect(protectedNow(box.root)).toEqual(before);
    expect(imageId(box.env)).toBe(SEED_ID);
  });

  it('restores a backup with --rollback', () => {
    const files = release({
      'ops/vps/Caddyfile': 'new caddy\n',
      'ops/vps/site/index.html': 'new landing\n',
      'ops/billing/src/server.mjs': 'export const version = 2;\n',
    });
    const box = world(files);
    writeFileSync(path.join(box.root, 'site/extra.html'), 'keep\n');
    const deployed = runDeploy(box.env, ['v1.2.3']);
    expect(deployed.status, deployed.stderr).toBe(0);
    const backup = backupFrom(deployed.stdout);
    expect(backup).toContain('omp-vps-backup-v1.2.3-');
    expect(imageId(box.env)).not.toBe(SEED_ID);
    const preview = runDeploy(box.env, ['--dry-run', '--rollback', backup]);
    expect(preview.status, preview.stderr).toBe(0);
    expect(preview.stdout).toContain('dry-run complete');
    expect(preview.stdout).toContain('would docker compose up -d --no-deps billing');
    expect(readFileSync(path.join(box.root, 'Caddyfile'), 'utf8')).toBe('new caddy\n');
    const rolled = runDeploy(box.env, ['--rollback', backup]);
    expect(rolled.status, `${rolled.stdout}\n${rolled.stderr}`).toBe(0);
    expect(readFileSync(path.join(box.root, 'Caddyfile'), 'utf8')).toBe('old caddy\n');
    expect(readFileSync(path.join(box.root, 'site/extra.html'), 'utf8')).toBe('keep\n');
    expect(readFileSync(path.join(box.root, 'billing-src/src/server.mjs'), 'utf8')).toBe('export const version = 1;\n');
    expect(imageId(box.env)).toBe(SEED_ID);
    expect(readFileSync(path.join(box.root, '.env'), 'utf8')).toBe(envFile());
    const running = path.join(box.parent, 'docker-state', 'running-billing');
    expect(readFileSync(running, 'utf8').trim()).toBe(SEED_ID);
    writeFileSync(running, `sha256:${'e'.repeat(64)}`);
    const again = runDeploy(box.env, ['--rollback', backup]);
    expect(again.status, `${again.stdout}\n${again.stderr}`).toBe(0);
    expect(again.stdout).toContain('billing image already matches the backup');
    expect(again.stdout).toContain('restarting billing');
    expect(readFileSync(running, 'utf8').trim()).toBe(SEED_ID);
    expect(imageId(box.env)).toBe(SEED_ID);
  });

  it('refuses a symlink on a managed path and leaves .env alone', () => {
    const box = world(release());
    const env = readFileSync(path.join(box.root, '.env'), 'utf8');
    execFileSync('rm', ['-f', path.join(box.root, 'Caddyfile')]);
    execFileSync('ln', ['-s', path.join(box.root, '.env'), path.join(box.root, 'Caddyfile')]);
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`).toContain('symlink');
    expect(readFileSync(path.join(box.root, '.env'), 'utf8')).toBe(env);
    expect(log(box.curlLog)).not.toContain('/tarball/');
  });

  it('stops before download when BILLING_IMAGE does not match .env', () => {
    const box = world(release(), { OMP_BILLING_IMAGE: 'ghcr.io/spacesarmat/omp-billing:other' });
    const before = readFileSync(path.join(box.root, '.env'), 'utf8');
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('BILLING_IMAGE');
    expect(readFileSync(path.join(box.root, '.env'), 'utf8')).toBe(before);
    expect(log(box.curlLog)).not.toContain('/tarball/');
  });

  it('rejects an unsafe git ref before downloading', () => {
    const box = world(release());
    const result = runDeploy(box.env, ['main;touch']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('invalid git ref');
    expect(log(box.curlLog)).toBe('');
  });

  it('rejects a tarball that escapes its directory', () => {
    const box = world(release());
    const pwn = path.join(box.parent, 'pwned');
    const archive = path.join(box.parent, 'bad.tar.gz');
    execFileSync('python3', [
      '-c',
      `import tarfile, io
tar = tarfile.open(${JSON.stringify(archive)}, 'w:gz')
info = tarfile.TarInfo(${JSON.stringify(pwn)})
payload = b'nope'
info.size = len(payload)
tar.addfile(info, io.BytesIO(payload))
info2 = tarfile.TarInfo('omp-src/../escaped')
info2.size = 4
tar.addfile(info2, io.BytesIO(b'evil'))
tar.close()
`,
    ]);
    box.env.DEPLOY_TEST_TARBALL = archive;
    const before = protectedNow(box.root);
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    expect(existsSync(pwn)).toBe(false);
    expect(existsSync(path.join(box.parent, 'escaped'))).toBe(false);
    expect(protectedNow(box.root)).toEqual(before);
    expect(readFileSync(path.join(box.root, 'Caddyfile'), 'utf8')).toBe('old caddy\n');
  });

  it('does not put the GitHub token on the curl command line', () => {
    const box = world(release(), { GITHUB_TOKEN: 'super-secret-token' });
    const result = runDeploy(box.env, ['--dry-run', 'main']);
    expect(result.status, result.stderr).toBe(0);
    expect(log(box.curlLog)).not.toContain('super-secret-token');
    expect(result.stdout).not.toContain('super-secret-token');
    expect(result.stderr).not.toContain('super-secret-token');
    expect(log(box.curlLog)).toContain('--header');
  });

  it('accepts a HEAD response that advertises Content-Length and sends no body', async () => {
    const hits: string[] = [];
    const server = createServer((req, res) => {
      hits.push(`${req.method} ${req.url}`);
      const headers = { ...SECURITY_HEADERS };
      if (req.method === 'OPTIONS' && req.url === '/health') {
        res.writeHead(204, { ...headers, Allow: 'GET, HEAD, POST, OPTIONS', 'Content-Length': '0' });
        res.end();
        return;
      }
      if (req.url === '/health') {
        const body = Buffer.from('{"ok":true}');
        res.writeHead(200, {
          ...headers,
          'Content-Type': 'application/json',
          'Content-Length': String(body.length),
        });
        // HEAD keeps the length and omits the bytes. curl --request HEAD waits for them.
        if (req.method === 'HEAD') res.end();
        else res.end(body);
        return;
      }
      const page = Buffer.from(req.url === '/admin' ? '<html>admin</html>' : '<html>landing</html>');
      const pageHeaders: Record<string, string> = { ...headers };
      if (!String(req.headers.host || '').startsWith('billing.')) {
        delete pageHeaders['X-Frame-Options'];
        pageHeaders['Content-Security-Policy'] = "default-src 'self'; frame-ancestors 'self' https://metrika.yandex.ru https://metrika.yandex.by";
      }
      res.writeHead(200, { ...pageHeaders, 'Content-Type': 'text/html', 'Content-Length': String(page.length) });
      if (req.method === 'HEAD') res.end();
      else res.end(page);
    });
    const port = await listen(server);
    try {
      const box = world(release());
      writeExe(path.join(box.parent, 'bin', 'curl'), REAL_CURL);
      const result = await runDeployLive(
        {
          ...box.env,
          OMP_HEALTH_SCHEME: 'http',
          OMP_HEALTH_PORT: String(port),
          OMP_HEALTH_MAX_TIME: '3',
        },
        ['main'],
      );
      expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
      expect(hits).toContain('HEAD /health');
      expect(log(box.curlLog)).toContain('--head');
      expect(log(box.curlLog)).not.toContain('--request HEAD');
      expect(log(box.curlLog)).toContain(`http://billing.omp-player.online:${port}/health`);
      expect(result.stdout).toContain('health checks passed');
    } finally {
      await closeServer(server);
    }
  });
});

const DHT_IMAGE = 'omp-dht-peers:local';
const DHT_ID = `sha256:${'c'.repeat(64)}`;

function upLines(file: string): string[] {
  return linesStarting(file, 'compose').filter((line) => line.includes(' up '));
}

describe('ops/vps deploy syncs compose, dht-peers, and Caddyfile.nuc', SHELL, () => {
  it('dry-run prints each path and discards compose config output', () => {
    const files = release({
      'ops/vps/docker-compose.yml': 'name: omp-vps\n# INDEXER_HASH=$2a$14$SECRETVALUEKEEPTHESEBYTES\n',
      'ops/vps/dht-peers/src/main.mjs': 'export const peers = 9;\n',
      'ops/vps/Caddyfile.nuc': 'new caddy nuc\n',
    });
    const box = world(files, { DEPLOY_TEST_COMPOSE_CONFIG_LEAK: '1' });
    const compose = readFileSync(path.join(box.root, 'docker-compose.yml'), 'utf8');
    const result = runDeploy(box.env, ['--dry-run', 'main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(result.stdout).toContain('docker-compose.yml would change');
    expect(result.stdout).toContain('dht-peers would change');
    expect(result.stdout).toContain('Caddyfile.nuc would change');
    expect(result.stdout).toContain('Caddyfile unchanged');
    expect(result.stdout).toContain('site unchanged');
    expect(result.stdout).toContain('billing source unchanged');
    expect(result.stdout).toContain('Dockerfile.billing unchanged');
    expect(result.stdout).toContain('would docker compose up -d --no-deps billing');
    expect(result.stdout).toContain(`would build ${DHT_IMAGE} and docker compose --profile dht up -d --no-deps dht-peers`);
    expect(result.stdout).toContain('would not reload caddy');
    expect(result.stdout).toContain('compose config ok');
    expect(result.stdout).not.toContain('SECRETVALUE');
    expect(result.stderr).not.toContain('SECRETVALUE');
    expect(readFileSync(path.join(box.root, 'docker-compose.yml'), 'utf8')).toBe(compose);
    expect(readFileSync(path.join(box.root, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 1;\n');
    expect(readFileSync(path.join(box.root, 'Caddyfile.nuc'), 'utf8')).toBe('old caddy nuc\n');
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(0);
    expect(linesStarting(box.dockerLog, 'tag')).toHaveLength(0);
    expect(log(box.dockerLog)).not.toContain('up -d');
    expect(log(box.dockerLog)).toContain('config -q');
    expect(log(box.dockerLog)).not.toContain('SECRETVALUE');
    expect(readdirSync(box.parent).filter((name) => name.startsWith('omp-vps-backup-'))).toEqual([]);
  });

  it('refuses a compose file that does not render, without printing it or changing the host', () => {
    const files = release({
      'ops/vps/docker-compose.yml': 'name: omp-vps\n# INDEXER_HASH=$2a$14$SECRETVALUEKEEPTHESEBYTES\n',
    });
    const box = world(files, { DEPLOY_TEST_COMPOSE_CONFIG_FAIL: '1' });
    const before = protectedNow(box.root);
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('compose config failed');
    expect(result.stdout).not.toContain('SECRETVALUE');
    expect(result.stderr).not.toContain('SECRETVALUE');
    expect(protectedNow(box.root)).toEqual(before);
    expect(log(box.dockerLog)).not.toContain('up -d');
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(0);
    expect(readdirSync(box.parent).filter((name) => name.startsWith('omp-vps-backup-'))).toEqual([]);
  });

  it('publishes compose and dht-peers, recreates only those services, and keeps the Caddyfile.nuc inode', () => {
    const files = release({
      'ops/vps/docker-compose.yml': 'name: omp-vps\n# BILLING_CLAIM_IP_MAX\n',
      'ops/vps/dht-peers/src/main.mjs': 'export const peers = 3;\n',
      'ops/vps/Caddyfile.nuc': 'new caddy nuc\n',
    });
    const box = world(files, { DEPLOY_TEST_DHT_SEED_ID: DHT_ID });
    mkdirSync(path.join(box.root, 'dht-peers/node_modules/pkg'), { recursive: true });
    mkdirSync(path.join(box.root, 'dht-peers/data'), { recursive: true });
    writeFileSync(path.join(box.root, 'dht-peers/node_modules/pkg/index.js'), 'keep-modules\n');
    writeFileSync(path.join(box.root, 'dht-peers/data/local.txt'), 'keep-data\n');
    writeFileSync(path.join(box.root, 'dht-peers/src/extra.mjs'), 'remove-me\n');
    const nuc = path.join(box.root, 'Caddyfile.nuc');
    const ino = statSync(nuc).ino;
    const before = protectedNow(box.root);
    const result = runDeploy(box.env, ['main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(readFileSync(path.join(box.root, 'docker-compose.yml'), 'utf8')).toContain('BILLING_CLAIM_IP_MAX');
    expect(readFileSync(path.join(box.root, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 3;\n');
    expect(existsSync(path.join(box.root, 'dht-peers/src/extra.mjs'))).toBe(false);
    expect(readFileSync(path.join(box.root, 'dht-peers/node_modules/pkg/index.js'), 'utf8')).toBe('keep-modules\n');
    expect(readFileSync(path.join(box.root, 'dht-peers/data/local.txt'), 'utf8')).toBe('keep-data\n');
    expect(readFileSync(nuc, 'utf8')).toBe('new caddy nuc\n');
    expect(statSync(nuc).ino).toBe(ino);
    expect(readFileSync(path.join(box.root, '.env'), 'utf8')).toBe(before.env);
    expect(readFileSync(path.join(box.root, 'data/billing/billing.db'), 'utf8')).toBe(before.db);
    expect(readFileSync(path.join(box.root, 'jacred/init.yaml'), 'utf8')).toBe(before.jacred);
    expect(result.stdout).not.toContain('SECRETVALUE');
    expect(result.stderr).not.toContain('SECRETVALUE');
    const backup = backupFrom(result.stdout);
    expect(readFileSync(path.join(backup, 'docker-compose.yml'), 'utf8')).toBe('name: omp-vps\n');
    expect(readFileSync(path.join(backup, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 1;\n');
    expect(readFileSync(path.join(backup, 'Caddyfile.nuc'), 'utf8')).toBe('old caddy nuc\n');
    expect(existsSync(path.join(backup, 'dht-peers/data'))).toBe(false);
    const manifest = readFileSync(path.join(backup, 'backup.manifest'), 'utf8');
    expect(manifest).toContain('had_compose=1');
    expect(manifest).toContain('had_dht=1');
    expect(manifest).toContain('had_caddyfile_nuc=1');
    expect(manifest).toContain(`dht_image_id=${DHT_ID}`);
    expect(manifest).toContain('dht_running=0');
    expect(existsSync(path.join(backup, '.env'))).toBe(false);
    const ups = upLines(box.dockerLog);
    expect(ups.length).toBeGreaterThan(0);
    for (const line of ups) {
      expect(line).toContain('--no-deps');
      expect(line.includes(' up -d --no-deps billing') || line.includes(' up -d --no-deps dht-peers')).toBe(true);
    }
    expect(ups.some((line) => line.includes('--profile dht') && line.includes('up -d --no-deps dht-peers'))).toBe(true);
    expect(log(box.dockerLog)).not.toContain('caddy reload');
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(1);
    expect(linesStarting(box.dockerLog, 'build')[0]).toContain('dht-peers/Dockerfile');
    expect(imageId(box.env)).toBe(SEED_ID);
    expect(imageId(box.env, DHT_IMAGE)).not.toBe(DHT_ID);
  });

  it('publishes docker-restart and restores the previous file from the backup', () => {
    const files = release({
      'ops/vps/docker-restart/server.mjs': 'export const restart = 2;\n',
    });
    const box = world(files);
    mkdirSync(path.join(box.root, 'docker-restart'), { recursive: true });
    writeFileSync(path.join(box.root, 'docker-restart/server.mjs'), 'export const restart = 1;\n');
    const result = runDeploy(box.env, ['main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(readFileSync(path.join(box.root, 'docker-restart/server.mjs'), 'utf8')).toBe('export const restart = 2;\n');
    const backup = backupFrom(result.stdout);
    expect(readFileSync(path.join(backup, 'docker-restart/server.mjs'), 'utf8')).toBe('export const restart = 1;\n');
    expect(readFileSync(path.join(backup, 'backup.manifest'), 'utf8')).toContain('had_restart=1');
    const rolled = runDeploy(box.env, ['--rollback', backup]);
    expect(rolled.status, `${rolled.stdout}\n${rolled.stderr}`).toBe(0);
    expect(readFileSync(path.join(box.root, 'docker-restart/server.mjs'), 'utf8')).toBe('export const restart = 1;\n');
    expect(log(box.dockerLog)).not.toContain('--profile restart');
  });

  it('recreates a running docker-restart helper when its file changes and does not start a stopped one', () => {
    const stopped = world(release({ 'ops/vps/docker-restart/server.mjs': 'export const restart = 2;\n' }));
    mkdirSync(path.join(stopped.root, 'docker-restart'), { recursive: true });
    writeFileSync(path.join(stopped.root, 'docker-restart/server.mjs'), 'export const restart = 1;\n');
    const off = runDeploy(stopped.env, ['main']);
    expect(off.status, `${off.stdout}\n${off.stderr}`).toBe(0);
    expect(log(stopped.dockerLog)).not.toContain('--profile restart');

    const withHelper = 'name: omp-vps\nservices:\n  docker-restart:\n    image: node:24-alpine\n';
    const box = world(release({
      'ops/vps/docker-compose.yml': withHelper,
      'ops/vps/docker-restart/server.mjs': 'export const restart = 3;\n',
    }));
    writeFileSync(path.join(box.root, 'docker-compose.yml'), withHelper);
    mkdirSync(path.join(box.root, 'docker-restart'), { recursive: true });
    writeFileSync(path.join(box.root, 'docker-restart/server.mjs'), 'export const restart = 1;\n');
    const state = path.join(box.parent, 'docker-state');
    mkdirSync(state, { recursive: true });
    writeFileSync(path.join(state, 'running-restart'), 'on');
    const result = runDeploy(box.env, ['main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(readFileSync(path.join(box.root, 'docker-restart/server.mjs'), 'utf8')).toBe('export const restart = 3;\n');
    const ups = upLines(box.dockerLog).filter((line) => line.includes('docker-restart'));
    expect(ups).toHaveLength(1);
    expect(ups[0]).toContain('--profile restart');
    expect(ups[0]).toContain('--no-deps');
    expect(ups[0]).toContain('--force-recreate');
    const backup = backupFrom(result.stdout);
    const rolled = runDeploy(box.env, ['--rollback', backup]);
    expect(rolled.status, `${rolled.stdout}\n${rolled.stderr}`).toBe(0);
    expect(readFileSync(path.join(box.root, 'docker-restart/server.mjs'), 'utf8')).toBe('export const restart = 1;\n');
    const again = upLines(box.dockerLog).filter((line) => line.includes('docker-restart'));
    expect(again.length).toBeGreaterThanOrEqual(2);
    expect(again[again.length - 1]).toContain('--force-recreate');
  });

  it('rolls billing back when the old compose has no docker-restart service', () => {
    const files = release({
      'ops/vps/docker-compose.yml': 'name: omp-vps\nservices:\n  docker-restart:\n    image: node:24-alpine\n',
      'ops/vps/docker-restart/server.mjs': 'export const restart = 2;\n',
      'ops/billing/src/server.mjs': 'export const version = 2;\n',
    });
    const box = world(files);
    const state = path.join(box.parent, 'docker-state');
    mkdirSync(state, { recursive: true });
    writeFileSync(path.join(state, 'running-restart'), 'on');
    const deployed = runDeploy(box.env, ['main']);
    expect(deployed.status, `${deployed.stdout}\n${deployed.stderr}`).toBe(0);
    expect(readFileSync(path.join(box.root, 'billing-src/src/server.mjs'), 'utf8')).toBe('export const version = 2;\n');
    const backup = backupFrom(deployed.stdout);
    const rolled = runDeploy(box.env, ['--rollback', backup]);
    expect(rolled.status, `${rolled.stdout}\n${rolled.stderr}`).toBe(0);
    expect(readFileSync(path.join(box.root, 'billing-src/src/server.mjs'), 'utf8')).toBe('export const version = 1;\n');
    expect(readFileSync(path.join(box.root, 'docker-compose.yml'), 'utf8')).toBe('name: omp-vps\n');
    expect(existsSync(path.join(state, 'running-restart'))).toBe(false);
  });

  it('a compose-only change recreates billing and does not start a stopped dht-peers', () => {
    const box = world(release({ 'ops/vps/docker-compose.yml': 'name: omp-vps\n# claim\n' }));
    const result = runDeploy(box.env, ['main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(readFileSync(path.join(box.root, 'docker-compose.yml'), 'utf8')).toContain('# claim');
    const ups = upLines(box.dockerLog);
    expect(ups).toHaveLength(1);
    expect(ups[0]).toContain('up -d --no-deps billing');
    expect(ups[0]).not.toContain('dht-peers');
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(0);
    expect(log(box.dockerLog)).not.toContain('caddy reload');
    expect(existsSync(path.join(box.parent, 'docker-state', 'running-dht'))).toBe(false);
  });

  it('a compose change recreates a running dht-peers container without rebuilding it', () => {
    const box = world(release({ 'ops/vps/docker-compose.yml': 'name: omp-vps\nservices:\n  dht-peers:\n    image: omp-dht-peers:local\n' }), {
      DEPLOY_TEST_DHT_SEED_ID: DHT_ID,
    });
    const state = path.join(box.parent, 'docker-state');
    mkdirSync(state, { recursive: true });
    writeFileSync(path.join(state, 'running-dht'), DHT_ID);
    const result = runDeploy(box.env, ['main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    const ups = upLines(box.dockerLog);
    expect(ups.some((line) => line.includes('up -d --no-deps billing'))).toBe(true);
    expect(ups.some((line) => line.includes('--profile dht') && line.includes('up -d --no-deps dht-peers'))).toBe(true);
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(0);
    expect(imageId(box.env, DHT_IMAGE)).toBe(DHT_ID);
  });

  it('on the NUC reloads Caddy when Caddyfile.nuc changes and not when only the VPS Caddyfile changes', () => {
    const nucBox = world(release({ 'ops/vps/Caddyfile.nuc': 'new caddy nuc\n' }));
    writeFileSync(path.join(nucBox.root, 'docker-compose.nuc.yml'), 'services: {}\n');
    const nuc = path.join(nucBox.root, 'Caddyfile.nuc');
    const ino = statSync(nuc).ino;
    const nucResult = runDeploy(nucBox.env, ['main']);
    expect(nucResult.status, `${nucResult.stdout}\n${nucResult.stderr}`).toBe(0);
    expect(readFileSync(nuc, 'utf8')).toBe('new caddy nuc\n');
    expect(statSync(nuc).ino).toBe(ino);
    expect(log(nucBox.dockerLog)).toContain('caddy reload');
    expect(upLines(nucBox.dockerLog)).toHaveLength(0);
    expect(linesStarting(nucBox.dockerLog, 'build')).toHaveLength(0);

    const vpsFile = world(release({ 'ops/vps/Caddyfile': 'new caddy\n' }));
    writeFileSync(path.join(vpsFile.root, 'docker-compose.nuc.yml'), 'services: {}\n');
    const fileResult = runDeploy(vpsFile.env, ['main']);
    expect(fileResult.status, `${fileResult.stdout}\n${fileResult.stderr}`).toBe(0);
    expect(readFileSync(path.join(vpsFile.root, 'Caddyfile'), 'utf8')).toBe('new caddy\n');
    expect(readFileSync(path.join(vpsFile.root, 'Caddyfile.nuc'), 'utf8')).toBe('old caddy nuc\n');
    expect(log(vpsFile.dockerLog)).not.toContain('caddy reload');
    expect(upLines(vpsFile.dockerLog)).toHaveLength(0);
  });

  it('rolls back compose, dht-peers, Caddyfile.nuc, and the dht image when health checks fail', () => {
    const files = release({
      'ops/vps/docker-compose.yml': 'name: omp-vps\n# claim\n',
      'ops/vps/dht-peers/src/main.mjs': 'export const peers = 4;\n',
      'ops/vps/Caddyfile.nuc': 'new caddy nuc\n',
      'ops/billing/src/server.mjs': 'export const version = 2;\n',
    });
    const box = world(files, { DEPLOY_TEST_HEALTH_FAIL: '1', DEPLOY_TEST_DHT_SEED_ID: DHT_ID });
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain('rolling back');
    expect(result.stdout).toContain('stopping omp-dht-peers');
    expect(readFileSync(path.join(box.root, 'docker-compose.yml'), 'utf8')).toBe('name: omp-vps\n');
    expect(readFileSync(path.join(box.root, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 1;\n');
    expect(readFileSync(path.join(box.root, 'Caddyfile.nuc'), 'utf8')).toBe('old caddy nuc\n');
    expect(readFileSync(path.join(box.root, 'billing-src/src/server.mjs'), 'utf8')).toBe('export const version = 1;\n');
    expect(readFileSync(path.join(box.root, '.env'), 'utf8')).toBe(envFile());
    expect(imageId(box.env)).toBe(SEED_ID);
    expect(imageId(box.env, DHT_IMAGE)).toBe(DHT_ID);
    expect(existsSync(path.join(box.parent, 'docker-state', 'running-dht'))).toBe(false);
    expect(linesStarting(box.dockerLog, 'rmi')).toHaveLength(0);
    const ups = upLines(box.dockerLog);
    expect(ups.every((line) => line.includes('--no-deps'))).toBe(true);
    expect(ups.some((line) => line.includes('dht-peers'))).toBe(true);
    expect(result.stdout).not.toContain('SECRETVALUE');
    expect(result.stderr).not.toContain('SECRETVALUE');
  });

  it('on the NUC a failed health check reloads the restored Caddyfile.nuc', () => {
    const box = world(release({ 'ops/vps/Caddyfile.nuc': 'new caddy nuc\n' }), { DEPLOY_TEST_HEALTH_FAIL: '1' });
    writeFileSync(path.join(box.root, 'docker-compose.nuc.yml'), 'services: {}\n');
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    const reloadAt = result.stdout.lastIndexOf('reloading restored Caddyfile.nuc');
    const failedAt = result.stdout.lastIndexOf('health checks failed');
    expect(reloadAt, result.stdout).toBeGreaterThan(-1);
    expect(failedAt, result.stdout).toBeGreaterThan(reloadAt);
    expect(readFileSync(path.join(box.root, 'Caddyfile.nuc'), 'utf8')).toBe('old caddy nuc\n');
    expect(log(box.dockerLog).split('\n').filter((line) => line.includes('caddy reload'))).toHaveLength(2);
  });

  it('puts a running dht-peers back on the backup image', () => {
    const box = world(release({ 'ops/vps/dht-peers/src/main.mjs': 'export const peers = 8;\n' }), {
      DEPLOY_TEST_HEALTH_FAIL: '1',
      DEPLOY_TEST_DHT_SEED_ID: DHT_ID,
    });
    const state = path.join(box.parent, 'docker-state');
    mkdirSync(state, { recursive: true });
    writeFileSync(path.join(state, 'running-dht'), DHT_ID);
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    const rolled = result.stdout.lastIndexOf('rolling back');
    expect(result.stdout.indexOf('restarting dht-peers', rolled), result.stdout).toBeGreaterThan(rolled);
    expect(result.stdout).not.toContain('stopping omp-dht-peers');
    expect(readFileSync(path.join(box.root, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 1;\n');
    expect(imageId(box.env, DHT_IMAGE)).toBe(DHT_ID);
    expect(readFileSync(path.join(state, 'running-dht'), 'utf8').trim()).toBe(DHT_ID);
  });

  it('accepts a rebuilt sidecar image when the saved tag is gone', () => {
    const box = world(release({ 'ops/vps/dht-peers/src/main.mjs': 'export const peers = 8;\n' }), {
      DEPLOY_TEST_DHT_SEED_ID: DHT_ID,
    });
    const state = path.join(box.parent, 'docker-state');
    mkdirSync(state, { recursive: true });
    writeFileSync(path.join(state, 'running-dht'), DHT_ID);
    const deployed = runDeploy(box.env, ['main']);
    expect(deployed.status, `${deployed.stdout}\n${deployed.stderr}`).toBe(0);
    const backup = backupFrom(deployed.stdout);
    const manifest = readFileSync(path.join(backup, 'backup.manifest'), 'utf8');
    const savedTag = manifest.match(/^dht_image_tag=(.+)$/m)?.[1] ?? '';
    expect(savedTag).toMatch(/^omp-dht-peers:backup-/);
    expect(manifest).toContain(`dht_image_id=${DHT_ID}`);
    execFileSync('docker', ['rmi', savedTag], { env: box.env });
    const rolled = runDeploy(box.env, ['--rollback', backup]);
    expect(rolled.status, `${rolled.stdout}\n${rolled.stderr}`).toBe(0);
    expect(rolled.stdout).toContain('dht backup image tag missing; rebuilding restored dht-peers source');
    expect(rolled.stdout).not.toContain(`want ${DHT_ID}`);
    const rebuilt = imageId(box.env, DHT_IMAGE);
    expect(rebuilt).not.toBe(DHT_ID);
    expect(readFileSync(path.join(state, 'running-dht'), 'utf8').trim()).toBe(rebuilt);
    expect(readFileSync(path.join(box.root, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 1;\n');
    const again = runDeploy(box.env, ['--rollback', backup]);
    expect(again.status, `${again.stdout}\n${again.stderr}`).toBe(0);
    expect(again.stdout).not.toContain(`want ${DHT_ID}`);
    const againId = imageId(box.env, DHT_IMAGE);
    expect(readFileSync(path.join(state, 'running-dht'), 'utf8').trim()).toBe(againId);
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(3);
  });

  it('removes a dht image created by this deploy when the backup had none', () => {
    const box = world(release({ 'ops/vps/dht-peers/src/main.mjs': 'export const peers = 8;\n' }), {
      DEPLOY_TEST_HEALTH_FAIL: '1',
    });
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain('stopping omp-dht-peers');
    expect(linesStarting(box.dockerLog, 'rmi')).toHaveLength(1);
    expect(readFileSync(path.join(box.root, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 1;\n');
    expect(() => imageId(box.env, DHT_IMAGE)).toThrow();
  });

  it('a second rollback restarts the sidecar when the first restart left the old container image', () => {
    const box = world(release({ 'ops/vps/dht-peers/src/main.mjs': 'export const peers = 8;\n' }), {
      DEPLOY_TEST_DHT_SEED_ID: DHT_ID,
    });
    const state = path.join(box.parent, 'docker-state');
    mkdirSync(state, { recursive: true });
    writeFileSync(path.join(state, 'running-dht'), DHT_ID);
    const deployed = runDeploy(box.env, ['main']);
    expect(deployed.status, `${deployed.stdout}\n${deployed.stderr}`).toBe(0);
    const backup = backupFrom(deployed.stdout);
    const built = readFileSync(path.join(state, 'running-dht'), 'utf8').trim();
    expect(built).not.toBe(DHT_ID);
    const first = runDeploy({ ...box.env, DEPLOY_TEST_DOCKER_DHT_UP_FAIL: '1' }, ['--rollback', backup]);
    expect(first.status).not.toBe(0);
    expect(first.stderr).toContain('dht up failed');
    expect(first.stdout).toContain('dht-peers restore failed');
    expect(readFileSync(path.join(box.root, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 1;\n');
    expect(readFileSync(path.join(state, 'running-dht'), 'utf8').trim()).toBe(built);
    const second = runDeploy(box.env, ['--rollback', backup]);
    expect(second.status, `${second.stdout}\n${second.stderr}`).toBe(0);
    expect(second.stdout).toContain('restarting dht-peers');
    expect(readFileSync(path.join(state, 'running-dht'), 'utf8').trim()).toBe(DHT_ID);
    expect(imageId(box.env, DHT_IMAGE)).toBe(DHT_ID);
  });

  it('a second rollback stops the sidecar when the first stop failed', () => {
    const box = world(release({ 'ops/vps/dht-peers/src/main.mjs': 'export const peers = 8;\n' }));
    const deployed = runDeploy(box.env, ['main']);
    expect(deployed.status, `${deployed.stdout}\n${deployed.stderr}`).toBe(0);
    const backup = backupFrom(deployed.stdout);
    const running = path.join(box.parent, 'docker-state', 'running-dht');
    expect(existsSync(running)).toBe(true);
    const first = runDeploy({ ...box.env, DEPLOY_TEST_DOCKER_STOP_FAIL: '1' }, ['--rollback', backup]);
    expect(first.status).not.toBe(0);
    expect(first.stderr).toContain('stop failed');
    expect(readFileSync(path.join(box.root, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 1;\n');
    expect(existsSync(running)).toBe(true);
    const second = runDeploy(box.env, ['--rollback', backup]);
    expect(second.status, `${second.stdout}\n${second.stderr}`).toBe(0);
    expect(second.stdout).toContain('stopping omp-dht-peers');
    expect(existsSync(running)).toBe(false);
    expect(linesStarting(box.dockerLog, 'stop').some((line) => line === 'stop omp-dht-peers')).toBe(true);
  });

  it('stops a new sidecar by container name when the backup compose has no dht-peers service', () => {
    const files = release({
      'ops/vps/docker-compose.yml': 'name: omp-vps\nservices:\n  dht-peers:\n    image: omp-dht-peers:local\n',
      'ops/vps/dht-peers/src/main.mjs': 'export const peers = 8;\n',
    });
    const box = world(files, { DEPLOY_TEST_HEALTH_FAIL: '1' });
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    expect(readFileSync(path.join(box.root, 'docker-compose.yml'), 'utf8')).toBe('name: omp-vps\n');
    expect(readFileSync(path.join(box.root, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 1;\n');
    expect(result.stdout).toContain('stopping omp-dht-peers');
    expect(existsSync(path.join(box.parent, 'docker-state', 'running-dht'))).toBe(false);
    expect(log(box.dockerLog)).not.toContain('stop dht-peers');
    expect(linesStarting(box.dockerLog, 'stop')).toContain('stop omp-dht-peers');
  });

  it('deploys a ref that predates dht-peers and leaves the sidecar in place', () => {
    const files = release({ 'ops/billing/src/server.mjs': 'export const version = 2;\n' });
    delete files['ops/vps/dht-peers/Dockerfile'];
    delete files['ops/vps/dht-peers/package.json'];
    delete files['ops/vps/dht-peers/src/main.mjs'];
    const box = world(files);
    writeFileSync(path.join(box.root, 'dht-peers/src/keep-old.mjs'), 'stay\n');
    const result = runDeploy(box.env, ['v0.20.8-beta.6']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(result.stdout).toContain('release has no dht-peers; leaving the sidecar unchanged');
    expect(readFileSync(path.join(box.root, 'dht-peers/src/keep-old.mjs'), 'utf8')).toBe('stay\n');
    expect(readFileSync(path.join(box.root, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 1;\n');
    expect(readFileSync(path.join(box.root, 'billing-src/src/server.mjs'), 'utf8')).toBe('export const version = 2;\n');
    expect(upLines(box.dockerLog).every((line) => line.includes('up -d --no-deps billing') && !line.includes('dht-peers'))).toBe(true);
    expect(log(box.dockerLog)).not.toContain('dht-peers/Dockerfile');
  });

  it('does not restart a running sidecar when an older compose has no dht-peers service', () => {
    const files = release();
    delete files['ops/vps/dht-peers/Dockerfile'];
    delete files['ops/vps/dht-peers/package.json'];
    delete files['ops/vps/dht-peers/src/main.mjs'];
    const box = world(files);
    writeFileSync(
      path.join(box.root, 'docker-compose.yml'),
      'name: omp-vps\nservices:\n  dht-peers:\n    image: omp-dht-peers:local\n',
    );
    writeFileSync(path.join(box.root, 'dht-peers/src/keep-old.mjs'), 'stay\n');
    const state = path.join(box.parent, 'docker-state');
    mkdirSync(state, { recursive: true });
    writeFileSync(path.join(state, 'running-dht'), DHT_ID);
    const result = runDeploy(box.env, ['v0.20.8-beta.2']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(result.stdout).toContain('release compose has no dht-peers service; leaving the sidecar unchanged');
    expect(readFileSync(path.join(box.root, 'docker-compose.yml'), 'utf8')).toBe('name: omp-vps\n');
    expect(readFileSync(path.join(box.root, 'dht-peers/src/keep-old.mjs'), 'utf8')).toBe('stay\n');
    expect(readFileSync(path.join(box.root, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 1;\n');
    expect(readFileSync(path.join(state, 'running-dht'), 'utf8').trim()).toBe(DHT_ID);
    expect(upLines(box.dockerLog).some((line) => line.includes('dht-peers'))).toBe(false);
    expect(upLines(box.dockerLog).some((line) => line.includes('up -d --no-deps billing'))).toBe(true);
  });

  it('rejects a release that has a partial dht-peers directory', () => {
    const files = release();
    delete files['ops/vps/dht-peers/Dockerfile'];
    delete files['ops/vps/dht-peers/package.json'];
    const box = world(files);
    const result = runDeploy(box.env, ['main']);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('archive is missing ops/vps/dht-peers/Dockerfile');
    expect(readFileSync(path.join(box.root, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 1;\n');
    expect(linesStarting(box.dockerLog, 'build')).toHaveLength(0);
  });

  it('passes DHT_IMAGE and DHT_CONTAINER into compose and refuses a different .env', () => {
    const image = 'omp-dht-peers:custom';
    const container = 'omp-dht-custom';
    const box = world(release({ 'ops/vps/dht-peers/src/main.mjs': 'export const peers = 9;\n' }), {
      OMP_DHT_IMAGE: image,
      OMP_DHT_CONTAINER: container,
    });
    const result = runDeploy(box.env, ['main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(log(box.dockerLog)).toContain(`dht-env DHT_IMAGE=${image} DHT_CONTAINER=${container}`);
    expect(linesStarting(box.dockerLog, 'build').some((line) => line.includes(`-t ${image}`))).toBe(true);
    expect(upLines(box.dockerLog).some((line) => line.includes('--profile dht') && line.includes('up -d --no-deps dht-peers'))).toBe(true);
    expect(imageId(box.env, image)).toMatch(/^sha256:[0-9a-f]{64}$/);

    const mismatch = world(release());
    writeFileSync(path.join(mismatch.root, '.env'), `${envFile()}DHT_IMAGE=other:tag\nDHT_CONTAINER=other-name\n`);
    const refused = runDeploy(mismatch.env, ['main']);
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toContain(".env DHT_IMAGE is 'other:tag'");
    expect(refused.stderr).not.toContain('SECRETVALUE');
    expect(log(mismatch.curlLog)).not.toContain('/tarball/');
    expect(readFileSync(path.join(mismatch.root, 'docker-compose.yml'), 'utf8')).toBe('name: omp-vps\n');

    const containerOnly = world(release());
    writeFileSync(path.join(containerOnly.root, '.env'), `${envFile()}DHT_CONTAINER=other-name\n`);
    const refusedContainer = runDeploy(containerOnly.env, ['main']);
    expect(refusedContainer.status).not.toBe(0);
    expect(refusedContainer.stderr).toContain(".env DHT_CONTAINER is 'other-name'");
    expect(log(containerOnly.curlLog)).not.toContain('/tarball/');
  });

  it('a backup from before these paths were recorded does not remove them', () => {
    const files = release({
      'ops/vps/Caddyfile': 'new caddy\n',
      'ops/vps/Caddyfile.nuc': 'new caddy nuc\n',
      'ops/vps/docker-compose.yml': 'name: omp-vps\n# claim\n',
      'ops/vps/dht-peers/src/main.mjs': 'export const peers = 5;\n',
    });
    const box = world(files);
    const deployed = runDeploy(box.env, ['main']);
    expect(deployed.status, `${deployed.stdout}\n${deployed.stderr}`).toBe(0);
    const backup = backupFrom(deployed.stdout);
    const manifestPath = path.join(backup, 'backup.manifest');
    const kept = readFileSync(manifestPath, 'utf8')
      .split('\n')
      .filter((line) => !/^(had_compose|had_dht|had_caddyfile_nuc|dht_)/.test(line))
      .join('\n');
    writeFileSync(manifestPath, kept.endsWith('\n') ? kept : `${kept}\n`);
    const rolled = runDeploy(box.env, ['--rollback', backup]);
    expect(rolled.status, `${rolled.stdout}\n${rolled.stderr}`).toBe(0);
    expect(readFileSync(path.join(box.root, 'Caddyfile'), 'utf8')).toBe('old caddy\n');
    expect(readFileSync(path.join(box.root, 'Caddyfile.nuc'), 'utf8')).toBe('new caddy nuc\n');
    expect(readFileSync(path.join(box.root, 'docker-compose.yml'), 'utf8')).toContain('# claim');
    expect(readFileSync(path.join(box.root, 'dht-peers/src/main.mjs'), 'utf8')).toBe('export const peers = 5;\n');
  });
});

describe('ops/vps ssh deploy', SHELL, () => {
  const SSH = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "\${DEPLOY_TEST_SSH_LOG:?}"
if [[ "$*" == *mktemp* ]]; then
  printf '%s\\n' /tmp/omp-deploy.testdir
fi
exit 0
`;
  const SCP = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "\${DEPLOY_TEST_SCP_LOG:?}"
exit 0
`;

  function runSsh(env: NodeJS.ProcessEnv): Run {
    const result = spawnSync('bash', [path.resolve('ops/vps/ssh-deploy.sh')], { env, encoding: 'utf8' });
    return { status: result.status ?? 1, stdout: text(result.stdout), stderr: text(result.stderr) };
  }

  it('stops when the VPS secrets are missing', () => {
    const result = runSsh({ ...process.env, VPS_HOST: '', VPS_SSH_KEY: '', REF: 'main' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('VPS_HOST');
    expect(result.stderr).toContain('VPS_SSH_KEY');
  });

  it('runs deploy.sh over SSH without placing the token on the command line', () => {
    const parent = path.join(tmpdir(), `omp-ssh-${Date.now()}-${Math.random().toString(16).slice(2)}`);
    const bin = path.join(parent, 'bin');
    mkdirSync(bin, { recursive: true });
    writeExe(path.join(bin, 'ssh'), SSH);
    writeExe(path.join(bin, 'scp'), SCP);
    const sshLog = path.join(parent, 'ssh.log');
    const scpLog = path.join(parent, 'scp.log');
    writeFileSync(sshLog, '');
    writeFileSync(scpLog, '');
    const result = runSsh({
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      VPS_HOST: '203.0.113.10',
      VPS_SSH_KEY: 'SECRETKEYMATERIAL',
      VPS_KNOWN_HOSTS: '203.0.113.10 ssh-ed25519 AAAATESTHOSTKEY',
      REF: 'feat/billing',
      DRY_RUN: 'true',
      GH_TOKEN: 'super-secret-token',
      DEPLOY_TEST_SSH_LOG: sshLog,
      DEPLOY_TEST_SCP_LOG: scpLog,
    });
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    const ssh = log(sshLog);
    const scp = log(scpLog);
    expect(ssh).toContain('root@203.0.113.10');
    expect(ssh).toContain('/tmp/omp-deploy.testdir/deploy.sh');
    expect(ssh).toContain('--dry-run');
    expect(ssh).toContain('feat/billing');
    expect(ssh).not.toContain('super-secret-token');
    expect(ssh).not.toContain('SECRETKEYMATERIAL');
    expect(scp).toContain('deploy.sh');
    expect(scp).toContain('/token');
    expect(scp).not.toContain('super-secret-token');
    expect(scp).not.toContain('SECRETKEYMATERIAL');
    expect(ssh).toContain('StrictHostKeyChecking=yes');
    expect(ssh).not.toContain('StrictHostKeyChecking=accept-new');
  });

  it('refuses to deploy without a pinned host key before any SSH call', () => {
    const parent = path.join(tmpdir(), `omp-ssh-${Date.now()}-${Math.random().toString(16).slice(2)}`);
    const bin = path.join(parent, 'bin');
    mkdirSync(bin, { recursive: true });
    writeExe(path.join(bin, 'ssh'), SSH);
    writeExe(path.join(bin, 'scp'), SCP);
    const sshLog = path.join(parent, 'ssh.log');
    const scpLog = path.join(parent, 'scp.log');
    const result = runSsh({
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      VPS_HOST: '203.0.113.10',
      VPS_SSH_KEY: 'SECRETKEYMATERIAL',
      REF: 'main',
      GH_TOKEN: 'super-secret-token',
      DEPLOY_TEST_SSH_LOG: sshLog,
      DEPLOY_TEST_SCP_LOG: scpLog,
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('VPS_KNOWN_HOSTS');
    expect(log(sshLog)).toBe('');
    expect(log(scpLog)).toBe('');
  });

  it('does not copy the GitHub token when the host key check fails', () => {
    const parent = path.join(tmpdir(), `omp-ssh-${Date.now()}-${Math.random().toString(16).slice(2)}`);
    const bin = path.join(parent, 'bin');
    mkdirSync(bin, { recursive: true });
    writeExe(
      path.join(bin, 'ssh'),
      `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "\${DEPLOY_TEST_SSH_LOG:?}"
while [[ $# -gt 0 ]]; do
  if [[ "$1" == "-i" ]]; then
    workdir="$(dirname "$2")"
    if [[ -f "$workdir/token" ]]; then
      printf '%s\\n' TOKEN_WRITTEN_BEFORE_HOST_CHECK >> "\${DEPLOY_TEST_SSH_LOG:?}"
    fi
    break
  fi
  shift
done
exit 1
`,
    );
    writeExe(path.join(bin, 'scp'), SCP);
    const sshLog = path.join(parent, 'ssh.log');
    const scpLog = path.join(parent, 'scp.log');
    const result = runSsh({
      ...process.env,
      PATH: `${bin}:${process.env.PATH ?? ''}`,
      VPS_HOST: '203.0.113.10',
      VPS_SSH_KEY: 'SECRETKEYMATERIAL',
      VPS_KNOWN_HOSTS: '203.0.113.10 ssh-ed25519 AAAABADHOSTKEY',
      REF: 'main',
      GH_TOKEN: 'super-secret-token',
      DEPLOY_TEST_SSH_LOG: sshLog,
      DEPLOY_TEST_SCP_LOG: scpLog,
    });
    expect(result.status).not.toBe(0);
    expect(log(sshLog)).not.toContain('TOKEN_WRITTEN_BEFORE_HOST_CHECK');
    expect(log(scpLog)).toBe('');
  });
});

describe('jacred init.yaml permissions', SHELL, () => {
  it('a normal deploy tightens a world-readable init.yaml to 600 and keeps its content', () => {
    const box = world(release());
    const f = path.join(box.root, 'jacred/init.yaml');
    chmodSync(f, 0o644);
    const result = runDeploy(box.env, ['main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(statSync(f).mode & 0o777).toBe(0o600);
    expect(readFileSync(f, 'utf8')).toBe('apikey: keep\n');
  });

  it('a dry run leaves the permissions untouched', () => {
    const box = world(release());
    const f = path.join(box.root, 'jacred/init.yaml');
    chmodSync(f, 0o644);
    const result = runDeploy(box.env, ['--dry-run', 'main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(statSync(f).mode & 0o777).toBe(0o644);
  });

  it('does not follow a symlinked init.yaml', () => {
    const box = world(release());
    const f = path.join(box.root, 'jacred/init.yaml');
    const target = path.join(box.parent, 'jacred-target.yaml');
    writeFileSync(target, 'apikey: keep\n');
    chmodSync(target, 0o644);
    rmSync(f);
    symlinkSync(target, f);
    const result = runDeploy(box.env, ['main']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    expect(statSync(target).mode & 0o777).toBe(0o644);
  });
});
