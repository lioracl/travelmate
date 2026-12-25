'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {runtime,ledger,trip,pause,copy}=require('./runtime.cjs');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function harness(t,options={}){
  const owner=options.owner||'A';
  const c=await runtime(t,ledger([trip('one',owner),trip('two','A')]));
  if(owner!=='A')c.server.share('one',owner,'A','viewer');
  const stream=[],messages=[],losses=[],updates=[],members=[],channels=[],removed=[];
  const history=[];
  const select=async()=>[{id:1,trip_owner_id:owner,trip_id:'one',summary:'first'}];
  const response={rows:select};
  c.sdk.channel=name=>{
    const handlers=[];
    const channel={name,handlers,on(kind,spec,callback){assert.equal(kind,'postgres_changes');handlers.push({spec,callback});return channel;},
      subscribe(fn){channel.signal=fn;queueMicrotask(()=>fn('SUBSCRIBED'));return channel;}};
    channels.push(channel);return channel;
  };
  c.sdk.from=table=>{
    assert.equal(table,'trip_change_events');
    const filter={},q={select(){return q;},eq(k,v){filter[k]=v;return q;},order(_,o){filter.desc=!o.ascending;return q;},
      gt(_,v){filter.after=v;return q;},async limit(n){
        assert.equal(n,100);
        assert.deepEqual([filter.trip_owner_id,filter.trip_id],[owner,'one']);
        history.push({...filter});
        return {data:await response.rows(filter)};
      }};
    return q;
  };
  c.sdk.removeChannel=async channel=>removed.push(channel.name);
  const openEvents=()=>c.cloud.subscribeToTripChangeEvents(owner,'one',event=>stream.push(event),x=>losses.push(x.eventType));
  const openShare=()=>c.cloud.subscribeToSharedTrip(owner,'one',{onMessage:r=>messages.push(r),onMembersChange:r=>members.push(r.eventType),onTripUpdate:r=>updates.push(r)});
  async function send(table,payload){
    await Promise.all(channels.flatMap(ch=>ch.handlers.filter(x=>x.spec.table===table).map(x=>x.callback(payload))));
    await tick();
  }
  const message=(patch={})=>send('trip_messages',{eventType:'INSERT',new:{trip_owner_id:owner,trip_id:'one',text:'private synthetic',...patch}});
  const signal=(patch={})=>send('wp_a_itinerary_signals',{eventType:'UPDATE',new:{owner_id:owner,trip_id:'one',...patch}});
  return {...c,stream,messages,losses,updates,members,channels,removed,history,response,openEvents,openShare,message,signal,send};
}
test('R01 realtime alerts use trip-scoped sorted history, not the signal payload or a different trip',async t=>{
  const f=await harness(t);
  const close=await f.openEvents();await tick();
  assert.deepEqual(f.stream.map(r=>r.id),[1]);
  f.response.rows=async()=>[{id:2,trip_owner_id:'A',trip_id:'one',summary:'persisted'}];
  await f.signal({trip_id:'two'});await f.signal({owner_id:'B'});
  assert.equal(f.history.length,1);
  await f.signal({summary:'ignore this'});
  assert.deepEqual(f.stream.map(r=>r.summary),['first','persisted']);
  assert.equal(f.history[1].after,1);
  close();await f.signal();
  assert.equal(f.history.length,2);
  assert.equal(f.removed.length,1);
});
test('R02 chat admission matches the pair of canonical owner and trip, even after a delayed signal',async t=>{
  const f=await harness(t);
  const close=await f.openShare();
  await f.message({trip_owner_id:'B'});await f.message({trip_id:'two'});
  await f.message({trip_id:null});await f.message({trip_id:''});
  await f.message({text:'one admitted row'});
  close();await f.message();
  assert.deepEqual(f.messages.map(m=>m.text),['one admitted row']);
  assert.ok(f.channels[0].handlers.some(h=>h.spec.event==='INSERT'&&h.spec.filter==='trip_id=eq.one'));
});
for(const how of ['ABA','expiry','replacement','signout']){
  test('R03 '+how+' retires the existing message and event feeds immediately',async t=>{
    const f=await harness(t);
    await f.openShare();await f.openEvents();await tick();
    await f.message();assert.equal(f.messages.length,1);assert.equal(f.stream.length,1);
    const prev=f.cloud.currentIdentityGeneration();
    if(how==='ABA'){await f.switchTo('B');await f.switchTo('A');}
    if(how==='expiry')await f.switchTo('A','TOKEN_REFRESHED',-1,'first');
    if(how==='replacement')await f.switchTo('A','SIGNED_IN',3600,'different');
    if(how==='signout')await f.switchTo(null,'SIGNED_OUT');
    if(['expiry','replacement'].includes(how))assert.equal(prev,f.cloud.currentIdentityGeneration());
    const atBoundary=f.removed.length;
    f.response.rows=async()=>[{id:2,trip_owner_id:'A',trip_id:'one'}];
    await f.message();await f.signal();
    assert.equal(f.messages.length,1);
    assert.equal(f.stream.length,1);
    assert.equal(f.removed.length,2);
    assert.equal(atBoundary,2,'both feeds closed at actual auth retirement');
  });
}
test('R04 delayed event query cannot adopt the next same-actor grant',async t=>{
  const f=await harness(t),gate=pause();
  f.response.rows=async()=>{await gate.wait();return [{id:1,trip_owner_id:'A',trip_id:'one'}];};
  await f.openEvents();await gate.started;
  await f.switchTo('A','SIGNED_IN',3600,'new');
  gate.resume();await tick();
  assert.equal(f.stream.length,0);
  assert.equal(f.removed.length,1);
  assert.deepEqual(f.losses,['CHANNEL_LOST']);
});
test('R05 invalid event identity ends the subscription and never exposes a foreign summary',async t=>{
  const f=await harness(t);
  f.response.rows=async()=>[{id:13,trip_owner_id:'B',trip_id:'one'}];
  await f.openEvents();await tick();
  assert.equal(f.stream.length,0);
  assert.equal(f.removed.length,1);
  assert.deepEqual(f.losses,['CHANNEL_LOST']);
});
test('R06 a valid continuation of the same grant does not suppress fresh signals',async t=>{
  const f=await harness(t);
  const close=await f.openShare();
  await f.switchTo('A','TOKEN_REFRESHED',1200,'first');
  await f.message();assert.equal(f.messages.length,1);
  assert.equal(f.removed.length,0);
  close();close();
  assert.equal(f.removed.length,1);
});
test('R07 a shortened live grant closes both streams at its new deadline without the next server event',async t=>{
  const f=await harness(t);
  await f.openShare();await f.openEvents();await tick();
  await f.switchTo('A','TOKEN_REFRESHED',2,'first');
  const {expiresAt}=f.cloud.currentSessionLease();
  await new Promise(r=>setTimeout(r,Math.max(0,expiresAt-Date.now())+70));
  assert.equal(f.cloud.currentSessionLease(),null);
  const whenDue=f.removed.length;
  await f.message();
  assert.equal(f.messages.length,0);
  assert.equal(whenDue,2);
});
test('R08 account change during session retrieval never registers an old callback for the next user',async t=>{
  const f=await harness(t),old=f.sdk.auth.getSession,gate=pause();
  f.sdk.auth.getSession=async()=>{const r=await old();await gate.wait();return r;};
  const pending=f.openShare();await gate.started;
  f.sdk.auth.getSession=old;
  await f.switchTo('B');gate.resume();
  await assert.rejects(pending,/AUTH_CONTEXT_CHANGED/);
  assert.equal(f.channels.length,0);
});

