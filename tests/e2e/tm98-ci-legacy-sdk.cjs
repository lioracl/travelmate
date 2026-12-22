'use strict';

// Install a bounded SDK fixture before the app starts. Cloud authentication,
// trip ownership and the assistant's request admission run in the product.
async function seedLocalSdk(page, configuration) {
  await page.addInitScript(({actor, pathname, tripId, routeOwner, voice, pwaOrigin}) => {
    if (location.protocol !== 'http:' || location.hostname !== '127.0.0.1') return;
    const params = new URLSearchParams(location.search);
    const id = params.get('id');
    if (pwaOrigin) {
      if (location.origin !== pwaOrigin || !((location.pathname === '/' || location.pathname === '/index.html') && id === null ||
          location.pathname === '/trip/custom/' && id === 'pwa-trip' && params.get('owner') === 'account-A')) return;
      const account = JSON.parse(localStorage.getItem('pwa-account-proof') || 'null');
      if (account !== null && !['account-A', 'account-B'].includes(account.user)) throw Error('PWA_FIXTURE_ACTOR');
      actor = account?.user || 'account-A';
    } else if (location.pathname !== pathname || id !== tripId || params.get('owner') !== routeOwner) return;

    let current = actor;
    const subscriptions = new Set();
    const issued = Math.floor(Date.now() / 1000);
    const expires = issued + 3600;
    const session = () => {
      const claims = btoa(JSON.stringify({
        sub: current,
        session_id: 'tm98-local-fixture-' + current,
        iat: issued,
        exp: expires
      }));
      return {
        user: {id: current},
        access_token: 'fixture.' + claims + '.not-a-credential',
        expires_at: expires
      };
    };
    const query = {
      select: () => query,
      eq: () => query,
      order: () => query,
      limit: () => query,
      then: (done, failed) => Promise.resolve({data: [], error: null}).then(done, failed)
    };
    const client = {
      auth: {
        getSession: async () => ({data: {session: session()}, error: null}),
        onAuthStateChange(callback) {
          subscriptions.add(callback);
          queueMicrotask(() => {
            if (subscriptions.has(callback)) callback('INITIAL_SESSION', session());
          });
          return {data: {subscription: {unsubscribe() { subscriptions.delete(callback); }}}};
        },
        mfa: {getAuthenticatorAssuranceLevel: async () => ({data: {currentLevel: 'aal1', nextLevel: 'aal1'}, error: null})}
      },
      from: () => query,
      functions: {invoke: async (name, args) => {
        if (!voice || name !== 'travel-assistant') throw Error('UNEXPECTED_PROVIDER');
        const qa = window.qaVoice;
        if (qa) {
          qa.requests.push({name, ...args});
          if (qa.pending) return new Promise(resolve => { qa.resolve = resolve; });
        }
        return {data: {answer: 'תשובה מדומה מבוקרת'}, error: null};
      }}
    };
    if (voice) {
      window.tm98VoiceAuth = Object.freeze({
        switchToB() {
          if (current !== 'voice-retest') throw Error('UNEXPECTED_SYNTHETIC_ACTOR');
          current = 'B';
          for (const callback of subscriptions) callback('SIGNED_IN', session());
        }
      });
    }
    window.__travelMateSupabaseClient = client;
  }, configuration);
}

function seedVoiceSdk(page, actor) {
  return seedLocalSdk(page, {actor, pathname: '/trip/japan-2027/index.html', tripId: null, routeOwner: null, voice: true});
}

function seedWeatherSdk(page) {
  return seedLocalSdk(page, {actor: 'qa-A', pathname: '/trip/custom/index.html', tripId: 'release-ui', routeOwner: 'qa-A', voice: false});
}

function seedPwaSdk(context, origin) {
  return seedLocalSdk(context, {pwaOrigin: origin, voice: false});
}

module.exports = {seedVoiceSdk, seedWeatherSdk, seedPwaSdk};
