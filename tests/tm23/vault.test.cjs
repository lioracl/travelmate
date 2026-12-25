'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {vault,vaultDisk,record,samplePath,deferred,pause,until}=require('../tm22/vault-runtime.cjs');

const create=async(options={})=>vault(vaultDisk([]),options);
const intents=disk=>[...disk.local.entries()].filter(([k])=>k.startsWith('travelmate-document-upload:v1:')).map(([,v])=>JSON.parse(v));
const choose=async f=>{await f.select();await f.done();};
const category=f=>{
  f.form.elements.category.options.push({value:'flights'});
  f.row.dataset.documentCategory='flights';
};
const activate=async(f,mode)=>{
  if(mode==='keyboard')return f.all['[data-vault-drop]'].emit('keydown',{key:'Enter'});
  if(mode==='native')return f.input.emit('click');
  return f.click(f[mode]);
};

for(const mode of ['header','category','native','keyboard']){
  for(const transition of ['switch','ABA','trip','generation']){
    test('V23 '+mode+' chooser opened before '+transition+' cannot upload into the next context',async()=>{
      const f=await create();
      let generation=1;
      f.ctx.TravelMateCloud.currentIdentityGeneration=()=>generation;
      await activate(f,mode);
      if(transition==='switch'||transition==='ABA') f.q.switch('B');
      if(transition==='ABA') f.q.switch('A');
      if(transition==='trip') f.ctx.location.search='?id=another';
      if(transition==='generation') generation++;
      await pause();
      f.pass.value='synthetic-new-passphrase';
      await choose(f);
      assert.equal(f.calls.reads,0,'do not read the stale file');
      assert.equal(f.actions('upload').length,0);
      assert.equal(f.disk.metadata.length,0);
      assert.equal(f.input.value,'');
      assert.equal(f.pass.value,'synthetic-new-passphrase');
      assert.deepEqual(intents(f.disk),[]);
      if(transition==='trip')f.ctx.location.search='?id=synthetic';
      await activate(f,mode);
      await choose(f);
      assert.equal(f.disk.metadata.length,1,'a new selection is still allowed');
      assert.equal(f.disk.metadata[0].user_id,transition==='switch'?'B':'A');
      assert.equal(f.disk.metadata[0].trip_id,'synthetic');
    });
  }
}
for(const mode of ['header','category','keyboard','native']){
  test('V23 '+mode+' cancel preserves the selected file, note, category and key',async()=>{
    const f=await create();
    category(f);
    f.pass.value='';
    f.form.elements.note.value='my draft';
    await choose(f); // retained by the existing passphrase validation
    const choice=f.input.files[0];
    await activate(f,mode);
    await f.input.emit('cancel');
    assert.equal(f.input.value,'selected');
    assert.equal(f.input.files[0],choice);
    assert.equal(f.form.elements.category.value,'personal');
    assert.equal(f.form.elements.note.value,'my draft');
    assert.equal(f.pass.value,'');
    assert.equal(f.calls.reads,0);
    f.pass.value='synthetic-unlock';
    await f.form.emit('submit');await f.done();
    assert.equal(f.disk.metadata.length,1);
    assert.equal(f.disk.metadata[0].category,'personal');
    assert.equal(f.disk.metadata[0].note,'my draft');
  });
}
test('V23 category takes effect only for a new, authorized selection',async()=>{
  const f=await create();
  category(f);
  await f.click(f.category);
  assert.equal(f.form.elements.category.value,'personal');
  await choose(f);
  assert.equal(f.disk.metadata[0].category,'flights');
  assert.equal(f.calls.picks,1);
});
test('V23 stale trip while reading a file never starts encryption or transfer',async()=>{
  const f=await create(),gate=f.hold('read');
  await f.click(f.header);await f.select();await until(()=>gate.entered);
  f.ctx.location.search='?id=other';gate.resolve();await f.done();
  assert.equal(f.calls.encrypted,0);assert.equal(f.actions('upload').length,0);
});
for(const mode of ['different','missing']){
  test('V23 ACK for the correct path but '+mode+' ciphertext cannot publish metadata',async()=>{
    const disk=vaultDisk([]);
    const f=await vault(disk,{upload:async(path,bytes)=>{
      if(mode==='different')disk.objects.set(path,new Blob([new Uint8Array(bytes.size)]));
      else disk.objects.delete(path);
      return {data:{path}};
    }});
    await choose(f);
    assert.equal(f.actions('insert').length,0);
    assert.equal(f.actions('remove').length,0);
    assert.equal(intents(disk)[0].state,'pending');
    assert.match(f.status(),/לא ניתן לאמת/);
    assert.equal(f.input.value,'selected');
    const recovered=await vault(disk);
    await choose(recovered);
    if(mode==='different'){
      assert.equal(recovered.actions('upload').length,0);
      assert.equal(disk.metadata.length,0);
    }else{
      assert.equal(disk.metadata.length,1);
      assert.equal(disk.metadata[0].storage_path,intents(disk)[0].path);
    }
  });
}
test('V23 companion 378: A→B→A during DELETE preserves only A intent and defers cleanup to an authorized reconnect',async()=>{
  const gate=deferred(),disk=vaultDisk();
  const f=await vault(disk,{delete:async()=>{await gate.promise;disk.metadata=[];return {data:null};}});
  await f.erase(record());await until(()=>f.actions('delete').length===1);
  assert.deepEqual(f.pending('A'),[samplePath]);
  f.q.switch('B');f.q.switch('A');await pause();
  gate.resolve();await pause();
  assert.deepEqual(f.pending('A'),[samplePath]);
  assert.deepEqual(f.pending('B'),[]);
  assert.equal(f.actions('remove').length,0);
  await f.online();await until(()=>!f.pending('A').length);
  assert.deepEqual(f.actions('remove').map(row=>row.actor),['A']);
  assert.equal(f.actions('delete').length,1);
  assert.equal(disk.objects.size,0);
});

