// Syncs the RuStore web bundle into the Android project.
// `npm run android:sync-store` builds dist-mobile-store first (vite.mobile.store.config.ts); the Capacitor CLI
// reads webDir from capacitor.config.ts, which takes it from this variable. Nothing here rebuilds the regular
// dist-mobile, so the sideload APK assembled before this step keeps its own bundle.
import { spawnSync } from 'node:child_process';

const r = spawnSync('npx', ['cap', 'sync', 'android'], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
  env: { ...process.env, OMP_MOBILE_WEB_DIR: 'dist-mobile-store' },
});

process.exit(r.status === null ? 1 : r.status);
