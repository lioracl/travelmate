'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const path=require('node:path');
const vm=require('node:vm');
const {runtime,read,ledger,trip,copy,pause}=require('../tm22/runtime.cjs');
const cold=require.resolve('../tm21-cold-archive.test.js');
const coldSource=read('tests/tm21-cold-archive.test.js');
const {ownedArchive,row,flush,Element}=vm.runInNewContext(coldSource.slice(0,coldSource.indexOf("test('owner lease"))+
 '\n({ownedArchive,row,flush,Element})',{require:createRequire(cold),__dirname:path.dirname(cold),Event,EventTarget,console,URL,URLSearchParams,setImmediate});
function seeded(extra={}){
  const entry=row('A');
  entry.aiNotes.push({id:'ambiguous',question:'PRIVATE',answer:'wrong record',...extra});
  return entry;
}
async function archive(entry){
  const h=ownedArchive({rows:[entry]});
  await h.load('documents');
  return h;
}
function history(h,initial){
  const source=read('assets/v121-mate-14.js');
  const until=source.indexOf("  if (document.body.dataset.screenId === '06')");
  assert.ok(until>0);
  let focus;
  class Node extends Element{
    constructor(tag){super();this.tagName=tag.toUpperCase();}
    append(...nodes){for(const node of nodes)this.appendChild(node);}
    replaceChildren(){for(const node of this.all())node.isConnected=false;this.children=[];}
    all(){return this.children.flatMap(child=>[child,...child.all()]);}
    contains(node){return this.all().includes(node);}
    querySelectorAll(s){
      if(s==='details[data-m62-note]')return this.all().filter(c=>c.tagName==='DETAILS'&&c.dataset.m62Note);
      if(s==='[data-m62-action]')return this.all().filter(c=>c.dataset.m62Action);
      throw Error(s);
    }
    querySelector(s){return this.all().find(c=>c.tagName===s.toUpperCase())||null;}
    getClientRects(){return [{}];}
    focus(){focus=this;}
  }
  const scope={tripId:'travel',ownerId:'A',userId:'A'},controller=new AbortController();
  const doc=Object.assign(new EventTarget(),{createElement:tag=>new Node(tag)});
  Object.defineProperty(doc,'activeElement',{get:()=>focus});
  h.win.TravelMateVault40={context:()=>scope,same:(a,b)=>a===b};
  const api=vm.runInNewContext(source.slice(0,until)+'\n return {buildSavedHistory,savedTrip};})();',
    {window:h.win,document:doc,console,URL,URLSearchParams,navigator:{onLine:false,clipboard:h.clipboard={writeText:async text=>{h.copies.push(text);}}},atob,clearTimeout(){},setTimeout:()=>0});
  const view=api.buildSavedHistory(initial,'back',()=>{},()=>{},()=>true,controller.signal,scope);
  return {root:view.root,refresh:view.refreshNotes,read:()=>api.savedTrip(scope),stop:()=>controller.abort(),
    text:()=>view.root.all().map(n=>n.textContent).join(' '),focus:()=>focus};
}