test('V23 companion 378: a queued sign-in cleanup leaves an interrupted DELETE for reconnect', async () => {
  const gate = deferred();
  const disk = vaultDisk();
  const f = await vault(disk, {
    delete: async () => {
      await gate.promise;
      disk.metadata = [];
      return { data: null };
    }
  });
  await f.erase(record());
  await until(() => f.actions('delete').length === 1);

  const schedule = f.ctx.setTimeout;
  const authCallbacks = [];
  f.ctx.setTimeout = (callback, delay) => {
    if (delay !== 0) return schedule(callback, delay);
    authCallbacks.push(callback);
    return 0;
  };
  try {
    f.q.switch('B');
    f.q.switch('A');
  } finally {
    f.ctx.setTimeout = schedule;
  }
  assert.equal(authCallbacks.length, 2);

  gate.resolve();
  await pause();
  for (const callback of authCallbacks) await callback();
  assert.deepEqual(f.pending('A'), [samplePath]);
  assert.deepEqual(f.pending('B'), []);
  assert.equal(f.actions('remove').length, 0);

  await f.online();
  await until(() => !f.pending('A').length);
  assert.deepEqual(f.actions('remove').map(row => row.actor), ['A']);
  assert.equal(f.actions('delete').length, 1);
  assert.equal(disk.objects.size, 0);
});

