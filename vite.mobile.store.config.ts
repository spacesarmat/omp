// RuStore variant of the phone app: a player for the user's own TorrServer, without public torrent search,
// subscriptions over trackers, the tracker sources screen, the embedded TorrServer download and the in-app APK
// update. The flag is baked at build time, every regular build keeps it false (vite.mobile.config.ts).
// Store rules that shape this list: rustore.ru requirement-apps, п. 2.13 (no apps for downloading others'
// content without a license) and п. 8.4 (compatibility: no bypassing the store's own update channel).
// Build: npm run android:sync-store (it runs build:mobile-store, then syncs dist-mobile-store into the Android
// project through scripts/cap-store-sync.mjs; assembleRustoreRelease packages that result).
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.mobile.config';

export default mergeConfig(
  base,
  defineConfig({
    define: {
      __STORE_BUILD__: JSON.stringify(true),
    },
    build: {
      outDir: '../dist-mobile-store',
    },
  })
);