for(const [kind,fields] of Object.entries({actor:{ownerId:'B'},trip:{tripId:'elsewhere'},shape:{tripId:['travel']},deleted:{deleted:true},archived:{deleted_at:'t'},pending:{deletePending:true}})){
  test('16 | '+kind+' note stays out of the Documents projection and clipboard',async()=>{
    const h=await archive(seeded(fields)),a=h.archive();
    assert.match(a.innerHTML,/A-note/);
    assert.doesNotMatch(a.innerHTML,/PRIVATE/);
    await h.click(a.onclick,'ambiguous','copy');
    await h.click(a.onclick,'ambiguous','delete');
    assert.equal(h.copies.length+h.writes.length,0);
  });
  test('14 to 62 | '+kind+' note is excluded even with an active owner lease',async()=>{
    const entry=seeded(fields),h=await archive(entry),view=history(h,entry);
    try{assert.match(view.text(),/A-note/);assert.doesNotMatch(view.text(),/PRIVATE/);}finally{view.stop();}
  });
}
for(const malformed of [true,false]){
  test('16/62 | ambiguous note id cannot authorize another answer, hidden duplicate '+malformed,async()=>{
    const entry=seeded();
    entry.aiNotes.push(malformed?{id:'ambiguous'}:{id:'ambiguous',question:'other',answer:'different'});
    const h=await archive(entry),a=h.archive(),view=history(h,entry);
    try{
      await h.click(a.onclick,'ambiguous','copy');await h.click(a.onclick,'ambiguous','delete');
      assert.equal(h.copies.length+h.writes.length,0);assert.deepEqual(structuredClone(h.all()[0].aiNotes),structuredClone(entry.aiNotes));
      assert.doesNotMatch(a.innerHTML,/PRIVATE/);assert.doesNotMatch(view.text(),/PRIVATE/);
      assert.match(view.text(),/A-note/);
    }finally{view.stop();}
  });
}
for(const action of ['copy','delete']){
  test('16 | duplicate introduced after paint cannot '+action+' even with the original row present',async()=>{
    const entry=row('A'),h=await archive(entry),handler=h.archive().onclick;
    entry.aiNotes.push({id:'A-note',question:'later',answer:'second'});
    h.replace([entry],false);
    await h.click(handler,'A-note',action);
    assert.equal(h.copies.length+h.writes.length,0);assert.equal(h.all()[0].aiNotes.length,2);
  });
}
test('16 | duplicate arriving at the write boundary prevents a stale delete',async()=>{
  const h=await archive(row('A')),service=h.win.TravelMateCloud,original=service.editTripFields;
  service.editTripFields=(...args)=>{
    const changed=row('A');changed.aiNotes.push({id:'A-note'});
    h.replace([changed],false);return original(...args);
  };
  await h.click(h.archive().onclick,'A-note','delete');
  assert.equal(h.writes.length,0);assert.equal(h.all()[0].aiNotes.length,2);
});
test('16/62 | deleted trip no longer confers either projection or a clipboard permission',async()=>{
  const h=await archive(row('A')),entry={...row('A'),deleted:true};
  h.replace([entry],false);
  await h.click(h.archive().onclick,'A-note','copy');assert.equal(h.copies.length,0);
  const view=history(h,entry);try{assert.equal(view.read(),null);assert.doesNotMatch(view.text(),/A-note/);}finally{view.stop();}
});
test('16/62 | an unambiguous note can be copied and removed without losing unrelated rows and fields',async()=>{
  const entry=seeded({ownerId:'A',tripId:'travel'}),h=await archive(entry),view=history(h,entry);
  try{
    assert.match(view.text(),/PRIVATE/);
    const handler=h.archive().onclick;
    await h.click(handler,'ambiguous','copy');
    assert.equal(h.copies[0],'PRIVATE\n\nwrong record');
    await h.click(handler,'ambiguous','delete');
    assert.equal(h.writes.length,1);assert.deepEqual(h.all()[0],row('A'));
    view.refresh(h.all()[0]);assert.doesNotMatch(view.text(),/PRIVATE/);assert.match(view.text(),/A-note/);
  }finally{view.stop();}
});

async function noteWriter(t,aiNotes=[]){
  const c=await runtime(t,ledger([trip('one','A',{aiNotes})]));
  await c.cloud.getTrip('one','A');
  const {cloud,store}=c,lease=cloud.currentSessionLease();
  const append=(metadata={})=>cloud.appendOwnedMateAnswer(store.getRouteTrip('one','A'),
    {id:'new',question:'שאלה',answer:'תשובה',responseId:'test',...metadata},
    'A',lease.generation,lease.lineage,()=>true);
  return {...c,append};
}
for(const [k,meta] of Object.entries({owner:{ownerId:'B'},trip:{tripId:'two'},deleted:{deletedAt:'gone'},malformed:{tripId:['one']}})){
  test('14 | reject '+k+' metadata at actual owned note attachment',async t=>{
    const c=await noteWriter(t),before=c.disk();
    await assert.rejects(c.append(meta),/INVALID_MATE_ANSWER/);
    assert.deepEqual(c.disk(),before);assert.equal(c.server.writes.length,0);
  });
}
test('14 | repeated attachment cannot produce a second stored answer',async t=>{
  const c=await noteWriter(t);
  assert.equal(await c.append({tripId:'one',ownerId:'A'}),true);
  assert.equal(await c.append(),false);
  assert.equal(c.disk().aiNotes.length,1);assert.equal(c.disk().aiNotes[0].answer,'תשובה');
  assert.deepEqual(c.disk(),c.backup());assert.equal(c.disk().activities[0].note,'before');
});
test('14 | a draft association cannot override a generated note id or its approved text',async()=>{
  const h=await archive(row('A')),target=row('A'),a=h.win.TravelMateNavo;
  assert.equal(a.appendNote(target,'Q','A',{id:'A-note',question:'unexpected',answer:'other',responseId:'x',tripId:null}),true);
  assert.equal(target.aiNotes.length,2);assert.notEqual(target.aiNotes[0].id,'A-note');
  assert.equal(target.aiNotes[0].question,'Q');assert.equal(target.aiNotes[0].answer,'A');
  assert.equal(a.appendNote(target,'Q','A',{responseId:'x'}),false);
});
test('14 | malformed history cannot be overwritten by local attachment',async()=>{
  const h=await archive(row('A')),target={...row('A'),aiNotes:{history:'retained'}},a=h.win.TravelMateNavo;
  const original=structuredClone(target);
  assert.equal(a.appendNote(target,'Q','A',{tripId:'travel'}),false);
  assert.deepEqual(structuredClone(target),original);
});
test('14 | a batch of two different answers in the same clock tick has two distinct identities',async()=>{
  const text=read('assets/ai-assistant.js');
  const start=text.indexOf('  function appendAiNote('),end=text.indexOf('  function saveTripAnswer(',start);
  const h=await archive(row('A'));
  const append=vm.runInNewContext(text.slice(start,end)+'\nappendAiNote',{window:h.win,Date:class extends Date{static now(){return 1700000000000}}});
  const draft=row('A');
  assert.equal(append(draft,'Q1','A1'),true);assert.equal(append(draft,'Q2','A2'),true);
  assert.equal(new Set(draft.aiNotes.map(n=>n.id)).size,3);
});

