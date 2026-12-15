import { useEffect, useState } from 'preact/hooks';
import { t } from '../../../src/i18n';
import { billingGet, billingPost } from '../../../src/billing/client';
import { emitBillingChange } from '../../../src/billing/session';
import { dropDeviceTokens, withDeviceToken } from '../../../src/billing/tokens';
import { askConfirm } from '../ui/confirm';
import { goBack } from '../nav';
import { phoneSourceContext } from '../searchContext';
import { Icon } from '../ui/Icon';
import { OmpJackettCard } from './OmpJackettCard';
import { FaqDone } from '../ui/faqJump';

const BACK = 'M15 5l-7 7 7 7';

/** Login, plan and Telegram link for the paid OMP account. */
export function Account() {
  return (
    <div class="m-screen" data-route="account">
      <FaqDone mark="account" />
      <div class="m-bar">
        <button type="button" class="m-icon-btn tm" data-code="P12.1" aria-label={t('common.back')} onClick={() => goBack()}>
          <Icon d={BACK} />
        </button>
        <h1 class="m-bar-title">{t('settings.account')}</h1>
      </div>
      <OmpJackettCard />
      <ThanksList />
      <PromoEntry />
      <DeleteAccountEntry />
    </div>
  );
}

/**
 * RuStore п. 5.4: the account is deletable from inside the app, not only by writing to the bot. The server
 * answers to the device token, so this screen cannot delete somebody else's account, and the standard
 * destructive confirm stands between a tap and an irreversible action.
 */
function DeleteAccountEntry() {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const fail = () => {
    setNote(t('settings.deleteAccountBad'));
    setBusy(false);
  };
  return (
    <section class="m-set-group" data-section="delete-account">
      <div class="m-set-label">{t('settings.deleteAccount')}</div>
      <div class="m-bill-block">
        <p class="m-bill-lead m-small m-muted">{t('settings.deleteAccountHint')}</p>
        <button
          type="button"
          class="m-btn m-btn-secondary"
          disabled={busy}
          data-delete-account="1"
          onClick={() => {
            void askConfirm(t('settings.deleteAccountAsk'), t('settings.deleteAccountYes'), { destructive: true }).then((yes) => {
              if (!yes) return;
              setBusy(true);
              return withDeviceToken(phoneSourceContext(), (headers) =>
                billingPost(phoneSourceContext(), '/v1/account/delete', { ack: 'true' }, { headers, timeoutMs: 15000 }),
              ).then((res) => {
                if (res.status === 200 && res.text.indexOf('"ok":true') >= 0) {
                  // the tokens are dead on the server already; dropDeviceTokens also wipes the native keystore
                  // copy, which a plain saveBillingSession(null) would leave behind for the next launch
                  dropDeviceTokens(phoneSourceContext(), '');
                  goBack();
                  return;
                }
                fail();
              }, fail);
            });
          }}
        >
          {t('settings.deleteAccount')}
        </button>
        {note ? <p class="m-bill-lead m-small m-muted" data-delete-account-note>{note}</p> : null}
      </div>
    </section>
  );
}

function ThanksList() {
  const [names, setNames] = useState<{ name: string; amount?: number }[] | null>(null);
  const [showAmounts, setShowAmounts] = useState(false);
  const [down, setDown] = useState(false);
  useEffect(() => {
    let stop = false;
    billingGet(phoneSourceContext(), '/v1/thanks', { timeoutMs: 8000 })
      .then((res) => {
        if (stop) return;
        if (res.status < 200 || res.status >= 300) {
          setDown(true);
          return;
        }
        try {
          const body = JSON.parse(res.text) as { names?: { name?: string; amount?: number }[]; showAmounts?: boolean };
          const rows = Array.isArray(body.names) ? body.names : [];
          setNames(rows.filter((row) => row && row.name).map((row) => ({ name: String(row.name), amount: typeof row.amount === 'number' ? row.amount : undefined })));
          setShowAmounts(body.showAmounts === true);
        } catch (e) {
          setDown(true);
        }
      })
      .catch(() => {
        if (!stop) setDown(true);
      });
    return () => {
      stop = true;
    };
  }, []);
  return (
    <section class="m-set-group" data-thanks="1">
      <div class="m-set-label">{t('sources.billing.thanksTitle')}</div>
      {down ? <p class="m-bill-lead m-small m-muted">{t('sources.billing.thanksDown')}</p> : null}
      {names && names.length === 0 && !down ? <p class="m-bill-lead m-small m-muted">{t('sources.billing.thanksEmpty')}</p> : null}
      {names && names.length ? (
        <div class="m-bill-block">
          {names.map((row) => (
            <div class="m-set-row" key={row.name}>
              <span class="m-set-text">{row.name}</span>
              {showAmounts && row.amount != null ? <span class="m-muted">{row.amount} ₽</span> : null}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function PromoEntry() {
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  return (
    <section class="m-set-group" data-section="promo">
      <div class="m-set-label">{t('settings.promoTitle')}</div>
      <div class="m-bill-block">
        <div class="m-promo-row">
          <input class="m-input" placeholder={t('settings.promoTitle')} value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value)} />
          <button
            type="button"
            class="m-btn m-btn-primary m-promo-apply"
            disabled={!code.trim()}
            onClick={() => {
              const value = code.trim();
              if (!value) return;
              void withDeviceToken(phoneSourceContext(), (headers) =>
                billingPost(phoneSourceContext(), '/v1/promo', { code: value }, { headers, timeoutMs: 12000 }),
              )
                .then((res) => {
                  const ok = res.status === 200 && res.text.indexOf('"ok":true') >= 0;
                  if (ok) emitBillingChange();
                  setNote(ok ? t('settings.promoOk') : t('settings.promoBad'));
                })
                .catch(() => setNote(t('settings.promoBad')));
            }}
          >
            {t('settings.promoApply')}
          </button>
        </div>
      </div>
      {note ? <p class="m-bill-lead m-small m-muted">{note}</p> : null}
    </section>
  );
}
