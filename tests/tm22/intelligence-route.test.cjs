'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {runtime,ledger,trip,copy}=require('./runtime.cjs');
const tick=()=>new Promise(r=>setImmediate(r));
async function panel(t){
  const c=await runtime(t,ledger([trip('one','A',{type:'סולו'}),trip('two','A',{city:'Kyoto',type:'סולו'})]));
  await c.cloud.syncLocalTrips();
  const {win}=c,calls=[],ids=new Map(),location={pathname:'/trip/custom/index.html',search:'?id=one&owner=A'};
  const route=search=>{location.search=search;location.href='http://127.0.0.1'+location.pathname+search;};
  route(location.search);
  class Box {
    constructor(){this.listeners={};this.dataset={};this.classList=new Set();this.classList.remove=this.classList.delete;this.isConnected=true;}
    addEventListener(key,fn){(this.listeners[key]??=[]).push(fn);}
    async emit(key,e={}){for(const fn of this.listeners[key]||[])await fn({target:this,preventDefault(){},...e});}
    focus(){document.activeElement=this;}
    appendChild(n){n.parentNode=this;this.firstElementChild=n;}
    querySelector(sel){return ids.get(sel)||null;}
    querySelectorAll(){return [];}
    set innerHTML(value){
      this.contents=value;
      if(!value.includes('navo-intelligence-sheet'))return;
      this.appendChild(new Box());
      for(const tag of value.matchAll(/<[^>]*\b(data-navo-[a-z-]+|id="navo-intelligence-title")[^>]*>/g)){
        const name=tag[1].startsWith('id=')?'#navo-intelligence-title':'['+tag[1]+']';
        ids.set(name,new Box());
      }
    }
    get innerHTML(){return this.contents||'';}
  }
  const document=new Box(),focus=new Box();
  Object.assign(document,{createElement:()=>new Box(),body:new Box(),activeElement:focus});
  const channel={
    request:(prompts,context)=>{
      const reply=Promise.withResolvers();calls.push({reply,context:copy(context),prompts:copy(prompts)});
      return reply.promise;
    },
    responseIncomplete:()=>false,friendlyError:()=> 'הפעולה נכשלה'
  };
  Object.assign(win,{document,URLSearchParams,location,TravelMateNavo:channel});
  // Cloud already registered the application auth callback. Keep additional SDK listeners separate.
  const extra=[];
  c.sdk.auth.onAuthStateChange=cb=>{extra.push(cb);return {data:{subscription:{unsubscribe(){}}}};};
  async function transition(to,event,seconds,id){
    await c.switchTo(to,event,seconds,id);
    for(const cb of extra) cb(event,copy(c.state.session));
    await tick();await tick();
  }
  c.load('assets/trip-intelligence.js');await tick();await tick();
  const api=win.TravelMateTripIntelligence;
  const open=async(id='one')=>{api.open({contextMode:api.MODE.EXISTING_TRIP,tripId:id,destination:'Injected'});await tick();await tick();};
  const answer=async(i,text)=>{calls[i].reply.resolve({answer:text,data:{}});await tick();await tick();};
  const part=k=>ids.get('[data-navo-'+k+']');
  return {...c,document,focus,route,calls,part,answer,open,transition,html:()=>part('content').innerHTML};
}
test('I01 canonical existing trip owns its reply, focus and Save; no implicit write',async t=>{
  const f=await panel(t);await f.open();
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].context.destination,'Tokyo');
  assert.equal(f.calls[0].context.tripId,'one');
  assert.equal(f.document.activeElement,f.part('close'));
  assert.equal(f.part('save').disabled,true);
  await f.answer(0,'TOKYO_SAFE_RESPONSE');
  assert.match(f.html(),/TOKYO_SAFE_RESPONSE/);
  assert.equal(f.part('save').disabled,false);
  await f.document.emit('keydown',{key:'Escape'});
  assert.ok(f.document.body.firstElementChild.hidden);assert.equal(f.document.activeElement,f.focus);
  assert.equal(f.server.writes.length,0);
});
test('I02 opening another trip before the first reply never renders or stores the prior trip answer',async t=>{
  const f=await panel(t);await f.open();assert.equal(f.calls.length,1);
  f.route('?id=two&owner=A');await f.open('two');assert.equal(f.calls.length,2);
  assert.equal(f.calls[1].context.destination,'Kyoto');
  await f.answer(1,'KYOTO_RESPONSE');await f.answer(0,'FIRST_PRIVATE');
  assert.match(f.html(),/KYOTO_RESPONSE/);assert.doesNotMatch(f.html(),/FIRST_PRIVATE/);
  assert.equal(f.server.writes.length,0);
});
for(const reason of ['duplicate owner','foreign','invited','wrong id']){
  test('I03 no provider call for '+reason,async t=>{
    const f=await panel(t);
    f.route('?id=one&'+({'duplicate owner':'owner=A&owner=A',foreign:'owner=B',invited:'invite=1','wrong id':'id=two'})[reason]);
    await f.open();
    assert.equal(f.calls.length,0);assert.equal(f.server.writes.length,0);
  });
}
for(const reason of ['replaced','account','expired','session','route']){
  test('I04 response after '+reason+' is withheld from both rendering and save',async t=>{
    const f=await panel(t);await f.open();assert.equal(f.calls.length,1);
    if(reason==='replaced'){
      f.server.set(trip('one','A',{city:'Osaka',type:'סולו'}),5);
      await f.cloud.syncLocalTrips();assert.equal(f.disk().city,'Osaka');
    }
    if(reason==='account'){await f.transition('B','SIGNED_IN',3600,'b');await f.transition('A','SIGNED_IN',3600,'a2');}
    if(reason==='expired')await f.transition('A','TOKEN_REFRESHED',-1,'first');
    if(reason==='session')await f.transition('A','SIGNED_IN',3600,'next');
    if(reason==='route')f.route('?id=two&owner=A');
    await f.answer(0,'RETIRED_PRIVATE');
    assert.doesNotMatch(f.html(),/RETIRED_PRIVATE/);assert.equal(f.part('save').disabled,true);
    assert.equal(f.server.writes.length,0);
  });
}