const requestFile=require.resolve('../tm22/mate-request.test.cjs');
const requestSource=read('tests/tm22/mate-request.test.cjs');
const fixture=vm.runInNewContext(requestSource.slice(0,requestSource.indexOf('for(const code of'))+
 '\nsetup',{require:createRequire(requestFile),URL,URLSearchParams});
for(const value of [undefined,null,'never',true]){
  test('14 | invalid expiry '+String(value)+' cannot authorize an assistant request',async t=>{
    const c=await fixture(t);
    c.state.session.expires_at=value;
    c.mock.invoke=async()=>({data:{answer:'untrusted'}});
    await assert.rejects(c.request(),/AI_REQUEST_STALE|NAVO_AUTH_REQUIRED|AUTH_CONTEXT_CHANGED/);
    assert.equal(c.calls.length,0);
  });
}
for(const kind of ['same actor different session','expired during error read','changed service','round trip','page hidden']){
  test('14 | late diagnostic after '+kind+' must be discarded',async t=>{
    const c=await fixture(t),gate=pause();
    const error={context:{clone:()=>({json:async()=>{await gate.wait();return {error:'INVALID_JWT'};}})}};
    c.mock.invoke=async()=>({error});
    const result=c.request();await gate.started;
    if(kind==='same actor different session')await c.switchTo('A','SIGNED_IN',3600,'other');
    if(kind==='expired during error read')await c.switchTo('A','TOKEN_REFRESHED',-10,'first');
    if(kind==='changed service')c.win.TravelMateCloud={...c.cloud};
    if(kind==='round trip'){
      for(const route of ['?id=other','']){
        c.win.location.search=route;c.win.dispatchEvent(new c.win.CustomEvent('popstate'));
      }
    }
    if(kind==='page hidden')c.win.dispatchEvent(new c.win.CustomEvent('pagehide'));
    gate.resume();
    await assert.rejects(result,/AI_REQUEST_STALE/);
    assert.equal(error.travelMateCode,undefined);assert.equal(c.calls.length,1);
    assert.equal(c.server.writes.length,0);
  });
}
test('14 | a provider rejection after same-actor sign-in cannot publish the previous operation error',async t=>{
  const c=await fixture(t),gate=pause();
  c.mock.invoke=async()=>{await gate.wait();throw Error('provider offline');};
  const reply=c.request();await gate.started;await c.switchTo('A','SIGNED_IN',3600,'replacement');gate.resume();
  await assert.rejects(reply,/AI_REQUEST_STALE/);
});
test('14 | protected document, location and credential metadata do not leave a general suggestion request',async t=>{
  const c=await fixture(t);
  c.mock.invoke=async()=>({data:{answer:'ok'}});
  const result=await c.request({destination:'Tokyo',day:{category:'museum',documents:[{title:'TEST-PRIVATE'}],
    gps:{lat:32,lon:35},vaultKey:'TEST-PRIVATE',password:'TEST-PRIVATE',receiptPath:'TEST-PRIVATE',
    aiNotes:[{question:'TEST-PRIVATE'}],expenseNote:'TEST-PRIVATE',latitude:1,longitude:2,
    session:{id:'TEST-PRIVATE'},access_token:'TEST-PRIVATE'}});
  assert.equal(result.answer,'ok');
  assert.deepEqual(c.calls[0].args.body.context,{destination:'Tokyo',day:{category:'museum'}});
});

