const { test, expect, accountFixtureResponse , ciUse, productRoot } = require('./tm98-ci-fixture.cjs');
test.use(ciUse);
test.describe.configure({retries:0});
const fs = require('node:fs');
const path = require('node:path');
const html = fs.readFileSync(path.join(productRoot, 'trip/custom/index.html'), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
const trip = user => ({ id: 'same', ownerId: user, city: 'City ' + user, country: 'Italy', start: '2026-10-01', end: '2026-10-04', days: 4, budget: user === 'A' ? 1000 : 2000, type: 'סולו', expenses: [{ id: 'expense-' + user, note: 'PRIVATE EXPENSE ' + user, amount: 10, currency: 'EUR', date: '2026-10-01', category: 'אחר' }], memories: [{ id: 'memory-' + user, note: 'PRIVATE MEMORY ' + user, date: '2026-10-01T12:00:00Z' }], photoAlbumUrl: 'https://photos.google.com/' + user, budgetCategories: [] });
async function boot(page, { legacyBudget = false, observeDelayed = false, memoryUpload = false } = {}) {
  const fixturePath = legacyBudget ? '/trip/italy-2028/index.html' : '/trip/custom/index.html';
  const fixture = legacyBudget
    ? fs.readFileSync(path.join(productRoot, 'trip/italy-2028/index.html'), 'utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    : html;
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.hostname !== '127.0.0.1') return route.abort();
    if (url.pathname === fixturePath) return route.fulfill(accountFixtureResponse(fixture));
    return route.fallback();
  });
  await page.goto(fixturePath + '?id=same');
  await page.evaluate(({ a, b, observeDelayed }) => {
    localStorage.clear(); sessionStorage.clear();
    const snapshots = { A: [a], B: [b] };
    localStorage.setItem('travelmate-active-user', 'A');
    localStorage.setItem('travelmate-trips', JSON.stringify([a]));
    for (const user of ['A', 'B']) localStorage.setItem('travelmate-trips-user:' + user, JSON.stringify(snapshots[user]));
    const savedAt = Date.now();
    localStorage.setItem('travelmate-eur-rates:EUR', JSON.stringify({ rate: 4, rates: { EUR: 1, ILS: 4 }, ilsRates: { EUR: .25, ILS: 1 }, date: new Date(savedAt).toISOString(), savedAt, source: 'Synthetic rates' }));
    const callbacks = []; let user = 'A'; const requests = []; const uploads = [];
    const delivered = { request:false, upload:false };
    function observe(pending, kind) {
      if (!observeDelayed) return pending;
      return pending.then(reply => {
        setTimeout(() => { delivered[kind] = window.TravelMateCloud.currentUserId() === 'B'; }, 0);
        return reply;
      });
    }
    const issuedAt = Math.floor(Date.now() / 1000);
    const session = () => {
      if (!user) return null;
      const expiry=issuedAt+3600;
      // Only the fake local SDK returns this fixture. It is never sent to a provider.
      const claims=btoa(JSON.stringify({sub:user,session_id:'tm98-local-fixture-'+user,iat:issuedAt,exp:expiry}));
      return {user:{id:user},access_token:'local-fixture.'+claims+'.not-a-credential',expires_at:expiry};
    };
    const client = {
      auth: { getSession: async () => ({ data: { session: session() } }), mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal1' } }) }, onAuthStateChange(fn) { callbacks.push(fn); fn('INITIAL_SESSION', session()); return {}; } },
      functions: { invoke(name, options) { return observe(new Promise((resolve, reject) => requests.push({ resolve, reject, options, user })), 'request'); } },
      storage: { from: bucket => ({ upload: (path, file) => observe(new Promise(resolve => uploads.push(observeDelayed ? {resolve,bucket,path,size:file.size,user} : resolve)), 'upload'), remove: async () => ({ data: [], error: null }) }) },
      rpc: async () => ({ data: [{ result_status: 'saved', result_revision: 1, result_updated_at: new Date().toISOString() }] })
    };
    window.__travelMateSupabaseClient = client;
    window.travelMateTripReady = Promise.resolve(a);
    window.qa = { requests, uploads, delivered, emit(next, event = next ? 'SIGNED_IN' : 'SIGNED_OUT') { user = next; callbacks.forEach(fn => fn(event, session())); }, resolve(index, answer) { requests[index].resolve({ data: { answer }, error: null }); } };
    client.auth.signOut = async () => { qa.emit(null); return { error: null }; };
    client.auth.signInWithPassword = async () => { qa.emit('B'); return { data: { session: session() }, error: null }; };
  }, { a: trip('A'), b: trip('B'), observeDelayed });
  for (const name of ['cloud-sync', 'trip-store', 'event-contracts', 'currency-metadata', ...(memoryUpload ? ['budget-expense-service'] : []), 'trip-experience', 'ai-assistant', 'trip-intelligence']) await page.addScriptTag({ url: '/assets/' + name + '.js' });
  await expect(page.locator('[data-memory-list]')).toContainText('PRIVATE MEMORY A');
}
test('Budget, Memories and canonical empty values replace the previous account', async ({ page }) => {
  await boot(page, { legacyBudget: true });
  await page.evaluate(() => qa.emit('B'));
  await expect(page.locator('[data-memory-list]')).toContainText('PRIVATE MEMORY B');
  await expect(page.locator('[data-memory-list]')).not.toContainText('PRIVATE MEMORY A');
  await expect(page.locator('[data-expense-records]')).toContainText('PRIVATE EXPENSE B');
  await expect(page.locator('[data-album-form] input')).toHaveValue('https://photos.google.com/B');
  await page.evaluate(async () => {
    const before = TravelMateTripStore.getTrip('same', 'B');
    if (!before || before.ownerId !== 'B') throw Error('FIXTURE_OWNER');
    const revision = (before.cloudRevision || 0) + 1;
    const updatedAt = new Date(Math.max(Date.now(), Date.parse(before.cloudUpdatedAt || '') || 0)).toISOString();
    const canonical = { ...before, memories: [], expenses: [], photoAlbumUrl: '', budgetCategories: [] };
    const client = window.__travelMateSupabaseClient;
    const original = { rpc: client.rpc, channel: client.channel, removeChannel: client.removeChannel };
    let signal, close, accepted;
    const channel = {
      on(kind, filter, receive) {
        if (kind === 'postgres_changes' && filter.table === 'wp_a_itinerary_signals') signal = receive;
        return this;
      },
      subscribe(notify) { queueMicrotask(() => notify('SUBSCRIBED')); return this; }
    };
    client.channel = () => channel;
    client.removeChannel = async () => {};
    client.rpc = async function (name, args) {
      if (name !== 'wp_a_trip_rows' && name !== 'wp_a_owner_projection') {
        return original.rpc.call(this, name, args);
      }
      if (TravelMateCloud.currentUserId() !== 'B' || args?.p_owner_id !== 'B' || args?.p_trip_id !== 'same') {
        return { error: new Error('FIXTURE_PROJECTION_SCOPE') };
      }
      if (name === 'wp_a_owner_projection') {
        return { data: { owner_id: 'B', trip_id: 'same', revision, state: 'available', document: canonical } };
      }
      return { data: [{ user_id: 'B', id: 'same', revision, updated_at: updatedAt,
        city: canonical.city, country: canonical.country, start_date: canonical.start,
        end_date: canonical.end, days: canonical.days, trip_type: canonical.type, payload: {} }] };
    };
    try {
      close = await TravelMateCloud.subscribeToSharedTrip('B', 'same', { onTripUpdate: row => { accepted = row; } });
      await signal({ eventType: 'UPDATE', new: { owner_id: 'B', trip_id: 'same' } });
      if (accepted?.ownerId !== 'B' || accepted.cloudRevision !== revision) throw Error('FIXTURE_CANONICAL_REPLACEMENT');
    } finally {
      close?.();
      Object.assign(client, original);
    }
  });
  await expect(page.locator('[data-memory-list]')).not.toContainText('PRIVATE MEMORY');
  await expect(page.locator('[data-expense-records]')).not.toContainText('PRIVATE EXPENSE');
  await expect(page.locator('[data-album-form] input')).toHaveValue('');
  await page.evaluate(() => qa.emit(null));
  expect(await page.evaluate(() => TravelMateTripStore.getTrips())).toEqual([]);
});
test('Mate discards success and rejection from A while B can send immediately', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => dispatchEvent(new CustomEvent('travelmate:ask-ai', { detail: { prompt: 'A question' } })));
  await page.locator('.ai-composer').dispatchEvent('submit');
  await expect.poll(() => page.evaluate(() => qa.requests.length)).toBe(1);
  await page.evaluate(() => qa.emit('B'));
  await page.evaluate(() => dispatchEvent(new CustomEvent('travelmate:ask-ai', { detail: { prompt: 'B question' } })));
  await page.locator('.ai-composer').dispatchEvent('submit');
  await expect.poll(() => page.evaluate(() => qa.requests.length)).toBe(2);
  await page.evaluate(() => qa.requests[0].reject(new Error('PRIVATE A ERROR')));
  await expect(page.locator('.ai-chat')).not.toContainText('A question');
  expect(await page.locator('.ai-composer button[type=submit]').isDisabled()).toBe(true);
  await page.evaluate(() => qa.resolve(1, 'B ANSWER'));
  await expect(page.locator('.ai-chat')).toContainText('B ANSWER');
  await expect(page.locator('.ai-chat')).not.toContainText('PRIVATE A ERROR');
  await page.evaluate(() => qa.emit('B', 'TOKEN_REFRESHED'));
  await expect(page.locator('.ai-chat')).toContainText('B ANSWER');
});
function installCase09({ a, b, leg }) {
  const route = new URLSearchParams(location.search);
  const origin = 'http://127.0.0.1:47876';
  if (location.origin !== origin || location.pathname !== '/trip/custom/index.html' ||
      route.getAll('id').length !== 1 || route.get('id') !== 'same' ||
      route.getAll('view').length > 1 || (route.has('view') && route.get('view') !== 'overview') ||
      [...route.keys()].some(key => key !== 'id' && key !== 'view')) return;

  const authKey = 'tm98-recommendation-synthetic-actor';
  const revisionKey = 'tm98-recommendation-synthetic-revision-4';
  const unloadKey = 'tm98-case09-navigation-evidence';
  const home = origin + '/index.html';
  const documentId = crypto.randomUUID();
  const now = new Date();
  if (!sessionStorage.getItem(revisionKey)) sessionStorage.setItem(revisionKey, now.toISOString());
  const projectionDate = sessionStorage.getItem(revisionKey);
  const revision = 4;
  const seed = { cloudRevision:revision, cloudUpdatedAt:projectionDate, syncStatus:'synced' };
  const trips = { A:{ ...a, ...seed }, B:{ ...b, ...seed } };
  let user = sessionStorage.getItem(authKey);
  if (user === null) {
    user = 'A';
    sessionStorage.setItem(authKey,user);
    localStorage.setItem('travelmate-eur-rates:EUR', JSON.stringify({
      rate:4, rates:{EUR:1, ILS:4}, date:now.toISOString(), savedAt:now.getTime(), source:'Synthetic rates'
    }));
    for (const trip of Object.values(trips)) localStorage.setItem('travelmate-trips-user:'+trip.ownerId,JSON.stringify([trip]));
    localStorage.setItem('travelmate-active-user','A');
    localStorage.setItem('travelmate-trips',JSON.stringify([trips.A]));
  }

  const listeners = new Set();
  const issued = Math.floor(Date.now()/1000);
  const session = () => user ? {
    user:{id:user}, access_token:'local-fixture.'+btoa(JSON.stringify({sub:user,session_id:'tm98-rec-'+user,iat:issued,exp:issued+3600}))+'.not-a-credential',
    expires_at:issued+3600
  } : null;
  function emit(next) {
    if (next !== 'A' && next !== 'B' && next !== null) throw Error('FIXTURE_OWNER');
    user = next;
    sessionStorage.setItem(authKey,next || '');
    for (const fn of listeners) fn(next ? 'SIGNED_IN' : 'SIGNED_OUT',session());
  }

  const state = { calls:[], readA:false, readB:false, retired:false, canceledHome:false,
    releaseRequested:false, delivered:false, sdkRecheck:false, productFinally:false, apiResult:null, fault:null };
  let replyA, replyB, signoutGeneration, sdkSignout = false, deadlineCandidate, boundDeadline;
  const report = kind => { void window.tm98Case09Notice({kind, documentId}).catch(()=>{}); };
  const fail = code => { if (!state.fault) { state.fault=code; report('fault'); } };
  const actor = () => window.TravelMateCloud?.currentUserId() || null;
  const signedOut = () => sdkSignout && user === null && session() === null &&
    actor() === null && sessionStorage.getItem(authKey) === '' &&
    Number.isSafeInteger(signoutGeneration) && window.TravelMateCloud.currentIdentityGeneration() > signoutGeneration;
  function maybeRelease() {
    if (leg==='NAVIGATION' || !state.retired || !state.canceledHome || state.fault || state.releaseRequested) return;
    if (!replyB || !signedOut() || location.pathname!=='/trip/custom/index.html' ||
        new URLSearchParams(location.search).get('id')!=='same') { fail('RELEASE_SCOPE'); return; }
    state.releaseRequested=true;
    const finish=replyB;
    replyB=null;
    finish('PRIVATE RECOMMENDATION B');
  }

  // Observe the existing product deadline without changing callback, delay or result.
  // These locations bind to the signed ai-assistant.js bytes. Drift fails closed.
  if (leg!=='NAVIGATION') {
    const nativeSet=window.setTimeout, nativeClear=window.clearTimeout;
    function matchesPinnedProductFrame(stack,line) {
      const url = origin+'/assets/ai-assistant.js?v=20261015-03';
      for (const match of stack.matchAll(/(?:\(|\s)(http:\/\/[^\s()]+):(\d+):(\d+)(?=\)|\s|$)/g)) {
        if (match[1]===url && Number(match[2])===line && Number(match[3])>0) return true;
      }
      return false;
    }
    const productLine = line => matchesPinnedProductFrame(new Error().stack || '',line);
    window.setTimeout=function (...args) {
      const id=Reflect.apply(nativeSet,this,args);
      if (user==='B' && args[1]===30000 && productLine(728)) deadlineCandidate=id;
      return id;
    };
    window.clearTimeout=function (...args) {
      const result=Reflect.apply(nativeClear,this,args);
      if (boundDeadline!==undefined && args[0]===boundDeadline && productLine(751)) {
        if (state.productFinally || !state.delivered || !state.sdkRecheck || !signedOut()) {
          fail('PRODUCT_FINALLY_ORDER');
        } else {
          state.productFinally=true;
          report('product-finally');
        }
      }
      return result;
    };
    if (!window.navigation?.addEventListener) fail('NAVIGATION_API_UNAVAILABLE');
    else window.navigation.addEventListener('navigate',event=>{
      if (!event.destination || event.destination.url!==home || signoutGeneration===undefined) return;
      if (event.destination.sameDocument || !event.cancelable || state.canceledHome || !signedOut()) {
        fail('HOME_CANCELLATION_SCOPE');
        return;
      }
      event.preventDefault();
      if (!event.defaultPrevented) { fail('HOME_CANCELLATION_UNCONFIRMED'); return; }
      state.canceledHome=true;
      report('controlled-home-canceled');
      queueMicrotask(maybeRelease);
    });
  }
  window.addEventListener('travelmate:account-context-changed',event=>{
    if (signoutGeneration===undefined || event.detail?.userId!==null) return;
    const detail=event.detail;
    if (!signedOut() || detail.previousUserId!=='B' || detail.storageReady===false ||
        detail.generation!==window.TravelMateCloud.currentIdentityGeneration() ||
        !Array.isArray(detail.trips) || detail.trips.length!==0 || state.retired) {
      fail('ACCOUNT_RETIREMENT_WITNESS');
      return;
    }
    state.retired=true;
    if (leg==='NAVIGATION') sessionStorage.setItem(unloadKey,JSON.stringify({documentId,retired:true,fulfilled:state.delivered,pageHidden:false}));
    report('retired');
    queueMicrotask(maybeRelease);
  });
  if (leg==='NAVIGATION') window.addEventListener('pagehide',()=>{
    if (state.retired && sdkSignout && replyB && !state.releaseRequested && !state.delivered && !state.fault) {
      sessionStorage.setItem(unloadKey,JSON.stringify({documentId,retired:true,fulfilled:false,pageHidden:true}));
    }
  });

  window.qaCase09 = {
    documentId,
    switchToB() { if (user!=='A' || !state.readA || state.calls.length!==1) throw Error('SWITCH_SCOPE'); emit('B'); },
    replyA() { if (!replyA) throw Error('A_REQUEST_MISSING'); const finish=replyA;replyA=null;finish('PRIVATE RECOMMENDATION A'); },
    startApiRequest() {
      if (leg!=='API_REJECTION' || user!=='B' || state.calls.length!==0) throw Error('API_SCOPE');
      void window.TravelMateNavo.request([{role:'user',content:'המלץ על פעילות שמתאימה לתקציב הטיול הזה'}],null).then(
        () => { state.apiResult='RESOLVED'; report('api-terminal'); },
        error => { state.apiResult=error?.message==='AI_REQUEST_STALE'?'AI_REQUEST_STALE':'OTHER_REJECTION'; report('api-terminal'); }
      );
    },
    scheduleLogout() {
      if (user!=='B' || actor()!=='B' || state.calls.length!==1 || !replyB || signoutGeneration!==undefined) throw Error('LOGOUT_SCOPE');
      signoutGeneration=window.TravelMateCloud.currentIdentityGeneration();
      // Start in a fresh browser task. The caller never depends on evaluation after a navigation starts.
      const channel=new MessageChannel();
      channel.port1.onmessage=()=>{
        channel.port1.close();channel.port2.close();
        void window.TravelMateCloud.signOut().then(
          result=>{if(result?.error)fail('LOGOUT_ERROR');},
          ()=>fail('LOGOUT_ERROR')
        );
      };
      channel.port2.postMessage(null);
    },
    snapshot(marker) {
      const chats=[...document.querySelectorAll('#travelmate-ai-panel [data-ai-chat]')];
      const normalized=text=>text.replace(/[\u200b\u00ad]/g,'').trim().replace(/\s+/g,' ');
      let cached=false;
      for (let i=0;i<sessionStorage.length;i++) {
        const key=sessionStorage.key(i);
        if (key.startsWith('travelmate-ai-chat:') && sessionStorage.getItem(key)?.includes(marker)) cached=true;
      }
      return { ...state, actor:actor(), connectedChat:chats.length===1 && chats[0].isConnected,
        chatMarker:chats.some(chat=>normalized(chat.textContent).includes(marker)), cachedMarker:cached };
    }
  };
  window.__travelMateSupabaseClient = {
    auth:{
      getSession:async () => {
        const current=session();
        if (state.delivered && !state.productFinally && current===null && signedOut()) state.sdkRecheck=true;
        return {data:{session:current}};
      },
      onAuthStateChange(fn){ listeners.add(fn); queueMicrotask(()=>fn('INITIAL_SESSION',session())); return {data:{subscription:{unsubscribe(){listeners.delete(fn);}}}}; },
      signOut:async () => { sdkSignout=true;emit(null);return {error:null}; },
      mfa:{getAuthenticatorAssuranceLevel:async () => ({data:{currentLevel:'aal1',nextLevel:'aal1'}})}
    },
    rpc:async (name,args={})=>{
      const owner=user, doc=trips[owner];
      const eligible=doc && (!args.p_owner_id || args.p_owner_id===owner) && (!args.p_trip_id || args.p_trip_id==='same');
      if (name==='list_travel_trip_tombstones') return {data:[]};
      if (name==='wp_a_trip_rows') return {data:!eligible || args.p_after_owner ? [] : [{
        id:'same',user_id:owner,city:doc.city,country:doc.country,start_date:doc.start,end_date:doc.end,
        days:doc.days,trip_type:doc.type,revision,updated_at:projectionDate,payload:{}
      }]};
      if (name==='wp_a_owner_projection' && eligible && args.p_owner_id===owner && args.p_trip_id==='same') {
        return {data:{owner_id:owner,trip_id:'same',revision,state:'available',document:doc}};
      }
      return {error:new Error('FIXTURE_RPC_NOT_AUTHORIZED')};
    },
    functions:{invoke:async (name,{body})=>{
      const owner=user;
      if (name!=='travel-assistant' || !trips[owner] || body.context.id!=='same' ||
          actor()!==owner || state.calls.length!==0) throw Error('FIXTURE_REQUEST_SCOPE');
      state.calls.push({owner,trip:body.context.id,budget:body.context.budget,budgetUnlimited:body.context.budgetUnlimited});
      if (owner==='A') {
        const response=new Promise(resolve=>{replyA=resolve;});
        report('request');
        const answer=await response;
        return {data:{get answer(){state.readA=true;report('a-read');return answer;}},error:null};
      }
      if (leg!=='NAVIGATION') {
        if (deadlineCandidate===undefined) { fail('PRODUCT_DEADLINE_MISSING'); throw Error('PRODUCT_DEADLINE_MISSING'); }
        boundDeadline=deadlineCandidate;
      }
      const response=new Promise(resolve=>{replyB=resolve;});
      report('request');
      const answer=await response;
      if (!state.releaseRequested || !signedOut() || !state.canceledHome || answer!=='PRIVATE RECOMMENDATION B') {
        fail('DELIVERY_SCOPE');throw Error('DELIVERY_SCOPE');
      }
      state.delivered=true;
      report('sdk-fulfilled');
      return {data:{get answer(){state.readB=true;report('forbidden-read');return answer;}},error:null};
    }}
  };
}