test('V23 retained draft cannot be submitted after the identity generation changes',async()=>{
  const f=await create();
  let generation=1;
  f.ctx.TravelMateCloud.currentIdentityGeneration=()=>generation;
  f.pass.value='';
  await f.click(f.header);await choose(f);
  assert.equal(f.input.value,'selected');
  generation++;
  f.pass.value='synthetic-unlock';
  await f.form.emit('submit');await f.done();
  assert.equal(f.input.value,'');assert.equal(f.calls.reads,0);assert.equal(f.disk.objects.size,0);
});
test('V23 category survives a real input click and the native label bubbling path',async()=>{
  const f=await create();category(f);
  const drop=f.all['[data-vault-drop]'];
  f.input.click=()=>{
    for(const node of [f.input,drop])for(const handler of node.listeners.click)
      handler({target:f.input,preventDefault(){assert.fail('denied an authorized picker');}});
  };
  await f.click(f.category);await choose(f);
  assert.equal(f.disk.metadata[0].category,'flights');
  assert.equal(f.actions('upload').length,1);
});
for(const transition of ['switch','revoked','trip']){
  test('V23 '+transition+' after upload suspends readback and insert',async()=>{
    const gate=deferred();
    const f=await create({upload:async path=>{gate.entered=true;await gate.promise;return {data:{path}};}});
    await f.select();await until(()=>gate.entered);
    if(transition==='switch') f.q.switch('B');
    if(transition==='revoked')f.q.accessDenied=true;
    if(transition==='trip')f.ctx.location.search='?id=other';
    gate.resolve();await f.done();await pause();
    assert.equal(f.actions('download').length,0);assert.equal(f.actions('insert').length,0);
    assert.equal(intents(f.disk)[0].state,'pending');
    assert.doesNotMatch(f.status(),/נשמרו בהצלחה/);
  });
}
test('V23 verified ciphertext is read once before publishing; a deliberate lock remains in effect',async()=>{
  const gate=deferred();
  const f=await create({rotate:true,upload:async path=>{gate.entered=true;await gate.promise;return {data:{path}};}});
  await f.select();await until(()=>gate.entered);f.pass.value='';gate.resolve();await f.done();
  assert.equal(f.pass.value,'');
  assert.deepEqual(f.history.filter(x=>['upload','download','insert'].includes(x.action)).map(x=>[x.source,x.action]),
    [['verified','upload'],['verified','download'],['verified','insert']]);
  assert.equal(f.disk.metadata[0].storage_path,f.actions('download')[0].path);
  assert.equal(intents(f.disk)[0].state,'committed');
});