function localSuggestion(mode){
  const route={search:'?id=one&owner=A&view=plan'},events=[],navigation=[];
  const item=trip('one','A',{activities:[{id:'museum',time:'11:30'}]});
  const state={lifecycleGeneration:1,open:true};
  let rows=[item],epoch=7,actor='A',expiry=Date.now()+60000;
  if(mode==='ambiguous')rows.push(copy(item));
  if(mode==='foreign')rows=[trip('one','B')];
  if(mode==='retired')item.deleted=true;
  if(mode==='alias')route.search+='&owner=B';
  if(mode==='shared')route.search='?id=one&owner=B&view=plan';
  if(mode==='invite')route.search+='&invite=x';
  if(mode==='firstForeign')rows.unshift(trip('one','B'));
  const panel={dataset:{nearbyInitialized:'true'},dispatchEvent:e=>events.push(e.detail)};
  const cloud={currentUserId:()=>actor,currentIdentityGeneration:()=>epoch,
    currentSessionLease:()=>expiry>Date.now()?{lineage:'own',actor,generation:epoch,expiresAt:expiry}:null};
  const store={getRouteTrip(id,owner){const hits=rows.filter(t=>t.id===id&&(!owner||owner===t.ownerId));return hits.length===1?copy(hits[0]):null;}};
  const win={TravelMateCloud:cloud,TravelMateTripStore:store,TravelMateNearby:{},
    TravelMateFeatures:{load:async name=>{
      assert.equal(name,'places');
      if(mode==='switch')actor='B';
      if(mode==='aba')epoch+=2;
      if(mode==='closed')env.mateOpenToken++;
      if(mode==='late')expiry=0;
      if(mode==='route')route.search='?id=other&owner=A';
      if(mode==='removed')rows=[];
      return true;
    }},
    TravelMateNavigation:{open(view){
      navigation.push(view);route.search='?id=one&owner=A&view=places';
      env.notesRouteEpoch++;env.mateOpenToken++;state.open=false;
      if(mode==='post-switch')actor='B';
      if(mode==='post-trip')route.search='?id=other&owner=A&view=places';
      if(mode==='fresh')item.activities[0].time='09:00';
    }}};
  const env={state,location:route,mateOpenToken:3,notesRouteEpoch:1,notesPageHidden:false,window:win,
    URLSearchParams,Date,readTrips:()=>rows,currentTripId:()=>new URLSearchParams(route.search).get('id'),
    currentAuthUserId:()=>actor,activeCloud:()=>win.TravelMateCloud,
    CustomEvent:class{constructor(name,init){assert.equal(name,'travelmate:contextual-nearby');this.detail=init.detail;}},
    document:{body:{dataset:{tripView:'places'}},querySelector(){if(mode==='after-panel')epoch++;return panel;}}};
  vm.runInNewContext(read('assets/trip-context.js'),env);
  const text=read('assets/ai-assistant.js');
  vm.runInNewContext(text.slice(text.indexOf('  function contextualNearbyIntent('),text.indexOf('  async function sendMessage(')),env);
  return {events,navigation,env};
}
for(const mode of ['switch','aba','closed','late','route','removed','post-switch','post-trip','after-panel','retired',
    'ambiguous','foreign','shared','invite','alias','fresh','firstForeign','valid']){
  test('14 → 55 | only the live owned trip can initiate nearby guidance, '+mode,async()=>{
    const {events,navigation,env}=localSuggestion(mode);
    assert.equal(env.contextualNearbyIntent('What is the weather tomorrow?'),null);
    const action=env.contextualNearbyIntent('I have 45 minutes free, what can I do near me?');
    assert.ok(action,'an explicit local request cannot fall through to the provider');
    const valid=['valid','fresh','firstForeign'].includes(mode);
    try{await env.openContextualNearby(action);}catch(error){assert.equal(valid,false);assert.match(error.message,/NEARBY_NOT_READY|AI_REQUEST_STALE/);}
    if(!valid){
      assert.equal(events.length,0);
      if(!['post-trip','post-switch','after-panel'].includes(mode))assert.equal(navigation.length,0);
      return;
    }
    assert.deepEqual(navigation,['places']);
    assert.equal(events.length,1);assert.equal(events[0].trip.ownerId,'A');assert.equal(events[0].availableMinutes,45);
    assert.equal(events[0].trip.activities[0].time,mode==='fresh'?'09:00':'11:30');
  });
}

