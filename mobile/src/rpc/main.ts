// Entry of mobile/rpc.html (the hidden page of the TV search server, android/.../rpc/RpcPageHost.kt). Opened anywhere
// but Android's RPC WebView it does nothing.
// the stored language (tsp.settings) is applied when the settings store loads, before any text is built
import '../../../src/store/settings';
import { t } from '../../../src/i18n';
import { checkSubscription } from '../../../src/monitor/check';
import { publicSearchEnabled } from '../../../src/storeMode';
import { registerBuiltinSources } from '../../../src/sources/builtin';
import { ensureOmpJackettSources } from '../../../src/sources/ompJackett';
import { createSecretStore, createSourceHttp } from '../../../src/sources/http';
import { reloadIndexers } from '../../../src/sources/indexerStore';
import { allSources } from '../../../src/sources/registry';
import type { SourceContext } from '../../../src/sources/types';
import { createRpcHandler } from './handler';
import { createRpcBridge, windowRpcPort } from './host';
import { installRpcCatalog } from './catalog';
import { installSubPosters, lookupSubPoster } from '../../../src/monitor/subPoster';

const port = windowRpcPort();
if (port) {
  // the store build must not be a tracker proxy for the TV: the trackers are not even registered in this page
  if (publicSearchEnabled()) registerBuiltinSources();
  const bridge = createRpcBridge(port);
  const readOnly = () => Promise.reject(new Error(t('notify.readOnly')));
  // the bridge, not OmpNative: this WebView has no Capacitor plugin, and TMDB is fetched the same way as a TV search
  const http = createSourceHttp((req) => bridge.http(req));
  installRpcCatalog(http);
  // a card poster is stored at once; one the TV did not have is looked up here
  installSubPosters(lookupSubPoster);
  // interactive (no `background`): the TV's search is a person's search, like the app's own
  const ctx: SourceContext = {
    http: http,
    client: null,
    secrets: createSecretStore({ get: (key) => bridge.secretGet(key), set: readOnly, delete: readOnly }),
    // TV search keeps working when the phone app was not opened for days: the app renews the access token
    billing: { refresh: (deviceId, stale) => bridge.billingRefresh(deviceId, stale) },
  };
  const handler = createRpcHandler({
    // the app may have added or removed a Jackett / Prowlarr connection since this page started
    sources: () => {
      reloadIndexers();
      return allSources();
    },
    prepareSources: publicSearchEnabled() ? () => ensureOmpJackettSources(ctx) : undefined,
    ctx: () => ctx,
    now: () => Date.now(),
    checkSubscription: (sub, from) => checkSubscription(ctx, sub, { from }),
  });
  bridge.serve(handler.dispatch);
}