const fs34=require('node:fs'),vm34=require('node:vm');
function part34(text,before,after){
 const start=text.indexOf(before),finish=text.indexOf(after,start+before.length);
 assert.ok(start>=0 && finish>start,before);return text.slice(start,finish);
}
const flush34=()=>new Promise(r=>setImmediate(r));
const attempt34='0aa0aa00-abcd-4814-b123-123456789012';
function scene34(customize=()=>{}){
 const {win,doc,loc}=require('./runtime.cjs').mount('06');
 const create=doc.createElement;
 doc.createElement=tag=>{const n=create(tag);Object.defineProperty(n,'firstChild',{get:()=>n.children[0]||null});
  if(tag==='input'||tag==='select')n.value='';
  return n;};
 const trip={id:'T',ownerId:'A'},snap={tripId:'T',ownerId:'A',userId:'A',epoch:8};
 const signal=new AbortController(), active={screen:'34',screenController:new AbortController(),
  identity:{...snap,generation:0},status:doc.createElement('p'),main:doc.createElement('main')};
 const documents=doc.createElement('section'),filter=doc.createElement('button'),label=doc.createElement('span');
 filter.dataset.documentFilter='flight';label.textContent='טיסות';filter.append(label);documents.append(filter);
 const calls=[],ids=[];
 const supplied={signal:signal.signal,dispose:()=>signal.abort(),pick:async()=>new File(['A'],'A.pdf'),
  commit:async(file,metadata,id)=>{calls.push({file,metadata,id});ids.push(id);return {status:'COMMITTED',version:1,id};},
  list:async()=>ids.slice()};
 Object.assign(win,{TravelMateNext25Source:{snapshot:()=>snap},TravelMateTripStore:{getTrip:()=>trip},
   TravelMateDocuments:{groupForCategory:()=> 'flight'},crypto:{randomUUID:()=>attempt34},
   TravelMateVaultLocal:{openLocalFiles:async()=>supplied}});
 loc.search='?id=T&owner=A';
 doc.body.append(active.main,active.status);
 const env={AbortController,window:win,global:win,document:doc,documents,location:loc,active,generation:0,retired:false,URLSearchParams,
    close(){active.screenController.abort();env.active=null;},back(){active.screenController.abort();env.active=null;}};
 const field=name=>doc.querySelectorAll('[data-v40-field]').find(it=>it.dataset.v40Field===name);
 const cmd=name=>doc.querySelectorAll('button').find(it=>it.dataset.v40Command===name);
 const h={supplied,signal,trip,snap,win,env,loc,field,cmd,calls,ids,doc,active,text:()=>active.status.textContent,
   async fill(){cmd('file').click();await flush34();field('category').value='flight';field('note').value='הערה פרטית';
     field('documentPassword').value='demo-only-not-real';}, async save(){cmd('save').click();await flush34();}};
 customize(h);
 const src=fs34.readFileSync('assets/v121-vault-16-34-35.js','utf8');
 vm34.runInNewContext(part34(src,'  function el(tag,','  function back()')+
     part34(src,'  function card(cls)','  function overview(')+
     part34(src,'  function mountRelatedDocument(', '  function validateDemoSelection(')+
    part34(src,"  ['travelmate:trip-synced','travelmate:local-trips-updated']","  function dismissIndex()")+
    '\nrenderDocumentDraft();',env);
 return h;
}
async function draft34(customize){const h=scene34(customize);await flush34();await h.fill();return h;}
test('34 • disappearing file capability scrubs private metadata as well as password and selection',async()=>{
 const h=await draft34();assert.equal(h.field('name').value,'A.pdf');
 h.signal.abort();for(const key of ['name','note','documentPassword','category'])assert.equal(h.field(key).value,'',key);
 assert.ok(h.cmd('file').disabled&&h.cmd('save').disabled);
});
test('34 • pending commit freezes editable fields and rejects repeat submit until the exact local receipt',async()=>{
 const gate=deferred(),h=await draft34(h=>{const original=h.supplied.commit;
  h.supplied.commit=async(...args)=>{const response=await original(...args);await gate.promise;return response;};});
 await h.save();await h.save();assert.equal(h.calls.length,1);
 for(const key of ['name','note','documentPassword','category'])assert.ok(h.field(key).disabled,key);
 gate.resolve();await flush34();assert.match(h.text(),/נשמר מוצפן/);assert.equal(h.field('name').disabled,false);
 assert.equal(h.field('documentPassword').value,'');assert.ok(h.cmd('retrieve-local'));assert.equal(h.cmd('save').disabled,true);
});
for(const receipt of [null,{status:'COMMITTED',version:1,id:'other'},{status:'PENDING',version:1,id:attempt34},
 {status:'COMMITTED',version:2,id:attempt34}])test('34 • never acknowledge unbound local commit '+JSON.stringify(receipt),async()=>{
 const h=await draft34(x=>x.supplied.commit=async()=>receipt);await h.save();
 assert.doesNotMatch(h.text(),/נשמר מוצפן/);assert.equal(h.field('name').value,'A.pdf');
 assert.equal(h.field('documentPassword').value,'');assert.equal(h.cmd('save').disabled,false);
});
test('34 • late file chooser result cannot resurrect a private label after capability loss',async()=>{
 const gate=deferred(),h=scene34(x=>x.supplied.pick=()=>gate.promise);await flush34();h.cmd('file').click();h.signal.abort();
 gate.resolve(new File(['A'],'private.pdf'));await flush34();assert.equal(h.field('name').value,'');
 assert.ok(h.cmd('save').disabled);
});
test('34 • the first list arriving late cannot remove a newly verified document from the screen',async()=>{
 let count=0;const gate=deferred(),h=await draft34(x=>x.supplied.list=()=>++count===1?gate.promise:x.ids.slice());
 await h.save();assert.ok(h.cmd('retrieve-local'));gate.resolve([]);await flush34();assert.ok(h.cmd('retrieve-local'));
});
test('34 • an expired capability cannot re-enable selection even if delivered after cancellation',async()=>{
 const h=scene34(x=>x.signal.abort());await flush34();assert.equal(h.cmd('file').disabled,true);
 assert.equal(h.field('documentPassword').disabled,true);
});
test('34 • cancel during outstanding selection permits no later file mutation',async()=>{
 const gate=deferred(),h=scene34(x=>x.supplied.pick=()=>gate.promise);await flush34();h.cmd('file').click();
 h.cmd('cancel-draft').click();gate.resolve(new File(['cancel'],'cancelled.pdf'));await flush34();
 assert.equal(h.env.active,null);assert.ok(!h.field('name').value);assert.deepEqual(h.calls,[]);
});
test('34 • invalid password preserves corrections and asks for a fresh passphrase at the control',async()=>{
 const h=await draft34(x=>x.supplied.commit=async()=>{throw Object.assign(Error(),{code:'PASSWORD_INVALID'});});
 await h.save();assert.equal(h.field('name').value,'A.pdf');assert.equal(h.field('documentPassword').value,'');
 assert.equal(h.doc.activeElement===h.field('documentPassword'),true);assert.match(h.text(),/15/);
});