async function visibleHistory(){
  const entry=row('A'),h=await archive(entry),cloud=h.win.TravelMateCloud;
  const until=Math.floor(Date.now()/1000)+3600;
  const subject=Buffer.from(JSON.stringify({sub:'A',session_id:'fixture',exp:until})).toString('base64url');
  cloud.getSession=async()=>({user:{id:'A'},expires_at:until,access_token:'fixture.'+subject+'.synthetic'});
  cloud.onAuthChange=async()=>({data:{subscription:{unsubscribe(){}}}});
  const view=history(h,entry);
  await flush();
  function find(k){return view.root.all().find(n=>n.dataset.m62Action===k);}
  async function click(k){const target=find(k);assert.ok(target,k);target.dispatchEvent(new Event('click'));await flush();}
  return {h,entry,cloud,view,click,find};
}
test('62 | copy, arm, cancel and confirm use explicit actions with keyboard focus restored',async()=>{
  const {h,view,click,find}=await visibleHistory();
  try{
    await click('copy');assert.match(h.copies[0],/^A-note\n\n/);
    await click('delete');assert.equal(h.writes.length,0);assert.equal(view.focus(),find('confirm-delete'));
    await click('cancel-delete');assert.equal(view.focus(),find('delete'));assert.equal(h.writes.length,0);
    await click('delete');await click('confirm-delete');
    assert.equal(h.writes.length,1);assert.equal(h.all()[0].aiNotes.length,0);
    assert.doesNotMatch(view.text(),/A-note/);
  }finally{view.stop();}
});
for (const action of ['confirm-delete','copy'])for(const replacement of ['ambiguous','withdrawn','retired','foreign']){
  test('62 | '+action+' while session read is in flight sees '+replacement+' and stops',async()=>{
    const {entry,h,cloud,view,find,click}=await visibleHistory();
    try{
      if(action==='confirm-delete')await click('delete');
      const gate=pause(),get=cloud.getSession;
      cloud.getSession=async()=>{await gate.wait();return get();};
      find(action).dispatchEvent(new Event('click'));await gate.started;
      if(replacement==='withdrawn')h.retire();
      else{
        if(replacement==='foreign')entry.aiNotes[0].tripId='two';
        if(replacement==='ambiguous')entry.aiNotes.push({id:'A-note'});
        if(replacement==='retired')entry.deleted=true;
        h.replace([entry],false);
      }
      gate.resume();await flush();assert.equal(h.writes.length+h.copies.length,0);
    }finally{view.stop();}
  });
}