async function waitOwnedRecommendation(page, owner, leg) {
  let lastReadiness = null;
  try {
    await expect.poll(async () => {
      lastReadiness = await page.evaluate(expected => {
    const c = window.TravelMateBudgetRead?.context();
    const route = new URLSearchParams(location.search);
    return {
      actorMatches: window.TravelMateCloud?.currentUserId?.() === expected,
      routeMatches: location.origin === 'http://127.0.0.1:47876' && location.pathname === '/trip/custom/index.html' &&
        route.getAll('id').length === 1 && route.get('id') === 'same' && route.getAll('view').length <= 1 &&
        (!route.has('view') || route.get('view') === 'overview') && [...route.keys()].every(key => key === 'id' || key === 'view'),
      ownerBudgetCurrent: window.TravelMateNext25Source?.ownerBudgetCurrent?.() === true,
      contextPresent: Boolean(c),
      ownerMatches: c?.ownerId === expected,
      userMatches: c?.userId === expected,
      tripMatches: c?.tripId === 'same',
      privateTrip: Boolean(c && !c.shared),
      authorityAvailable: c?.authority === 'available',
      tripOwnerMatches: c?.trip?.ownerId === expected,
      expectedRevision: c?.trip?.cloudRevision === 4
    };
  }, owner);
      return lastReadiness;
    }, { timeout: 7000, message: 'Expected owner ' + owner + ' financial readiness on the custom route' }).toEqual({
    actorMatches:true, routeMatches:true, ownerBudgetCurrent:true, contextPresent:true, ownerMatches:true,
    userMatches:true, tripMatches:true, privateTrip:true, authorityAvailable:true, tripOwnerMatches:true, expectedRevision:true
  });
  } finally {
    test.info().annotations.push({
      type: 'synthetic-budget-readiness-' + leg + '-' + owner,
      description: JSON.stringify({ sampled: lastReadiness !== null, predicates: lastReadiness })
    });
  }
}
const pendingRecommendation = 'PRIVATE RECOMMENDATION B';
const acceptedRecommendation = 'PRIVATE RECOMMENDATION A';