async function privateFiles34(disk) {
 const text=fs34.readFileSync('assets/document-vault.js','utf8');
 const scope={ownerId:'A',userId:'A',tripId:'T',epoch:5};
 const t={id:'T',ownerId:'A'},admitted={...scope};
 const controller=new AbortController(), location={search:'?id=T&owner=A'};
 const proof=btoa(JSON.stringify({sub:'A',session_id:'synthetic',exp:2000000000}));
 let now=1893456000000,period=2000000000,sub,deadline;
 const cloud={currentUserId:()=>'A',currentIdentityGeneration:()=>4,
   getPrivateStorageSession:async()=>({session:{user:{id:'A'},access_token:'synthetic.'+
     (period===2000000000?proof:btoa(JSON.stringify({sub:'A',session_id:'synthetic',exp:period})))+'.local'}}),
   onAuthChange:async fn=>{sub=fn;return {data:{subscription:{unsubscribe(){sub=null;}}}};}};
 const bus=new EventTarget();
 const storage={},watch=[];
 cloud.cacheChangeType=k=>['travelmate-trips-user:A','travelmate-trips'].includes(k)?'trips':'';
 const window={isSecureContext:true,indexedDB:{},localStorage:storage,addEventListener(n,handler,opts){
   if(n==='storage')watch.push(handler);else bus.addEventListener(n,handler,opts);
 },TravelMateCloud:cloud,
   TravelMateTripStore:{getTrip:()=>t},TravelMateNext25Source:{snapshot:()=>admitted}};
 const env={window,crypto:{subtle:{}},URLSearchParams,location,AbortSignal,AbortController,atob,
   Date:{now:()=>now},setTimeout:(fn,ms)=>{deadline=ms;return 1;},clearTimeout(){},localDocumentDatabase:async()=>null};
 vm34.runInNewContext(part34(text,'  function indexError(','  function indexPassword(')+
    part34(text,'  async function openLocalFiles(', '  window.TravelMateVaultLocal ='),env);
 if (disk) {
  // Keep the production framing/encryption/authorization code. Only the IndexedDB calls are in memory.
  Object.assign(env,{crypto:require('node:crypto').webcrypto,btoa,TextEncoder,File,Blob});
  vm34.runInNewContext(text.split('\n').filter(s=>/^\s*var (MAX_FILE_SIZE|PBKDF2_ITERATIONS|DOCUMENT_GROUPS) =/.test(s)).join('\n')+'\n'+
    part34(text,'  async function deriveKey(', '  function sanitizeFileName(')+
    part34(text,'  function indexPassword(', '  async function indexKey(')+
    part34(text,'  var LOCAL_DOCUMENT_FILES =','  function localDocumentDatabase(')+
    part34(text,'  function localDocumentFrame(', '  async function openLocalFiles('),env);
 }
 const files=await env.openLocalFiles({...scope,signal:controller.signal,passphrase:()=>disk?'synthetic private fixture':''},()=>true);
 assert.equal((await files.list()).length,0);
 if(disk){
  env.localDocumentDatabase=async()=>({close(){}});
  env.localDocumentTransaction=(_,mode,signal,run)=>new Promise((resolve,reject)=>{
   function request(result){
    const r={result,transaction:{abort:()=>reject(Error('aborted'))}};
    queueMicrotask(()=>{if(signal.aborted)r.transaction.abort();else r.onsuccess();});return r;
   }
   run({get:k=>request(disk.get(JSON.stringify(k))),add:(item,key)=>{
    const k=JSON.stringify(key);
    if(mode!=='readwrite'||disk.has(k))return reject(Error('unexpected insert'));
    disk.set(k,item);return request(key);
   }},resolve);
  });
 }
 return {files,t,admitted,location,cloud,bus,mirror(key,trusted=true){
   for(const fn of watch)fn({isTrusted:trusted,storageArea:storage,key,get newValue(){throw Error('payload must not be read');}});
 },get deadline(){return deadline},limit(exp){period=exp;},expire(exp){now=exp*1000;},notify(){
  sub('TOKEN_REFRESHED',{user:{id:'A'},access_token:'synthetic.'+
   btoa(JSON.stringify({sub:'A',session_id:'synthetic',exp:period}))+'.local'});
 }};
}
for (const [k,mutate] of Object.entries({
 'pending delete':f=>f.t.deletePending=true,'retired trip':f=>f.t.deleted=true,'wrong account':f=>f.t.ownerId='B',
 'composite id':f=>f.t.id=['T'],'ambiguous query':f=>f.location.search='?id=T&owner=A&id=U',
 'other owner route':f=>f.location.search='?id=T&owner=B','ambiguous identity':f=>f.admitted.userId=['A']
}))test('34 • the actual private file reader stops on '+k,async()=>{
 const f=await privateFiles34();try{mutate(f);await assert.rejects(f.files.list(),{code:'CONTEXT_CHANGED'});}
 finally{f.files.dispose();}
});
test('34 • shortening authorization in the same live session retires file access at its earlier expiry',async()=>{
 const f=await privateFiles34();
 try{
  f.limit(1893456001);f.notify();const wait=f.deadline;
  f.limit(2000000000);f.notify();f.expire(1893456001);
  assert.equal(wait,1000);assert.ok(f.deadline<=1000);
  await assert.rejects(f.files.list(),{code:'CONTEXT_CHANGED'});
 }finally{f.files.dispose();}
});