async function activeMate(t,extra={},route='?id=one&owner=A'){
  const c=await runtime(t,ledger([trip('one','A',extra)])),calls=[],reply={send:async()=>({data:{answer:'ready'}})};
  await c.cloud.getTrip('one','A');
  c.sdk.functions={invoke:async(_,args)=>{calls.push(copy(args.body));return reply.send();}};
  const {win}=c;
  Object.assign(win,{URLSearchParams,location:{search:route,pathname:'/trip/custom/',href:'https://fixture.invalid/'+route},
    document:{documentElement:{lang:'he'},body:{classList:{contains:()=>false},dataset:{}},querySelector:()=>null,getElementById:()=>null,addEventListener(){}},
    __travelMateArchiveOnlyLoad:true});
  c.load('assets/ai-assistant.js');
  return {...c,calls,reply,send:ctx=>win.TravelMateNavo.request([{role:'user',content:'תכנן לי יום'}],ctx)};
}
for(const [k,context] of Object.entries({
 'missing selection':{contextMode:'EXISTING_TRIP',destination:'unrelated'},
 'other trip':{contextMode:'EXISTING_TRIP',tripId:'two'},
 'other account':{contextMode:'EXISTING_TRIP',tripId:'one',ownerId:'B'},
 'contradiction':{contextMode:'EXISTING_TRIP',id:'one',tripId:'two'}})){
  test('14 | private trip suggestion refuses '+k+' before calling the model',async t=>{
    const c=await activeMate(t);await assert.rejects(c.send(context),/AI_REQUEST_STALE/);assert.equal(c.calls.length,0);
  });
}
test('14 | canonical owner alone receives an answer for the selected trip',async t=>{
  const c=await activeMate(t);const answer=await c.send({contextMode:'EXISTING_TRIP',tripId:'one',destination:'Tokyo'});
  assert.equal(answer.answer,'ready');assert.equal(c.calls[0].context.destination,'Tokyo');
});
test('14 | a replaced trip with no live row loses the in-flight answer',async t=>{
  const c=await activeMate(t),gate=pause();
  c.reply.send=async()=>{await gate.wait();return {data:{answer:'stale'}};};
  const p=c.send({contextMode:'EXISTING_TRIP',tripId:'one'});await gate.started;
  c.storage.set('travelmate-trips','[]');c.storage.set('travelmate-trips-user:A','[]');
  gate.resume();await assert.rejects(p,/AI_REQUEST_STALE/);
});
test('14 | retired, missing and cross-trip children never enter the actual context projection',async t=>{
  const noisy=[{title:'FOREIGN',name:'FOREIGN',tripId:'different'},{title:'OTHER',name:'OTHER',ownerId:'B'},{title:'RETIRED',name:'RETIRED',deleted:true}];
  const c=await activeMate(t,{activities:[...noisy,{title:'OK',ownerId:'A'}],savedPlaces:[...noisy,{name:'OK',tripId:'one'}]});
  await c.send();assert.deepEqual(c.calls[0].context.activities.map(v=>v.title),['OK']);
  assert.deepEqual(c.calls[0].context.savedPlaces.map(v=>v.name),['OK']);
});
test('14 | partial collections do not prevent opening MATE',async t=>{
  const c=await activeMate(t,{activities:[null,{title:'OK'}],savedPlaces:[null,{name:'OK'}]});
  await c.send();assert.equal(c.calls[0].context.activities[0].title,'OK');
});

function setProjection(c,project){
  c.win.TravelMateNext25Source={ownerBudgetCurrent:()=>true};
  c.win.TravelMateBudgetRead={context:()=>({shared:false,tripId:'one',trip:project})};
}
test('14 | current scoped summary includes legitimate zero, excludes foreign, retired and malformed rows, caps currencies',async t=>{
  const c=await activeMate(t);
  const project=trip('one','A',{budget:0,budgetUnlimited:false,expenses:[
    {category:'other',amount:99,currency:'EUR',tripId:'two'},{category:'deleted',amount:80,currency:'EUR',deletedAt:'2026'},
    {category:'other',amount:50,currency:'EUR',ownerId:'B'},null,
    {category:'food',amount:5,currency:'EUR',notes:'private',merchant:'private',receiptPath:'private'},
    ...['USD','GBP','CAD','AUD','JPY','CHF','DKK','SEK','NOK'].map(currency=>({category:'food',currency,amount:1}))]});
  setProjection(c,project);
  await c.send({contextMode:'EXISTING_TRIP',tripId:'one',budget:0});
  const body=c.calls[0].context;
  assert.equal(body.budget,0);assert.equal(body.budgetUnlimited,false);
  assert.equal(body.expenseSummary.count,10);assert.equal(body.expenseSummary.totals.length,8);
  assert.deepEqual(body.expenseSummary.totals[0],{currency:'EUR',amount:5});
  assert.deepEqual(body.expenseSummary.categories,[{category:'food',count:10}]);
  assert.doesNotMatch(JSON.stringify(body),/private|other|deleted/);
});
for(const [what,delta] of [['alternate id',{id:'two'}],['deletion',{deletePending:true}],['retirement',{deleted_at:'2026'}]]){
  test('14 | '+what+' cannot substitute another owner projection under the correct selected trip id',async t=>{
    const c=await activeMate(t);
    setProjection(c,trip('one','A',delta));
    await assert.rejects(c.send({contextMode:'EXISTING_TRIP',tripId:'one',budget:50}),/AI_REQUEST_STALE/);
    assert.equal(c.calls.length,0);
  });
}

const intelligenceFile=require.resolve('../tm22/intelligence-route.test.cjs');
const intelligenceSource=read('tests/tm22/intelligence-route.test.cjs');
const canonicalPanel=vm.runInNewContext(intelligenceSource.slice(0,intelligenceSource.indexOf("test('I01"))+
 '\npanel',{require:createRequire(intelligenceFile),setImmediate,URLSearchParams,URL});
