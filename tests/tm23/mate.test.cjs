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
  const doc=Object.assign(new EventTarget(),{createElement:tag=>new Node(tag),get activeElement(){return focus;}});
  h.win.TravelMateVault40={context:()=>scope,same:(a,b)=>a===b};
  const api=vm.runInNewContext(source.slice(0,until)+'\n return {buildSavedHistory,savedTrip};})();',
    {window:h.win,document:doc,console,URL,URLSearchParams,navigator:{onLine:false},atob,clearTimeout(){},setTimeout:()=>0});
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
