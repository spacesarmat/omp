import { useEffect, useState } from 'preact/hooks';
import { t } from '../../../src/i18n';
import { billingGet, billingPost } from '../../../src/billing/client';
import { billingSession, emitBillingChange } from '../../../src/billing/session';
import { deviceHeaders, dropDeviceTokens, withDeviceToken } from '../../../src/billing/tokens';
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
 * RuStore п. 5.4: the account is deletable from inside the app, not only by writing to the bot. With a session
 * the device token is the proof; an account that never had a subscription has no token, so the proof moves to
 * the linked Telegram chat as a one-time code. The standard destructive confirm stands between a tap and an
 * irreversible action either way.
 */
function DeleteAccountEntry() {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');
  const [awaitCode, setAwaitCode] = useState(false);
  const fail = () => {
    setNote(t('settings.deleteAccountBad'));
    setBusy(false);
  };
  const done = () => {
    // the tokens are dead on the server already; dropDeviceTokens also wipes the native keystore
    // copy, which a plain saveBillingSession(null) would leave behind for the next launch
    dropDeviceTokens(phoneSourceContext(), '');
    goBack();
  };
  const sent = (res: { status: number; text: string }) => res.status === 200 && res.text.indexOf('"ok":true') >= 0;
  const askCode = () => {
    setBusy(true);
    // no session means no bearer token, but the server still needs the install id to find the linked account
    return billingPost(phoneSourceContext(), '/v1/account/code', {}, { headers: deviceHeaders(''), timeoutMs: 15000 }).then((res) => {
      if (res.status === 200) {
        setAwaitCode(true);
        setNote(t('settings.deleteAccountSent'));
        setBusy(false);
        return;
      }
      setBusy(false);
      setNote(res.status === 404 ? t('settings.deleteAccountNoTg') : t('settings.deleteAccountBad'));
    }, fail);
  };
  const submitCode = () => {
    const digits = code.replace(/\D/g, '');
    if (digits.length !== 6) return Promise.resolve();
    setBusy(true);
    return billingPost(phoneSourceContext(), '/v1/account/delete', { ack: 'true', code: digits }, { headers: deviceHeaders(''), timeoutMs: 15000 }).then((res) => {
      if (sent(res)) {
        done();
        return;
      }
      setBusy(false);
      setNote(t('settings.deleteAccountCodeBad'));
    }, fail);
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
              if (!billingSession()) return askCode();
              setBusy(true);
              return withDeviceToken(phoneSourceContext(), (headers) =>
                billingPost(phoneSourceContext(), '/v1/account/delete', { ack: 'true' }, { headers, timeoutMs: 15000 }),
              ).then((res) => {
                if (sent(res)) {
                  done();
                  return;
                }
                fail();
              }, fail);
            });
          }}
        >
          {t('settings.deleteAccount')}
        </button>
        {awaitCode ? (
          <div class="m-promo-row" data-delete-code="1">
            <input
              class="m-input"
              inputmode="numeric"
              maxlength={6}
              placeholder={t('settings.deleteAccountCodePh')}
              value={code}
              onInput={(e) => setCode((e.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6))}
            />
            <button type="button" class="m-btn m-btn-primary m-promo-apply" disabled={busy || code.length !== 6} onClick={() => void submitCode()}>
              {t('settings.deleteAccountCodeBtn')}
            </button>
          </div>
        ) : null}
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