async function realRecommendation(t,extra){
  const p=await canonicalPanel(t);
  for(const key of ['travelmate-trips','travelmate-trips-user:A']){
    const data=JSON.parse(p.storage.get(key));
    Object.assign(data.find(v=>v.id==='one'),copy(extra),{budgetSpecified:false});
    p.storage.set(key,JSON.stringify(data));
  }
  await p.open();
  assert.ok(p.calls.length>0);
  const {prompts,context}=p.calls.at(-1);
  const c=await activeMate(t,{...extra,budgetSpecified:false});
  c.win.TravelMateTripIntelligence=p.win.TravelMateTripIntelligence;
  return {c,context,prompts,send:()=>c.win.TravelMateNavo.request(prompts,context)};
}
for(const [k,extra] of [
  ['activity',{activities:[{title:'PRIVATE',ownerId:'B'}]}],
  ['place',{savedPlaces:[{name:'PRIVATE',tripId:'elsewhere'}]}],
  ['hotel',{savedPlaces:[{category:'hotel',name:'PRIVATE',deletedAt:'2026'}]}]
]){
  test('14 | real recommendation prompt cannot deliver mixed ownership from '+k,async t=>{
    const {c,context,prompts,send}=await realRecommendation(t,extra);
    assert.match(JSON.stringify(context),/PRIVATE/);
    assert.match(JSON.stringify(prompts),/PRIVATE/);
    await assert.rejects(send(),/AI_REQUEST_STALE/);assert.equal(c.calls.length,0);
  });
}
test('14 | a genuine current recommendation keeps the intended activity, lodging and answer',async t=>{
  const {c,send}=await realRecommendation(t,{savedPlaces:[{name:'Hotel Moon',category:'hotel'}]});
  const result=await send();
  assert.equal(result.answer,'ready');
  assert.equal(c.calls.length,1);
  assert.match(JSON.stringify(c.calls[0].messages),/Hotel Moon/);
  assert.equal(c.calls[0].context.itineraryContext[0].title,'Park');
});
test('14 | private itinerary facts cannot be substituted after the source prompt was built',async t=>{
  const {c,send}=await realRecommendation(t,{activities:[{title:'old city'}]});
  for(const key of ['travelmate-trips','travelmate-trips-user:A']){
    const data=JSON.parse(c.storage.get(key));
    data.find(v=>v.id==='one').activities[0].title='current city';
    c.storage.set(key,JSON.stringify(data));
  }
  await assert.rejects(send(),/AI_REQUEST_STALE/);assert.equal(c.calls.length,0);
});

function chatUI(){
  const src=read('assets/ai-assistant.js');
  const callbacks=[],messages=[],logs=[],status=[];
  const {wait,started,resume}=pause(),service={currentIdentityGeneration:()=>3,getClient:async()=>({})};
  const state={busy:false,open:true,lifecycleGeneration:1,messages:[]};
  const location={search:'?id=one'},input={value:'trip',focus:()=>callbacks.push('focus')};
  const env={window:{},document:{activeElement:input},location,ui:{input},state,notesPageHidden:false,notesRouteEpoch:1,mateOpenToken:1,
    trimText:s=>s,escapeText:s=>s,storageKey:'own',conversationStorageKey:()=>'own',activeCloud:()=>service,currentAuthUserId:()=>'A',
    getSession:async()=>({user:{id:'A'}}),contextualNearbyIntent:()=>null,requestAnimationFrame:fn=>fn(),
    setOpen(){},persistMessages(){},autoGrow(){},setStatus:msg=>status.push(msg),friendlyError:e=>e.message,
    typingRow:()=>({remove:()=>callbacks.push('remove')}),setBusy:v=>state.busy=v,addMessage:(role,body)=>messages.push([role,body]),
    console:{error:(...args)=>logs.push(args)},invokeAssistant:async()=>{await wait();throw Error('AI_REQUEST_STALE')}};
  vm.runInNewContext(src.slice(src.indexOf('  function requestIsCurrent('),src.indexOf('  async function getSession()'))+
    src.slice(src.indexOf('  async function sendMessage('),src.indexOf('  function autoGrow(')),env);
  return {env,status,callbacks,messages,logs,started,resume};
}
for(const cause of ['token','hidden','closed','other control']){
  test('14 | stale message completion neither paints an offline error nor steals focus after '+cause,async()=>{
    const h=chatUI(),result=h.env.sendMessage();await h.started;
    if(cause==='hidden')h.env.notesPageHidden=true;
    if(cause==='closed'){h.env.state.open=false;h.env.mateOpenToken++;}
    if(cause==='other control')h.env.document.activeElement={};
    h.resume();await result;
    assert.equal(h.env.state.busy,false);assert.deepEqual(h.messages,[['user','trip']]);
    assert.equal(h.callbacks.filter(v=>v==='remove').length,1);assert.deepEqual(h.logs,[]);
    assert.ok(!h.status.some(s=>s.includes('אינו זמין')));
    if(cause!=='token')assert.ok(!h.callbacks.includes('focus'));
    if(cause==='token')assert.doesNotMatch(h.status.at(-1),/חושב/);
  });
}

