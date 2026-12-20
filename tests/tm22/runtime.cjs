'use strict';
// Local only. Run with Node >=24 from the checkout root. No SDK, network, keys or disk data.
// Exercise the actual window exports, not the CommonJS qualification surface.
const {strict: assert} = require('node:assert');
const {readFileSync} = require('node:fs');
const vm = require('node:vm');
const {webcrypto} = require('node:crypto');
const {locks} = require('node:worker_threads');
const {resolve} = require('node:path');
const copy = x => JSON.parse(JSON.stringify(x));
const read = rel => readFileSync(resolve(process.cwd(),rel),'utf8');
const epoch = rev => new Date(Date.UTC(2026,6,1,0,0,rev)).toISOString();
const key = (owner,id) => JSON.stringify([owner,id]);
const trip = (id='one',ownerId='A',extra={}) => ({
  ownerId,id,city:'Tokyo',country:'JP',start:'2028-02-28',end:'2028-03-02',days:4,type:'solo',
  activities:[{id:'x',date:'2028-02-29',time:'10:00',title:'Park',note:'before',done:false}],
  savedPlaces:[],dayNotes:{},expenses:[],budget:75,updatedAt:epoch(4),...extra
});
function pause() {
  const started=Promise.withResolvers(), resume=Promise.withResolvers();
  return {started:started.promise, resume:resume.resolve, wait:async()=>{started.resolve();await resume.promise;}};
}
function ledger(seeds=[trip()]) {
  const rows=new Map(), rights=new Map(), calls=[], writes=[], used=new Map();
  function set(doc,rev=4,deleted=false) {
    const row={doc:copy(doc),rev,ts:epoch(rev),deleted};
    rows.set(key(doc.ownerId,doc.id),row);
    return row;
  }
  for (const item of seeds) set(item);
  const get=(id='one',owner='A')=>rows.get(key(owner,id));
  const share=(id,owner,member,role)=>rights.set(key(owner,id)+member,role);
  const role=(owner,id,actor)=>actor===owner?'owner':rights.get(key(owner,id)+actor);
  function rpc(session,name,params={},online=true,mfa=false) {
    const actor=session?.user?.id;
    calls.push({actor,name,args:copy(params)});
    const reject=code=>({error:Object.assign(new Error(code),{code})});
    if(!online) return reject('OFFLINE');
    if(!actor||session.expires_at*1000<=Date.now()||mfa) return reject('UNAUTHORIZED');
    const {p_owner_id:owner,p_trip_id:id,p_mutation_id:mutation}=params;
    const row=get(id,owner);
    const visible=[...rows.values()].filter(r=>role(r.doc.ownerId,r.doc.id,actor));
    if(name==='wp_a_trip_rows') {
      const items=visible.filter(r=>!r.deleted&&(!owner||owner===r.doc.ownerId)&&(!id||id===r.doc.id))
        .sort((a,b)=>key(a.doc.ownerId,a.doc.id).localeCompare(key(b.doc.ownerId,b.doc.id)));
      const at=params.p_after_owner?items.findIndex(r=>r.doc.ownerId===params.p_after_owner&&r.doc.id===params.p_after_trip)+1:0;
      if(params.p_after_owner&&!at) return reject('BAD_CURSOR');
      return {data:items.slice(at,at+2).map(({doc:d,rev,ts})=>({
        user_id:d.ownerId,id:d.id,city:d.city,country:d.country,start_date:d.start,end_date:d.end,days:d.days,
        trip_type:d.type,revision:rev,updated_at:ts,deleted_at:null,
        payload:copy({activities:d.activities,savedPlaces:d.savedPlaces,dayNotes:d.dayNotes,updatedAt:d.updatedAt})
      }))};
    }
    if(name==='wp_a_owner_projection') {
      if(owner!==actor||!row||row.deleted) return reject('DENIED');
      return {data:{owner_id:owner,trip_id:id,state:'available',revision:row.rev,document:copy(row.doc)}};
    }
    if(name==='list_travel_trip_tombstones') return {data:visible.filter(r=>r.deleted).map(r=>({
      owner_id:r.doc.ownerId,trip_id:r.doc.id,revision:r.rev,deleted_at:r.ts
    }))};
    if(name==='can_edit_trip') return {data:['owner','editor'].includes(role(params.p_owner,id,actor))};
    if(!['wp_a_save_trip','delete_travel_trip'].includes(name)) throw Error('Unexpected RPC: '+name);
    if(!id||!owner||owner!==actor||!mutation) return reject('DENIED');
    const token=key(actor,mutation), digest=JSON.stringify([name,params]);
    if(used.has(token)) {
      const prior=used.get(token);
      return prior.digest===digest?copy(prior.answer):reject('MUTATION_REUSED');
    }
    const reply=(status,source)=>({data:[{result_status:status,result_revision:source?.rev??null,
      result_updated_at:source?.ts??null,result_deleted_at:source?.deleted?source.ts:null}]});
    if(row?.deleted) return reply('deleted',row);
    if((row?.rev??null)!==params.p_expected_revision) return reply('conflict',row);
    const deleting=name==='delete_travel_trip', doc=deleting?row?.doc:params.p_trip;
    if(!doc||doc.ownerId!==owner||id!==doc.id) return reject('IDENTITY');
    const saved=set(doc,(row?.rev||0)+1,deleting);
    const answer=reply(deleting?'deleted':'saved',saved);
    used.set(token,{digest,answer:copy(answer)});
    writes.push({actor,name,id,mutation,rev:saved.rev});
    return answer;
  }
  return {set,get,share,rpc,calls,writes};
}
function fakeSession(user,tokenId,seconds=3600) {
  if(!user) return null;
  const iat=Math.floor(Date.now()/1000)-30, exp=iat+30+seconds;
  // No real credential, signature or sign-in. Only the local claim decoder reads this shape.
  const claim=Buffer.from(JSON.stringify({sub:user,session_id:tokenId,iat,exp})).toString('base64url');
  return {user:{id:user},expires_at:exp,access_token:'fixture.'+claim+'.not-signed'};
}
async function runtime(t,server=ledger(),options={}) {
  const storage=options.storage||new Map([['travelmate-active-user','A']]);
  const localStorage={
    getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k),
    get length(){return storage.size;},key:n=>[...storage.keys()][n]??null
  };
  const timeouts=new Set(), events=[], listeners=new Map();
  function later(fn,delay,...args) {
    const timer=setTimeout(()=>{timeouts.delete(timer);fn(...args);},delay);
    timeouts.add(timer);return timer;
  }
  const clear=id=>{clearTimeout(id);timeouts.delete(id);};
  const dispose=()=>{for(const id of timeouts) clear(id);};
  t.after(dispose);
  const nav={onLine:options.online!==false,locks:options.noLocks?undefined:{
    // Node 24.19 retains a lock on synchronous throw. Preserve native admission and propagate the rejection.
    request:(name,settings,work)=>locks.request(name,settings,async lock=>work(lock))
  }};
  const state={session:fakeSession(options.actor||'A','first'),mfa:false,intercept:null};
  let ticket=0, observe, delivered;
  const sdk={
    auth:{
      getSession:async()=>({data:{session:copy(state.session)}}),
      mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1',nextLevel:state.mfa?'aal2':'aal1'}})},
      onAuthStateChange:callback=>{observe=callback;return {data:{subscription:{unsubscribe(){observe=null;}}}};}
    },
    rpc:async(name,params)=>{
      const result=server.rpc(state.session,name,params,nav.onLine,state.mfa);
      return state.intercept?state.intercept(name,result,params):result;
    }
  };
  class Event { constructor(type,init={}){this.type=type;this.detail=init.detail;} }
  const win={navigator:nav,crypto:webcrypto,atob,localStorage,CustomEvent:Event,URL,TextEncoder,TextDecoder,
    __travelMateSupabaseClient:sdk,console,setTimeout:later,clearTimeout:clear,
    addEventListener(name,fn){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},
    removeEventListener(name,fn){listeners.get(name)?.delete(fn);},
    dispatchEvent(ev){events.push(ev); for(const fn of listeners.get(ev.type)||[])fn(ev);}
  };
  if (options.writeTimeoutMs !== undefined) win.TRAVELMATE_CLOUD_WRITE_TIMEOUT_MS = options.writeTimeoutMs;
  win.window=win;
  const ctx=vm.createContext(win);
  function load(rel){vm.runInContext(read(rel),ctx,{filename:rel});}
  if(options.observeSyncQueues){
    const cloudSource=read('assets/cloud-sync.js');
    const exportMarker='  window.TravelMateCloud = {';
    assert.equal(cloudSource.split(exportMarker).length,2);
    vm.runInContext(cloudSource.replace(exportMarker,
      '  window.readSyncQueueCounts = function () { return {saves:saveChains.size,full:fullSyncPromises.size}; };\n'+exportMarker),ctx,{filename:'assets/cloud-sync.js'});
  } else {
    load('assets/cloud-sync.js');
  }
  load('assets/trip-store.js');
  const cloud=win.TravelMateCloud, store=win.TravelMateTripStore;
  await cloud.onAuthChange((_,__,projection)=>delivered?.resolve(projection));
  async function switchTo(actor,reason=actor?'SIGNED_IN':'SIGNED_OUT',seconds=3600,id) {
    state.session=fakeSession(actor,id||'session-'+(++ticket),seconds);
    delivered=Promise.withResolvers();
    observe(reason,copy(state.session));
    const projected=await delivered.promise;
    if(projected?.storageError) throw projected.storageError;
    assert.equal(cloud.currentUserId()||'',actor||'');
  }
  await cloud.getSession();
  const disk=(id='one',owner='A',bucket='travelmate-trips')=>
    JSON.parse(storage.get(bucket)||'[]').find(r=>r.id===id&&r.ownerId===owner);
  const backup=(id='one',owner='A',account=owner)=>disk(id,owner,'travelmate-trips-user:'+account);
  return {server,win,load,cloud,store,storage,disk,backup,dispose,switchTo,events,state,nav,sdk};
}
module.exports={runtime,ledger,trip,key,epoch,pause,copy,read};