for(const [caseName,lose] of Object.entries({
 'trip becomes pending':x=>x.t.deletePending=true,
 'lost proof':x=>x.cloud.getPrivateStorageSession=async()=>null,
 'changed private session':x=>x.cloud.getPrivateStorageSession=async()=>({session:{user:{id:'A'},access_token:'synthetic.'+
   btoa(JSON.stringify({sub:'A',session_id:'another',exp:2000000000}))+'.local'}}),
 'new route':x=>x.location.search='?id=U&owner=A'
}))test('34 • retire local capability immediately on '+caseName,async()=>{
 const x=await privateFiles34();try{
   lose(x);await assert.rejects(x.files.list(),{code:'CONTEXT_CHANGED'});assert.equal(x.files.signal.aborted,true);
 }finally{x.files.dispose();}
});
test('34 • an earlier expiry discovered at the private read also limits subsequent reads',async()=>{
 const x=await privateFiles34();try{
  x.limit(1893456003);await x.files.list();assert.equal(x.deadline,3000);x.limit(2000000000);
  x.expire(1893456003);await assert.rejects(x.files.list(),{code:'CONTEXT_CHANGED'});
 }finally{x.files.dispose();}
});
test('34 • a late save response after access loss cannot clear a newer message or claim success',async()=>{
 const gate=deferred(),x=await draft34(h=>{h.supplied.commit=()=>gate.promise;});
 await x.save();x.signal.abort();const status=x.text();
 gate.resolve({status:'COMMITTED',version:1,id:attempt34});await flush34();
 assert.equal(x.text(),status);assert.doesNotMatch(x.text(),/נשמר מוצפן/);assert.equal(x.field('name').value,'');
});