async function askMateForRecommendation(page) {
  await page.locator('.ai-orb').click();
  const panel = page.locator('#travelmate-ai-panel');
  await expect(panel).toBeVisible();
  const composer = panel.locator('[data-ai-form] textarea');
  await composer.fill('המלץ על פעילות שמתאימה לתקציב הטיול הזה');
  await composer.press('Enter');
  return panel.locator('[data-ai-chat]');
}

test('pending recommendation and cached recommendation cannot cross accounts', async ({ case09Context }) => {
  const stages=[];
  try {
    for (const leg of ['NAVIGATION','UI_DELIVERY','API_REJECTION']) {
      const context=await case09Context();
      try {
        const page=await context.newPage();
        const notices=[];
        const allowed=new Set(['request','a-read','retired','controlled-home-canceled','sdk-fulfilled','product-finally','api-terminal','forbidden-read','fault']);
        await page.exposeBinding('tm98Case09Notice',({frame},event)=>{
          if(frame!==page.mainFrame() || !allowed.has(event?.kind) ||
              typeof event.documentId!=='string' || notices.length>=20) throw Error('CASE09_NOTICE_SCOPE');
          notices.push(event);
        });
        await page.addInitScript(installCase09,{ a:trip('A'),b:trip('B'),leg });
        const read=marker=>page.evaluate(value=>qaCase09.snapshot(value),marker);
        const origin='http://127.0.0.1:47876';
        const routeMatch=url=>url.origin===origin&&url.pathname==='/trip/custom/index.html';
        function has(id,kind) { return notices.some(e=>e.documentId===id&&e.kind===kind); }
        function seen(id,kind) {
          return expect.poll(()=>has(id,kind)||has(id,'fault')?(has(id,'fault')?'FAULT':kind):null).toBe(kind);
        }
        await page.goto('/trip/custom/index.html?id=same');
        await waitOwnedRecommendation(page,'A',leg);
        const aId=await page.evaluate(()=>qaCase09.documentId);
        const aChat=await askMateForRecommendation(page);
        await seen(aId,'request');
        expect((await read(acceptedRecommendation)).calls).toEqual([{owner:'A',trip:'same',budget:1000,budgetUnlimited:false}]);
        await page.evaluate(()=>qaCase09.replyA());
        await expect(aChat).toContainText(acceptedRecommendation);
        await seen(aId,'a-read');
        expect((await read(acceptedRecommendation)).readA).toBe(true);
        const reload=page.waitForEvent('framenavigated',{predicate:frame=>frame===page.mainFrame()&&routeMatch(new URL(frame.url()))});
        await page.evaluate(()=>qaCase09.switchToB());
        await reload;
        await expect(page.locator('#travelmate-ai-panel')).toBeHidden();
        await waitOwnedRecommendation(page,'B',leg);
        const bId=await page.evaluate(()=>qaCase09.documentId);
        expect(bId).not.toBe(aId);
        let bChat;
        if (leg==='API_REJECTION') {
          await page.locator('.ai-orb').click();
          bChat=page.locator('#travelmate-ai-panel [data-ai-chat]');
          await expect(bChat).toBeVisible();
          await page.evaluate(()=>qaCase09.startApiRequest());
        } else bChat=await askMateForRecommendation(page);
        await seen(bId,'request');
        await expect(bChat).not.toContainText(acceptedRecommendation);
        const before=await read(acceptedRecommendation);
        expect(before).toMatchObject({ actor:'B', readA:false, fault:null, delivered:false, chatMarker:false, cachedMarker:false,
          calls:[{owner:'B',trip:'same',budget:2000,budgetUnlimited:false}] });
        const schedule=()=>page.evaluate(()=>qaCase09.scheduleLogout());
        if (leg==='NAVIGATION') {
          const committed=page.waitForURL(url=>url.origin===origin&&url.pathname==='/index.html'&&!url.search&&!url.hash,{waitUntil:'domcontentloaded'});
          await Promise.all([committed, schedule()]);
          const homeState=await page.evaluate(()=>{
            const witness=JSON.parse(sessionStorage.getItem('tm98-case09-navigation-evidence'));
            const active=localStorage.getItem('travelmate-active-user')||null;
            const trips=JSON.parse(localStorage.getItem('travelmate-trips'));
            return { witness,active,trips,pendingInChat:document.body.textContent.includes('PRIVATE RECOMMENDATION B'),
              priorInChat:document.body.textContent.includes('PRIVATE RECOMMENDATION A') };
          });
          expect(homeState).toEqual({witness:{documentId:bId,retired:true,fulfilled:false,pageHidden:true},
            active:null,trips:[],pendingInChat:false,priorInChat:false});
          stages.push('NAVIGATION: OLD_DOCUMENT_RETIRED');
        } else {
          await schedule();
          await seen(bId,'controlled-home-canceled');
          await seen(bId,'sdk-fulfilled');
          await seen(bId,'product-finally');
          if(leg==='API_REJECTION') await seen(bId,'api-terminal');
          const now=await read(pendingRecommendation);
          expect(now).toMatchObject({calls:[{owner:'B',trip:'same',budget:2000,budgetUnlimited:false}],
            fault:null,retired:true,canceledHome:true,releaseRequested:true,delivered:true,sdkRecheck:true,productFinally:true,
            actor:null,readB:false,connectedChat:true,chatMarker:false,cachedMarker:false,
            apiResult:leg==='API_REJECTION'?'AI_REQUEST_STALE':null});
          const seenHere=notices.filter(e=>e.documentId===bId);
          for (const event of ['request','retired','controlled-home-canceled','sdk-fulfilled','product-finally']) {
            expect(seenHere.filter(e=>e.kind===event)).toHaveLength(1);
          }
          expect(seenHere.findIndex(e=>e.kind==='retired')).toBeLessThan(seenHere.findIndex(e=>e.kind==='sdk-fulfilled'));
          expect(seenHere.findIndex(e=>e.kind==='sdk-fulfilled')).toBeLessThan(seenHere.findIndex(e=>e.kind==='product-finally'));
          expect(has(bId,'forbidden-read')).toBe(false);
          stages.push(leg+': DELIVERED_AND_REJECTED');
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    test.info().annotations.push({type:'case09-completed-legs',description:JSON.stringify(stages)});
  }
  expect(stages).toEqual(['NAVIGATION: OLD_DOCUMENT_RETIRED','UI_DELIVERY: DELIVERED_AND_REJECTED','API_REJECTION: DELIVERED_AND_REJECTED']);
});


async function waitForAccountProjection(page, owner) {
  await expect.poll(() => page.evaluate(expected => {
    const cloud = window.TravelMateCloud;
    const trips = window.TravelMateTripStore.getTrips();
    return (cloud.currentUserId() || null) === expected && (expected === null ? trips.length === 0 :
      trips.length === 1 && trips[0].id === 'same' && trips[0].ownerId === expected);
  }, owner)).toBe(true);
}

test('pending memory upload cannot write into the next account trip', async ({ page }) => {
  await boot(page, { observeDelayed: true, memoryUpload: true });
  expect(await page.evaluate(() => typeof window.TravelMateExpenseService?.create)).toBe('function');
  await waitForAccountProjection(page, 'A');
  await page.locator('[data-memory-form] textarea').fill('PRIVATE PENDING MEMORY A');
  await page.locator('[data-memory-form] input[type=file]').setInputFiles({ name: 'synthetic.txt', mimeType: 'text/plain', buffer: Buffer.from('synthetic QA data') });
  await page.locator('[data-memory-form]').dispatchEvent('submit');
  await expect.poll(() => page.evaluate(() => qa.uploads.length)).toBe(1);
  expect(await page.evaluate(() => {
    const upload = qa.uploads[0];
    return upload.user === 'A' && upload.bucket === 'travel-documents' &&
      upload.path.startsWith('A/memories/same/') && upload.size > 0;
  })).toBe(true);
  await page.evaluate(() => qa.emit('B'));
  await waitForAccountProjection(page, 'B');
  await expect(page.locator('[data-memory-list]')).toContainText('PRIVATE MEMORY B');
  await page.evaluate(() => qa.uploads[0].resolve({ data: {}, error: null }));
  await expect.poll(() => page.evaluate(() => qa.delivered.upload)).toBe(true);
  await expect(page.locator('[data-memory-list]')).not.toContainText('PRIVATE PENDING MEMORY A');
  expect(await page.evaluate(() => TravelMateTripStore.getTrip('same').memories.map(item => item.note))).toEqual(['PRIVATE MEMORY B']);
});
test('sign out and sign in through the Cloud API expose only account B state', async ({ page }) => {
  await boot(page, { legacyBudget: true });
  await waitForAccountProjection(page, 'A');
  await expect(page.locator('[data-expense-records]')).toContainText('PRIVATE EXPENSE A');
  await page.evaluate(async () => { await TravelMateCloud.signOut(); });
  await waitForAccountProjection(page, null);
  expect(await page.evaluate(() => TravelMateTripStore.getTrips())).toEqual([]);
  await expect(page.locator('[data-memory-list]')).not.toContainText('PRIVATE MEMORY A');
  await expect(page.locator('[data-expense-records]')).not.toContainText('PRIVATE EXPENSE A');
  await page.evaluate(async () => { await TravelMateCloud.signIn('b@example.invalid', 'synthetic-test-password'); });
  await waitForAccountProjection(page, 'B');
  await expect(page.locator('[data-memory-list]')).toContainText('PRIVATE MEMORY B');
  await expect(page.locator('[data-expense-records]')).toContainText('PRIVATE EXPENSE B');
  await expect(page.locator('[data-expense-records]')).not.toContainText('PRIVATE EXPENSE A');
  expect(await page.evaluate(() => TravelMateTripStore.getTrips().map(item => item.ownerId))).toEqual(['B']);
});
test('a pending Mate continuation is rejected after account switch', async ({ page }) => {
  await boot(page);
  await waitForAccountProjection(page, 'A');
  await page.evaluate(() => { window.qa.continuation = TravelMateNavo.continueResponse('PRIVATE PART A', [{ role: 'user', content: 'A' }], { id: 'same' }).then(() => 'accepted', error => error.message); });
  await expect.poll(() => page.evaluate(() => qa.requests.length)).toBe(1);
  expect(await page.evaluate(() => qa.requests[0].user)).toBe('A');
  await page.evaluate(() => qa.emit('B'));
  await waitForAccountProjection(page, 'B');
  await page.evaluate(() => qa.resolve(0, 'PRIVATE CONTINUATION A'));
  expect(await page.evaluate(() => qa.continuation)).toBe('AI_REQUEST_STALE');
  await expect(page.locator('.ai-chat')).not.toContainText('PRIVATE CONTINUATION A');
});
test('receipt scan completion from A cannot fill the next account form', async ({ page }) => {
  // V12.1 Screen 33 has no OCR. Exercise the retained receipt scanner on its legacy route.
  await boot(page, { legacyBudget: true, observeDelayed: true });
  await waitForAccountProjection(page, 'A');
  const form=page.locator('[data-receipt-form]');
  const toggle=page.locator('[data-expense-toggle]');
  await expect(form).toBeHidden();
  await toggle.click();
  await expect(form).toBeVisible();
  await page.locator('[data-receipt-form] input[name=receiptFile]').setInputFiles({ name: 'synthetic.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC', 'base64') });
  await form.locator('[data-receipt-scan]').click();
  await expect.poll(() => page.evaluate(() => qa.requests.length)).toBe(1);
  const scanRequest=await page.evaluate(() => {
    const request=qa.requests[0];
    const receipt=request.options?.body?.receipt;
    return { user: request.user, mimeType: receipt?.mimeType, hasBytes: typeof receipt?.data === 'string' && receipt.data.length > 0 };
  });
  expect(scanRequest).toEqual({ user: 'A', mimeType: 'image/png', hasBytes: true });
  await page.evaluate(() => qa.emit('B'));
  await waitForAccountProjection(page, 'B');
  await expect(page.locator('[data-memory-list]')).toContainText('PRIVATE MEMORY B');
  if (!await form.isVisible()) await toggle.click();
  await expect(form).toBeVisible();
  await page.evaluate(() => qa.requests[0].resolve({ data: { receipt: { amount: 777, merchant: 'PRIVATE RECEIPT A', currency: 'EUR' } } }));
  await expect.poll(() => page.evaluate(() => qa.delivered.request)).toBe(true);
  await expect(form.locator('input[name=amount]')).toHaveValue('');
  await expect(form.locator('input[name=note]')).toHaveValue('');
});
test('the complete custom trip page reloads for B and exits on sign-out', async ({ page }) => {
  await boot(page);
  await page.unroute('**/*');
  await page.addInitScript(() => {
    window.qaDocumentId = crypto.randomUUID();
    const callbacks = [];
    let user = localStorage.getItem('travelmate-active-user') || null;
    const issuedAt = Math.floor(Date.now() / 1000);
    const session = () => {
      if (!user) return null;
      const expiry=issuedAt+3600;
      // Only the fake local SDK returns this fixture. It is never sent to a provider.
      const claims=btoa(JSON.stringify({sub:user,session_id:'tm98-local-fixture-'+user,iat:issuedAt,exp:expiry}));
      return {user:{id:user},access_token:'local-fixture.'+claims+'.not-a-credential',expires_at:expiry};
    };
    window.qaActualEmit = next => { user = next; callbacks.forEach(fn => fn(next ? 'SIGNED_IN' : 'SIGNED_OUT', session())); };
    window.__travelMateSupabaseClient = { auth: {
      getSession: async () => ({ data: { session: session() } }),
      onAuthStateChange: fn => { callbacks.push(fn); fn('INITIAL_SESSION', session()); return {}; },
      signOut: async ({ scope } = {}) => {
        const previous = user;
        qaActualEmit(null);
        sessionStorage.setItem('tm98-actual-signout', JSON.stringify({
          previous, scope, sessionCleared: session() === null
        }));
        return { error: null };
      },
      mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal1' } }) }
    } };
  });
  await page.reload();
  await expect(page.locator('.hero')).toContainText('City A');
  await waitForAccountProjection(page, 'A');
  const documentA = await page.evaluate(() => qaDocumentId);
  expect(typeof documentA).toBe('string');
  const changedDocument = page.waitForEvent('framenavigated', {
    predicate: frame => frame === page.mainFrame() && new URL(frame.url()).pathname === '/trip/custom/index.html'
  });
  await page.evaluate(() => qaActualEmit('B'));
  await changedDocument;
  await expect(page.locator('.hero')).toContainText('City B');
  await waitForAccountProjection(page, 'B');
  await expect.poll(() => page.evaluate(previous => typeof window.qaDocumentId === 'string' &&
    window.qaDocumentId !== previous, documentA)).toBe(true);
  const documentB = await page.evaluate(() => qaDocumentId);
  expect(typeof documentB).toBe('string');
  expect(documentB).not.toBe(documentA);
  await expect(page.locator('.hero')).not.toContainText('City A');
  expect(await page.evaluate(() => TravelMateTripStore.getTrips().map(item => item.ownerId))).toEqual(['B']);
  const isHome = url => url.origin === 'http://127.0.0.1:47876' && url.pathname === '/index.html';
  const logoutErrors = [];
  page.on('pageerror', error => logoutErrors.push(error.message));
  await Promise.all([
    page.waitForURL(isHome, { waitUntil: 'domcontentloaded' }),
    page.evaluate(() => {
      // Return from evaluation before the account event can retire this document.
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = async () => {
        port1.close();
        port2.close();
        const result = await TravelMateCloud.signOut();
        if (result?.error) throw result.error;
      };
      port2.postMessage(null);
    })
  ]);
  await expect(page).toHaveURL(isHome);
  await waitForAccountProjection(page, null);
  expect(await page.evaluate(() => TravelMateCloud.getSession())).toBeNull();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('travelmate-trips')))).toEqual([]);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('tm98-actual-signout'))))
    .toEqual({ previous: 'B', scope: 'local', sessionCleared: true });
  const homeDocument = await page.evaluate(() => qaDocumentId);
  expect(typeof homeDocument).toBe('string');
  expect(homeDocument).not.toBe(documentB);
  await expect(page.locator('body')).not.toContainText(/PRIVATE (MEMORY|EXPENSE) [AB]/);
  expect(logoutErrors).toEqual([]);
});
