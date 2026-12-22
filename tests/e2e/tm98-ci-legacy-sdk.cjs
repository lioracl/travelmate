'use strict';

// Install a bounded SDK fixture before the app starts. Cloud authentication,
// trip ownership and the assistant's request admission run in the product.
async function seedLocalSdk(page, configuration) {
  await page.addInitScript(({actor, pathname, tripId, routeOwner, voice, pwaOrigin, ownedTrip}) => {
    if (location.protocol !== 'http:' || location.hostname !== '127.0.0.1') return;
    const params = new URLSearchParams(location.search);
    const id = params.get('id');
    if (pwaOrigin) {
      if (location.origin !== pwaOrigin || !((location.pathname === '/' || location.pathname === '/index.html') && id === null ||
          location.pathname === '/trip/custom/' && id === 'pwa-trip' && params.get('owner') === 'account-A')) return;
      const account = JSON.parse(localStorage.getItem('pwa-account-proof') || 'null');
      if (account !== null && !['account-A', 'account-B'].includes(account.user)) throw Error('PWA_FIXTURE_ACTOR');
      actor = account?.user || 'account-A';
    } else if (location.pathname !== pathname || id !== tripId || params.get('owner') !== routeOwner) {
      const foreign = ownedTrip?.allowForeignRoute && location.origin === ownedTrip.origin && ownedTrip.foreign.ownerId;
      if (!foreign || location.pathname !== pathname || id !== tripId || params.get('owner') !== foreign ||
          sessionStorage.getItem('tm98-owned-fixture:'+tripId) !== foreign) return;
    }

    let current = actor;
    let ownedActorKey;
    const fixtureTrips = new Map();
    let projectionDate;
    if (ownedTrip) {
      if (location.origin !== ownedTrip.origin || params.getAll('id').length !== 1 ||
          params.getAll('owner').length !== 1 || params.has('invite')) return;
      ownedActorKey = 'tm98-owned-fixture:' + tripId;
      const active = sessionStorage.getItem(ownedActorKey);
      const foreign = ownedTrip.foreign;
      const now = new Date();
      projectionDate = now.toISOString();
      const revision = {cloudRevision:4, cloudUpdatedAt:projectionDate, syncStatus:'synced'};
      const trip = {...ownedTrip.trip, ...revision};
      const other = {...foreign, ...revision};
      fixtureTrips.set(actor, trip);
      fixtureTrips.set(other.ownerId, other);
      if (active === null) {
        localStorage.setItem('travelmate-trips-user:' + actor, JSON.stringify([trip]));
        localStorage.setItem('travelmate-trips-user:' + other.ownerId, JSON.stringify([other]));
        localStorage.setItem('travelmate-active-user', actor);
        localStorage.setItem('travelmate-trips', JSON.stringify([trip]));
        if (ownedTrip.quote) {
          const quote = {...ownedTrip.quote, savedAt:now.getTime()};
          localStorage.setItem('travelmate-eur-rates:' + quote.currency, JSON.stringify(quote));
        }
        sessionStorage.setItem(ownedActorKey,actor);
      } else {
        if (![actor, foreign.ownerId].includes(active)) throw Error('OWNED_FIXTURE_ACTOR');
        current = active;
      }
    }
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
        user: {id: current, ...(ownedTrip?.profileMetadata && current===actor ? {user_metadata:ownedTrip.profileMetadata} : {})},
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
    if (ownedTrip?.notificationMemberId) {
      const expectedChannel='travelmate-trip-change-events:'+actor+':'+tripId+':'+actor;
      client.from=table=>{
        if(!['trip_members','trip_change_events','trip_change_read_state'].includes(table))return query;
        const filters=new Map();
        function result(){
          if(current!==actor || filters.get('trip_owner_id')!==actor || filters.get('trip_id')!==tripId)
            return {data:null,error:Error('FIXTURE_NOTIFICATION_SCOPE')};
          if(table==='trip_members')return {data:[{user_id:actor,role:'owner'},
            {user_id:ownedTrip.notificationMemberId,role:'editor'}]};
          return {data:table==='trip_change_read_state'?{last_read_event_id:0}:[]};
        }
        const scoped={
          select:()=>scoped,eq:(key,value)=>{filters.set(key,value);return scoped;},order:()=>scoped,
          limit:()=>scoped,gt:()=>scoped,maybeSingle:()=>scoped,
          then:(resolve,reject)=>Promise.resolve(result()).then(resolve,reject)
        };
        return scoped;
      };
      client.channel=name=>{
        if(name!==expectedChannel || current!==actor)throw Error('FIXTURE_NOTIFICATION_SCOPE');
        const channel={on:()=>channel,subscribe:callback=>{queueMicrotask(()=>callback('SUBSCRIBED'));return channel;}};
        return channel;
      };
      client.removeChannel=async()=>{};
    }
    if (ownedTrip) {
      client.rpc = async (name, args = {}) => {
        const doc = fixtureTrips.get(current);
        const eligible = doc && (!args.p_owner_id || args.p_owner_id === current) &&
          (!args.p_trip_id || args.p_trip_id === tripId);
        if (name === 'list_travel_trip_tombstones') return {data:[]};
        if (name === 'wp_a_trip_rows') return {data:!eligible || args.p_after_owner ? [] : [{
          id:tripId, user_id:current, city:doc.city, country:doc.country, start_date:doc.start,
          end_date:doc.end, days:doc.days, trip_type:doc.type, revision:doc.cloudRevision,
          updated_at:projectionDate, payload:{}
        }]};
        if (name === 'wp_a_owner_projection' && eligible && args.p_owner_id === current && args.p_trip_id === tripId) {
          return {data:{owner_id:current,trip_id:tripId,revision:doc.cloudRevision,state:'available',document:doc}};
        }
        return {error:new Error('FIXTURE_RPC_NOT_AUTHORIZED')};
      };
      window.tm98OwnedTripAuth = Object.freeze({
        switchToForeign() {
          if (current !== actor) throw Error('UNEXPECTED_OWNER_TRANSITION');
          current = ownedTrip.foreign.ownerId;
          sessionStorage.setItem(ownedActorKey,current);
          for (const callback of subscriptions) callback('SIGNED_IN', session());
        }
      });
    }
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

async function seedOwnedTrip(page, {origin, trip, foreign, quote, instant, allowForeignRoute=false, notificationMemberId, profileMetadata}) {
  const location = new URL(origin);
  if (location.origin !== origin || location.protocol !== 'http:' || location.hostname !== '127.0.0.1' ||
      !trip.id || !trip.ownerId || foreign.id !== trip.id || !foreign.ownerId || trip.ownerId === foreign.ownerId ||
      !Number.isFinite(Date.parse(instant))) throw Error('INVALID_LOCAL_OWNED_FIXTURE');
  if (quote && (!/^[A-Z]{3}$/.test(quote.currency) || !Number.isFinite(Date.parse(quote.date)))) {
    throw Error('INVALID_LOCAL_FX_FIXTURE');
  }
  await page.clock.setFixedTime(new Date(instant));
  await seedLocalSdk(page, {actor:trip.ownerId, pathname:'/trip/custom/index.html', tripId:trip.id,
    routeOwner:trip.ownerId, voice:false, ownedTrip:{origin,trip,foreign,quote,allowForeignRoute,notificationMemberId,profileMetadata}});
}

module.exports = {seedVoiceSdk, seedWeatherSdk, seedPwaSdk, seedOwnedTrip};