for (const open of ['openEvents','openShare']) {
  test('R09 '+open+' cannot change grants while awaiting the original identity',async t=>{
    const f=await harness(t),old=f.sdk.auth.getSession,gate=pause();
    f.sdk.auth.getSession=async()=>{const r=await old();await gate.wait();return r;};
    const pending=f[open]();await gate.started;
    f.sdk.auth.getSession=old;
    await f.switchTo('A','SIGNED_IN',3600,'replacement');gate.resume();
    await assert.rejects(pending,/AUTH_CONTEXT_CHANGED/);
    assert.equal(f.channels.length,0);
  });
  test('R10 '+open+' drops a half-open subscription on retirement, including its late ready event',async t=>{
    const f=await harness(t),create=f.sdk.channel,started=Promise.withResolvers();
    f.sdk.channel=name=>{
      const ch=create(name);
      ch.subscribe=fn=>{ch.signal=fn;started.resolve(ch);return ch;};
      return ch;
    };
    const denied=assert.rejects(f[open](),/AUTH_CONTEXT_CHANGED/);
    const ch=await started.promise;
    await f.switchTo('A','SIGNED_IN',3600,'new');
    await denied;
    ch.signal('SUBSCRIBED');
    await f.message();await f.signal();
    assert.equal(f.removed.length,1);assert.equal(f.messages.length+f.history.length,0);
  });
}
test('R11 fresh projection wins over a delayed previous revision of the same trip',async t=>{
  const f=await harness(t);
  await f.cloud.syncLocalTrips();
  const close=await f.openShare(),gate=pause();
  f.server.set(trip('one','A',{city:'Revision 5'}),5);
  f.state.intercept=async(name,result)=>{if(name==='wp_a_owner_projection')await gate.wait();return result;};
  const first=f.signal();await gate.started;
  f.state.intercept=null;
  f.server.set(trip('one','A',{city:'Revision 6'}),6);
  await f.signal();
  gate.resume();await first;
  assert.equal(f.disk().city,'Revision 6');
  assert.equal(f.disk().cloudRevision,6);
  assert.deepEqual(f.updates.map(r=>[r.id,r.ownerId,r.cloudRevision]),[['one','A',6]]);
  close();
});
test('R12 a delayed valid signal cannot resurrect a canonically deleted trip',async t=>{
  const f=await harness(t);
  await f.cloud.syncLocalTrips();
  const close=await f.openShare(),gate=pause();
  f.server.set(trip('one','A',{city:'Later'}),5);
  await f.cloud.syncLocalTrips();
  f.state.intercept=async(name,result)=>{if(name==='wp_a_owner_projection')await gate.wait();return result;};
  const pending=f.signal();await gate.started;
  f.state.intercept=null;
  assert.equal((await f.cloud.deleteTrip(f.disk(),'A')).deleted,true);
  gate.resume();await pending;
  assert.equal(f.disk(),undefined);assert.equal(f.backup(),undefined);
  assert.equal(f.updates.length,0);
  close();
});
test('R13 absent grant cannot deliver either stream',async t=>{
  const f=await harness(t);f.state.session.access_token='malformed';
  await assert.rejects(f.openShare(),/AUTH_CONTEXT_CHANGED/);
  await assert.rejects(f.openEvents(),/AUTH_CONTEXT_CHANGED/);
  assert.equal(f.channels.length,0);
});
test('R14 cleanup reports retained private data, removes only recognized shell caches',async t=>{
  const f=await harness(t);await f.cloud.syncLocalTrips();
  const removed=[];
  f.storage.set('travelmate-trips-user:B','[{"ownerId":"B","pending":true}]');
  f.storage.set('unrelated','foreign');
  const saved=[...f.storage];
  f.win.sessionStorage={getItem:key=>key==='travelmate-pending-invite'?'synthetic':null};
  f.win.indexedDB={databases:async()=>[{name:'other'}],open:()=>{throw Error('foreign');}};
  f.win.caches={keys:async()=>['travelmate-smart-v11','travelmate-smart-v987-local','travelmate-documents','foreign'],
    delete:async name=>{removed.push(name);return true;}};
  const r=await f.cloud.clearDeviceData();
  assert.equal(r.status,'retained');assert.ok(r.retainedKeys>=2);
  assert.deepEqual([...f.storage],saved);assert.deepEqual(removed,['travelmate-smart-v11']);
  assert.equal(r.removedCaches,1);
});
test('R15 a change of account during cache enumeration interrupts cleanup before any deletion',async t=>{
  const f=await harness(t),gate=pause(),removed=[];
  f.win.sessionStorage={getItem:()=>null};f.win.indexedDB={databases:async()=>[]};
  f.win.caches={keys:async()=>{await gate.wait();return ['travelmate-smart-v11'];},delete:async id=>removed.push(id)};
  const pending=f.cloud.clearDeviceData();await gate.started;
  await f.switchTo('B');gate.resume();
  assert.equal((await pending).status,'blocked');assert.equal(removed.length,0);
});
