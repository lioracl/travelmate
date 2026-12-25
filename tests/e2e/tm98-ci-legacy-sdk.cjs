'use strict';

// Install a bounded SDK fixture before the app starts. Cloud authentication,
// trip ownership and the assistant's request admission run in the product.
async function seedLocalSdk(page, configuration) {
  await page.addInitScript(({actor, pathname, tripId, routeOwner, voice, pwaOrigin, ownedTrip}) => {
    if (location.protocol !== 'http:' || location.hostname !== '127.0.0.1') return;
    const params = new URLSearchParams(location.search);
    const id = params.get('id');
    const onOwnedHome = Boolean(ownedTrip?.dateWriteExpected && location.origin===ownedTrip.origin &&
      ['/', '/index.html'].includes(location.pathname) && !params.has('invite') &&
      [...params.keys()].every(key=>key==='screen') && [null,'01'].includes(params.get('screen')));
    if (pwaOrigin) {
      if (location.origin !== pwaOrigin || !((location.pathname === '/' || location.pathname === '/index.html') && id === null ||
          location.pathname === '/trip/custom/' && id === 'pwa-trip' && params.get('owner') === 'account-A')) return;
      const account = JSON.parse(localStorage.getItem('pwa-account-proof') || 'null');
      if (account !== null && !['account-A', 'account-B'].includes(account.user)) throw Error('PWA_FIXTURE_ACTOR');
      actor = account?.user || 'account-A';
    } else if (!onOwnedHome && (location.pathname !== pathname || id !== tripId || params.get('owner') !== routeOwner)) {
      const foreign = ownedTrip?.allowForeignRoute && location.origin === ownedTrip.origin && ownedTrip.foreign.ownerId;
      if (!foreign || location.pathname !== pathname || id !== tripId || params.get('owner') !== foreign ||
          sessionStorage.getItem('tm98-owned-fixture:'+tripId) !== foreign) return;
    }

    const voiceActorKey = voice ? 'tm98-voice-switch-account' : null;
    const switchedVoiceActor = voiceActorKey && sessionStorage.getItem(voiceActorKey);
    if (switchedVoiceActor && switchedVoiceActor !== 'B') throw Error('VOICE_FIXTURE_ACTOR');
    let current = switchedVoiceActor || actor;
    let ownedActorKey;
    const fixtureTrips = new Map();
    let projectionDate;
    let writeProjectionKey;
    let verifiedWrites=0;
    let canonicalKey;
    if (ownedTrip) {
      if (location.origin !== ownedTrip.origin || !onOwnedHome && (params.getAll('id').length !== 1 ||
          params.getAll('owner').length !== 1) || params.has('invite')) return;
      ownedActorKey = 'tm98-owned-fixture:' + tripId;
      const active = sessionStorage.getItem(ownedActorKey);
      const foreign = ownedTrip.foreign;
      const now = new Date();
      projectionDate = now.toISOString();
      const revision = {cloudRevision:4, cloudUpdatedAt:projectionDate, syncStatus:'synced'};
      const trip = {...ownedTrip.trip, ...revision};
      const other = {...foreign, ...revision};
      writeProjectionKey=ownedTrip.dateWriteExpected || ownedTrip.nearbyWriteExpected
        ? 'tm98-admitted-write:'+JSON.stringify([actor,tripId]) : null;
      const priorWrite=writeProjectionKey?JSON.parse(sessionStorage.getItem(writeProjectionKey)||'null'):null;
      if (priorWrite && (priorWrite.trip?.ownerId!==actor || priorWrite.trip?.id!==tripId ||
          priorWrite.trip.cloudRevision!==5 || priorWrite.writes!==1))throw Error('FIXTURE_WRITE_EVIDENCE');
      if(priorWrite)verifiedWrites=priorWrite.writes;
      canonicalKey=ownedTrip.canonicalChange?'tm98-canonical-fixture:'+JSON.stringify([actor,tripId]):null;
      const priorCanonical=canonicalKey?JSON.parse(sessionStorage.getItem(canonicalKey)||'null'):null;
      if(priorCanonical && (priorCanonical.ownerId!==actor || priorCanonical.id!==tripId ||
          priorCanonical.cloudRevision!==5))throw Error('FIXTURE_CANONICAL_LINEAGE');
      fixtureTrips.set(actor,priorWrite?.trip||priorCanonical||trip);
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
        ...(ownedTrip?.vaultIndex ? {aal:'aal2'} : {}),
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
        mfa: {getAuthenticatorAssuranceLevel: async () => {
          const level=ownedTrip?.vaultIndex?'aal2':'aal1';
          return {data:{currentLevel:level,nextLevel:level},error:null};
        }}
      },
      from: () => query,
      functions: {invoke: async (name, args) => {
        if (!voice || name !== 'travel-assistant') throw Error('UNEXPECTED_PROVIDER');
        const qa = window.qaVoice;
        if (qa) {
          qa.requests.push({name, ...args});
          if (sessionStorage.getItem('tm98-voice-fence-requests') !== null) {
            const count = Number(sessionStorage.getItem('tm98-voice-fence-requests'));
            sessionStorage.setItem('tm98-voice-fence-requests', String(count + 1));
          }
          if (qa.pending) return new Promise(resolve => { qa.resolve = resolve; });
        }
        return {data: {answer: 'תשובה מדומה מבוקרת'}, error: null};
      }}
    };
    if (ownedTrip?.notificationMemberId) {
      let notificationReads=0;
      window.tm98NotificationReadCount=()=>notificationReads;
      const expectedChannel='travelmate-trip-change-events:'+actor+':'+tripId+':'+actor;
      client.from=table=>{
        if(!['trip_members','trip_change_events','trip_change_read_state'].includes(table))return query;
        const filters=new Map();
        function result(){
          if(current!==actor || filters.get('trip_owner_id')!==actor || filters.get('trip_id')!==tripId)
            return {data:null,error:Error('FIXTURE_NOTIFICATION_SCOPE')};
          if(table==='trip_members')return {data:[{user_id:actor,role:'owner'},
            {user_id:ownedTrip.notificationMemberId,role:'editor'}]};
          if(table==='trip_change_events')notificationReads++;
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
    if(ownedTrip?.vaultIndex){
      client.from=table=>{
        if(table!=='travel_documents')return query;
        const owner=current, filters=new Map();
        let projection,orderBy,pageRange;
        const scoped={
          select(fields){projection=fields;return scoped;},
          eq(field,value){filters.set(field,value);return scoped;},
          order(field){orderBy=field;return scoped;},
          range(first,last){pageRange=[first,last];return scoped;},
          then(resolve,reject){
            const key='tm98-vault-index:'+JSON.stringify([owner,tripId]);
            const valid=owner===current && filters.size===2 && filters.get('user_id')===owner &&
              filters.get('trip_id')===tripId && projection==='file_name,category,user_id,trip_id' &&
              orderBy==='id' && pageRange?.[0]===0 && pageRange?.[1]===99 && sessionStorage.getItem(key);
            const rows=(ownedTrip.vaultIndex[owner]||[]).map(({name,category})=>({file_name:name,category,user_id:owner,trip_id:tripId}));
            return Promise.resolve(valid?{data:rows}:{error:Error('FIXTURE_VAULT_READ_SCOPE')}).then(resolve,reject);
          }
        };
        return scoped;
      };
    }
    if (ownedTrip) {
      client.rpc = async (name, args = {}) => {
        const doc = fixtureTrips.get(current);
        const eligible = doc && (!args.p_owner_id || args.p_owner_id === current) &&
          (!args.p_trip_id || args.p_trip_id === tripId);
        if(ownedTrip.vaultIndex && ['tm069_status','tm069_initialize','tm069_verifier'].includes(name)){
          if(!eligible || args.p_trip_id!==tripId || !Object.hasOwn(ownedTrip.vaultIndex,current) ||
             new URL(location.href).searchParams.get('owner')!==current)
            return {error:Error('FIXTURE_VAULT_RPC_SCOPE')};
          const key='tm98-vault-index:'+JSON.stringify([current,tripId]);
          const entry=JSON.parse(sessionStorage.getItem(key)||'null');
          if(name==='tm069_status')return {data:entry?{state:'READY',revision:entry.revision}:{state:'EMPTY'}};
          if(name==='tm069_verifier')return entry?{data:entry}:{error:Error('FIXTURE_VAULT_EMPTY')};
          const v=args.p_verifier;
          if(entry||!v||v.version!==1||Object.keys(v).length!==4||
             typeof v.salt!=='string'||v.salt.length!==24||typeof v.iv!=='string'||v.iv.length!==16||
             typeof v.data!=='string'||v.data.length>160)
            return {error:Error('FIXTURE_VAULT_INIT')};
          const saved={version:v.version,salt:v.salt,iv:v.iv,data:v.data,revision:crypto.randomUUID()};
          sessionStorage.setItem(key,JSON.stringify(saved));
          return {data:{state:'READY',revision:saved.revision}};
        }
        if(name==='wp_a_save_trip' && writeProjectionKey){
          const submitted=args.p_trip;
          if(current!==actor || args.p_owner_id!==actor || args.p_trip_id!==tripId ||
             !submitted || submitted.ownerId!==actor || submitted.id!==tripId ||
             args.p_expected_revision!==doc.cloudRevision || doc.cloudRevision!==4 ||
             typeof args.p_mutation_id!=='string' || !args.p_mutation_id || verifiedWrites!==0) {
            return {error:Error('FIXTURE_WRITE_OUTSIDE_OWNER_CONTRACT')};
          }
          const dateFields=['start','end','days'];
          const preserved=['name','city','country','description','budget','activities','expenses'];
          const unchanged=keys=>keys.every(key=>JSON.stringify(submitted[key])===JSON.stringify(doc[key]));
          const date=ownedTrip.dateWriteExpected;
          const place=ownedTrip.nearbyWriteExpected;
          let patch;
          if(date && dateFields.every(key=>submitted[key]===date[key]) && unchanged([...preserved,'savedPlaces'])){
            patch=Object.fromEntries(dateFields.map(key=>[key,submitted[key]]));
          }
          const addedPlace=submitted.savedPlaces?.[0];
          if(place && !doc.savedPlaces?.length && submitted.savedPlaces?.length===1 && addedPlace &&
             pathname===location.pathname && new URLSearchParams(location.search).get('view')==='places' &&
             unchanged([...preserved,...dateFields]) && Object.keys(addedPlace).length===Object.keys(place).length &&
             Object.entries(place).every(([key,value])=>Object.hasOwn(addedPlace,key) &&
               JSON.stringify(addedPlace[key])===JSON.stringify(value))){
            patch={savedPlaces:[place]};
          }
          if(!patch)return {error:Error('FIXTURE_WRITE_OUTSIDE_FIELD_CONTRACT')};
          const timestamp=new Date(Date.parse(doc.cloudUpdatedAt)+1000).toISOString();
          const saved={...doc,...patch,cloudRevision:5,cloudUpdatedAt:timestamp};
          verifiedWrites++;
          sessionStorage.setItem(writeProjectionKey,JSON.stringify({writes:verifiedWrites,trip:saved}));
          fixtureTrips.set(actor,saved);
          return {data:{result_status:'saved',result_revision:5,result_updated_at:timestamp}};
        }
        if (name === 'list_travel_trip_tombstones') return {data:[]};
        if (name === 'wp_a_trip_rows') return {data:!eligible || args.p_after_owner ? [] : [{
          id:tripId, user_id:current, city:doc.city, country:doc.country, start_date:doc.start,
          end_date:doc.end, days:doc.days, trip_type:doc.type, revision:doc.cloudRevision,
          updated_at:doc.cloudUpdatedAt || projectionDate, payload: writeProjectionKey||canonicalKey||ownedTrip.canonicalRead?doc:{}
        }]};
        if (name === 'wp_a_owner_projection' && eligible && args.p_owner_id === current && args.p_trip_id === tripId) {
          return {data:{owner_id:current,trip_id:tripId,revision:doc.cloudRevision,state:'available',document:doc}};
        }
        return {error:new Error('FIXTURE_RPC_NOT_AUTHORIZED')};
      };
      if(canonicalKey)window.tm98AdvanceCanonical=()=>{
        const before=fixtureTrips.get(actor), change=ownedTrip.canonicalChange;
        if(current!==actor || before?.cloudRevision!==4 || location.origin!==ownedTrip.origin)
          throw Error('FIXTURE_CANONICAL_TRANSITION');
        const next={...before,...change.set,cloudRevision:5,
          cloudUpdatedAt:new Date(Date.parse(before.cloudUpdatedAt)+1000).toISOString()};
        for(const field of change.remove||[])delete next[field];
        fixtureTrips.set(actor,next);
        sessionStorage.setItem(canonicalKey,JSON.stringify(next));
      };
      if(ownedTrip.dateWriteExpected)window.tm98DateWriteCount=()=>verifiedWrites;
      if(ownedTrip.nearbyWriteExpected)window.tm98NearbyWriteCount=()=>verifiedWrites;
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
          sessionStorage.setItem(voiceActorKey, current);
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

async function seedOwnedTrip(page, {origin, trip, foreign, quote, instant, allowForeignRoute=false, notificationMemberId, profileMetadata, dateWriteExpected, canonicalChange, canonicalRead=false, nearbyWriteExpected, vaultIndex}) {
  const location = new URL(origin);
  if (location.origin !== origin || location.protocol !== 'http:' || location.hostname !== '127.0.0.1' ||
      !trip.id || !trip.ownerId || foreign.id !== trip.id || !foreign.ownerId || trip.ownerId === foreign.ownerId ||
      !Number.isFinite(Date.parse(instant))) throw Error('INVALID_LOCAL_OWNED_FIXTURE');
  if (quote && (!/^[A-Z]{3}$/.test(quote.currency) || !Number.isFinite(Date.parse(quote.date)))) {
    throw Error('INVALID_LOCAL_FX_FIXTURE');
  }
  if(nearbyWriteExpected && (dateWriteExpected || canonicalChange ||
      !(typeof nearbyWriteExpected.officialUrl==='string' && /^osm:(?:node|way|relation):[1-9]\d*$/.test(nearbyWriteExpected.sourceId) ||
        nearbyWriteExpected.category==='manual' && /^manual:-?\d+\.\d{6},-?\d+\.\d{6}$/.test(nearbyWriteExpected.sourceId)) ||
      nearbyWriteExpected.id!==nearbyWriteExpected.sourceId))
    throw Error('INVALID_LOCAL_NEARBY_FIXTURE');
  if(vaultIndex && (Object.keys(vaultIndex).sort().join(',')!==[trip.ownerId,foreign.ownerId].sort().join(',') ||
      Object.values(vaultIndex).some(rows=>!Array.isArray(rows)||rows.some(row=>!row.name||!row.category))))
    throw Error('INVALID_LOCAL_VAULT_FIXTURE');
  if(canonicalChange && (dateWriteExpected ||
      Object.keys(canonicalChange.set||{}).some(key=>!['activities','budget','expenses','memories'].includes(key)) ||
      (canonicalChange.remove||[]).some(key=>!['expenses','memories'].includes(key))))
    throw Error('INVALID_LOCAL_CANONICAL_FIXTURE');
  await page.clock.setFixedTime(new Date(instant));
  await seedLocalSdk(page, {actor:trip.ownerId, pathname:'/trip/custom/index.html', tripId:trip.id,
    routeOwner:trip.ownerId, voice:false, ownedTrip:{origin,trip,foreign,quote,allowForeignRoute,notificationMemberId,profileMetadata,dateWriteExpected,canonicalChange,canonicalRead,nearbyWriteExpected,vaultIndex}});
}

module.exports = {seedVoiceSdk, seedWeatherSdk, seedPwaSdk, seedOwnedTrip};