for (const type of ['travelmate:trip-synced','travelmate:local-trips-updated']){
 test('34 • projection loss clears even an idle draft with no subsequent user action • '+type,async()=>{
  const x=await draft34();x.win.dispatchEvent({type});assert.equal(x.field('name').value,'A.pdf');
  x.trip.deletePending=true;x.win.dispatchEvent({type});
  assert.equal(x.active.screenController.signal.aborted,true);
  for (const name of ['name','note','documentPassword'])assert.equal(x.field(name).value,'');
 });
 test('34 • the actual shared file capability is invalidated on pending deletion • '+type,async()=>{
  const x=await privateFiles34();try{
   x.bus.dispatchEvent(new Event(type));assert.equal(x.files.signal.aborted,false);
   x.t.deletePending=true;x.bus.dispatchEvent(new Event(type));assert.equal(x.files.signal.aborted,true);
  }finally{x.files.dispose();}
 });
}

test('34 • actual encrypted local file commit reopens exact bytes, accepts only identical replay and isolates trip',async()=>{
 const disk=new Map(),x=await privateFiles34(disk);
 const make=text=>new File([text],'Hotel.pdf',{type:'application/pdf'});
 const fields={category:'lodging',name:'מלון',note:'טיול'};
 try {
  const r=await x.files.commit(make('trip-one'),fields,attempt34);
  assert.deepEqual({...r},{id:attempt34,version:1,status:'COMMITTED',replay:false});
  assert.equal((await x.files.commit(make('trip-one'),fields,attempt34)).replay,true);
  await assert.rejects(x.files.commit(make('trip-two'),fields,attempt34),{code:'DOCUMENT_CONFLICT'});
  assert.deepEqual([...disk.keys()],[JSON.stringify(['A','T',attempt34])]);
  const row=[...disk.values()][0];assert.equal(row.filename,undefined);assert.ok(row.digest);
  const seen=await x.files.retrieve(attempt34);assert.equal(seen.filename,'מלון.pdf');assert.equal(await seen.blob.text(),'trip-one');
  x.admitted.tripId='U';await assert.rejects(x.files.retrieve(attempt34),{code:'CONTEXT_CHANGED'});
 }finally{x.files.dispose();}
});

for (const key of ['travelmate-trips-user:A','travelmate-trips',null])
 test('34 • native cache notification rechecks the live trip without trusting the storage payload '+key,async()=>{
  const x=await privateFiles34();
  try{
   x.mirror(key);assert.equal(x.files.signal.aborted,false);
   x.t.deletePending=true;x.mirror(key,false);x.mirror('travelmate-trips-user:B');
   assert.equal(x.files.signal.aborted,false);
   x.mirror(key);assert.equal(x.files.signal.aborted,true);
  }finally{x.files.dispose();}
 });
for(const delayed of [false,true])test('34 • related document conceals the linked state on retirement • delayed='+delayed,async()=>{
 const x=scene34(),slot=x.doc.createElement('section'),gate=deferred();
 x.doc.body.append(slot);
 x.supplied.relationStatus=async()=>{if(delayed)await gate.promise;return 'LINK_RECORDED';};
 const remove=x.env.mountRelatedDocument(slot,{ownerId:'A',tripId:'T',kind:'lodging',itemId:'l',current:()=>true,back(){}});
 await flush34();const retrieve=slot.querySelectorAll('button').find(e=>e.dataset.v40Related==='retrieve');
 if(!delayed)assert.equal(retrieve.hidden,false);
 x.signal.abort();gate.resolve();await flush34();
 assert.equal(retrieve.hidden,true);assert.equal(retrieve.disabled,true);
 assert.ok(slot.querySelector('p').textContent.includes('אינה זמינה'));
 remove();
});
