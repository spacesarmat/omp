// Entry of mobile/monitor.html (the hidden background page). Opened anywhere but Android's monitor WebView it does
// nothing.
// the stored language (tsp.settings) is applied when the settings store loads, before any text is built
import '../../../src/store/settings';
import { registerBuiltinSources } from '../../../src/sources/builtin';
import { client } from '../../../src/store/servers';
import { rememberAdded } from '../../../src/store/library';
import { configuredCleartextUrls } from '../../../src/cleartextSync';
import { cleartextHosts } from '../cleartextHosts';
import { windowHost } from './host';
import { flushLog, installStorageWarnings } from '../../../src/lib/log';
import { STORE_BUILD } from '../../../src/storeMode';
import { runMonitor } from './page';
import { createTlsTransport } from '../../../src/api/torrServerTls';
import { setTorrServerTransport } from '../../../src/api/torrserver';

const host = windowHost();
// the store build has no subscriptions: they search public trackers on a schedule, which is exactly what the
// store rules forbid, so the background page does nothing here (and the app never schedules it)
if (host && !STORE_BUILD) {
  registerBuiltinSources();
  // this page is its own JS context: without the hook a storage that refused a write during a scheduled check
  // would lose it silently, and the app cannot replay another context's memory
  installStorageWarnings();
  // https TorrServer: only certificates already accepted in the app (no question in the background)
  const tsHttp = host.tsHttp;
  if (tsHttp) {
    setTorrServerTransport(createTlsTransport({
      http: (o) => tsHttp(o),
      inspect: () => Promise.resolve({ state: 'unreachable' }),
      trust: () => Promise.reject(new Error('background')),
    }));
  }
  void host.setCleartext(cleartextHosts(configuredCleartextUrls())).catch(() => {}).then(() => runMonitor({
    host,
    client: () => client.value,
    // the poster lookup of «Добавить» in the app
    afterAdd: (_c, t, title) => (client.value ? rememberAdded(client.value, t, title) : Promise.resolve('')),
  })).then(flushLog, flushLog);
} else if (host) {
  // Android holds this WebView until the page reports or its deadline passes (three minutes). A run that was
  // already scheduled by an older build, or started before the store flag was baked in, must release it at once
  // instead of sitting there: report an empty check, without searching anything.
  host.finish({ at: Date.now(), kind: 'check', found: 0, notified: 0, answered: 0, asked: 0, subs: 0, skipped: 0, feed: false });
}
