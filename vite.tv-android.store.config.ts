// Android TV interface for the RuStore phone APK: the same bundle as vite.tv-android.config.ts with the store
// flag baked in. The APK keeps the TV entry point (MainActivity opens /tv/index.html on Android TV), so shipping
// the regular bundle here would put an unguarded tracker search inside the store package.
// Built by npm run android:sync-store, which syncs dist-mobile-store into the Android project.
import { defineConfig, mergeConfig } from 'vite';
import base from './vite.tv-android.config';

export default mergeConfig(
  base,
  defineConfig({
    define: {
      __STORE_BUILD__: JSON.stringify(true),
    },
    build: {
      outDir: 'dist-mobile-store/tv',
    },
  })
);
