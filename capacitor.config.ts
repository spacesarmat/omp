import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.spacesarmat.omp',
  appName: 'OMP',
  // plugin calls carry tracker passwords and cookies: never log them (the default logs every debuggable build)
  loggingBehavior: 'none',
  // the RuStore bundle is built into dist-mobile-store; `npm run android:sync-store` (scripts/cap-store-sync.mjs)
  // points this at it through the environment, so one config serves both channels
  webDir: process.env.OMP_MOBILE_WEB_DIR || 'dist-mobile',
  // the phone UI never zooms as a page (MainActivity / PhoneWebZoom and the viewport meta say the same)
  android: { allowMixedContent: true, zoomEnabled: false },
  server: { androidScheme: 'http', cleartext: true },
};

export default config;