for(const result of ['completed','retired','other destination']){
  test('14 → 55 | an already initialized panel waits for the real router popstate, '+result,async()=>{
    const {env,events}=localSuggestion('valid'),nav=read('assets/navigation-memory.js');
    function fn(name,after){
      const a=nav.indexOf('  function '+name+'('),b=nav.indexOf(after,a);
      assert.ok(a>0&&b>a);return nav.slice(a,b);
    }
    let back=0;
    const overlays=new Map([['ai',true]]),route=env.location;
    const router={collectOverlays(){},overlays,activeView:'plan',dismissOverlays(){overlays.clear();env.state.open=false;env.mateOpenToken++;},
      syncDockSelection(){},reconcileNotificationEntry:()=>false,ownsToolsParent:()=>false,notificationLayer:null,
      dismissing:false,closingEntry:false,queuedView:null,overlayDetail:null,
      sectionState:view=>({view}),viewUrl:view=>'?id=one&owner=A&view='+view,
      history:{state:{travelMateOverlay:'ai'},back:()=>{back++;},replaceState(state,_,url){this.state=state;route.search=url;}},
      showView(view){env.notesRouteEpoch++;env.document.body.dataset.tripView=view;}};
    vm.runInNewContext(fn('syncEntry','  function pushOverlay(')+fn('navigate','  // Adapters call')+
      fn('handlePopState','  window.TravelMateHistory ='),router);
    env.window.TravelMateNavigation={open:router.navigate};
    env.document.body.dataset.tripView='plan';env.setTimeout=setTimeout;
    const p=env.openContextualNearby(env.contextualNearbyIntent('I have 45 minutes free, what can I do near me?'));
    const observed=p.then(()=>true,err=>{assert.match(err.message,/AI_REQUEST_STALE/);return false;});
    await flush();assert.equal(back,1);assert.equal(router.queuedView,'places');
    assert.equal(events.length,0,'no dispatch on Plan');
    if(result==='retired')env.notesPageHidden=true;
    if(result==='other destination')router.queuedView='documents';
    router.handlePopState();
    assert.equal(await observed,result==='completed');assert.equal(events.length,Number(result==='completed'));
  });
}

test('14 | legacy plain transport text cannot block the approved, normalized suggestion',async t=>{
  const {c,send}=await realRecommendation(t,{transport:'rail'});
  const result=await send();
  assert.equal(result.answer,'ready');
  assert.equal(c.calls[0].context.transportContext,null);
});

for(const mode of ['double','edited','retired','denied','unavailable']){
  test('62 | archive copy awaits the device and checks current answer: '+mode,async()=>{
    const {h,entry,view,click}=await visibleHistory();
    try{
      const gate=pause();let calls=0;
      if(mode==='denied'||mode==='unavailable'){
        await click('copy');assert.match(view.text(),/התשובה הועתקה/);
      }
      h.clipboard.writeText=mode==='unavailable'?undefined:async()=>{
        calls++;await gate.wait();if(mode==='denied')throw Error('denied');
      };
      await click('copy');
      assert.doesNotMatch(view.text(),/התשובה הועתקה/);
      if(mode!=='unavailable'){
        assert.equal(calls,1);
        if(mode==='double')await click('copy');
        if(mode==='edited'){entry.aiNotes[0].answer='replacement';h.replace([entry],false);}
        if(mode==='retired')h.retire();
        gate.resume();await flush();assert.equal(calls,1);
      }
      assert.equal(view.text().includes('התשובה הועתקה'),mode==='double');
      assert.equal(view.text().includes('לא ניתן להעתיק'),mode==='denied'||mode==='unavailable');
      assert.equal(h.writes.length,0);
    }finally{view.stop();}
  });
}