test('I05 delayed failure for A may not overwrite feedback after navigation to second trip',async t=>{
  const f=await panel(t);await f.open();
  f.route('?id=two&owner=A');await f.open('two');await f.answer(1,'SECOND_RESPONSE');
  f.calls[0].reply.reject(Error('synthetic timeout'));await tick();
  assert.match(f.html(),/SECOND_RESPONSE/);assert.equal(f.part('save').disabled,false);
});
for(const mode of ['rejected','route change','content changed','expired']){
  test('I06 save after '+mode+' never reports a false success or dispatches an implicit retry',async t=>{
    const f=await panel(t),written=[],ack=Promise.withResolvers();
    f.win.TravelMateNavo.saveNoteForTrip=(id,title,body,meta)=>{
      written.push({id,title,body,meta});return ack.promise;
    };
    await f.open();await f.answer(0,'PRIVATE_BODY');
    assert.equal(f.part('save').disabled,false);
    if(mode==='route change')f.route('?id=two&owner=A');
    if(mode==='content changed'){
      f.server.set(trip('one','A',{city:'Elsewhere',type:'סולו'}),5);
      await f.cloud.syncLocalTrips();
    }
    if(mode==='expired')await f.transition('A','TOKEN_REFRESHED',-1,'first');
    const save=f.part('save');
    assert.ok(save.listeners.click.length);
    await save.emit('click');await save.emit('click');
    if(mode==='rejected'){
      assert.equal(written.length,1);
      assert.equal(written[0].id,'one');assert.equal(written[0].body,'PRIVATE_BODY');
      assert.ok(written[0].meta.responseId);
      ack.reject(Error('uncertain save'));await tick();await save.emit('click');
      assert.equal(written.length,1);
    }else assert.equal(written.length,0);
    assert.doesNotMatch(save.innerHTML,/נשמר במסמכי/);
    assert.equal(f.server.writes.length,0);
  });
}
