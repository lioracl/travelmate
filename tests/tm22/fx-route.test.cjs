'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {openBudget,values,quote,fixed,settle}=require('./budget-runtime.cjs');
const {pause}=require('./runtime.cjs');
const aged={...quote,date:'2026-12-16',savedAt:fixed-86400000};
const good={base:'EUR',date:quote.date,rates:{ILS:4,CZK:26,USD:2}};
async function fx(t,q=aged,offline=false) {
  const f=await openBudget(t,{quote:q,offline});
  const attempts=[],changes=[],reply={get:async()=>{throw Error('Synthetic failure');}};
  f.win.document.currentScript={dataset:{travelmateFxOnly:'true'}};
  f.win.fetch=async address=>{
    const name=new URL(address).hostname;
    attempts.push(name);
    return {ok:true,json:async()=>reply.get(name)};
  };
  f.win.addEventListener('travelmate:currency-rates-updated',()=>changes.push(f.reader.snapshot()));
  f.load('assets/trip-experience.js');
  const refresh=on=>f.win.TravelMateFx.refreshBudget(on);
  return {...f,attempts,changes,reply,refresh};
}
test('Q01 all FX providers fail, prior estimate remains labeled but never prices a new foreign budget',async t=>{
  const f=await fx(t);
  await f.refresh();
  assert.deepEqual(f.attempts,['open.er-api.com','api.exchangerate-api.com','api.frankfurter.dev']);
  const snap=f.reader.snapshot();
  assert.equal(snap.fxQuoteStatus,'estimated');assert.equal(snap.fxEstimate.rates.CZK,25);
  assert.equal(snap.quote,null);assert.equal(snap.limit,null);
  f.configure();await f.submit();
  assert.equal(f.server.writes.length,0);assert.equal(f.changes.length,0);
  await f.refresh();assert.equal(f.attempts.length,3);
});
for(const [name,q,status] of [['no cache',null,'unavailable'],['too old',{...aged,date:'2026-12-08'},'stale'],
  ['future',{...quote,savedAt:fixed+1},'unavailable'],['zero',{...quote,rates:{ILS:4,CZK:0}},'unavailable']]){
  test('Q02 exhausted providers and '+name+' fail closed',async t=>{
    const f=await fx(t,q);await f.refresh();
    const out=f.reader.snapshot();
    assert.equal(out.fxQuoteStatus,status);assert.equal(out.quote,null);
    assert.equal(out.spent,0);assert.equal(out.limit,null);
    assert.equal(f.attempts.length,3);
  });
}
test('Q03 offline to reconnect updates the cache once from the first valid provider and reopens conversion',async t=>{
  const f=await fx(t,aged,true);
  await f.refresh();
  assert.equal(f.attempts.length,0);assert.equal(f.reader.snapshot().quote,null);
  f.nav.onLine=true;
  f.reply.get=async name=>name==='open.er-api.com'?{result:'success',base_code:'USD',time_last_update_utc:good.date,rates:good.rates}:good;
  await Promise.all([f.refresh(true),f.refresh(true),f.refresh(true)]);
  assert.deepEqual(f.attempts,['open.er-api.com','api.exchangerate-api.com']);
  assert.equal(f.changes.length,1);
  const out=f.reader.snapshot();
  assert.equal(out.fxQuoteStatus,'current');assert.equal(out.limit,75*26);
  assert.equal(out.quote.source,'ExchangeRate-API');assert.equal(out.quote.savedAt,fixed);
  assert.equal(out.quote.date,good.date);
  assert.equal(f.reader.convert(52,'CZK','EUR',out.quote),2);
  assert.equal(f.reader.convert(0,'JPY','JPY',null),0);
  assert.equal(f.reader.convert(0.01,'EUR','EUR',null),0.01);
  await f.refresh();assert.equal(f.attempts.length,2);
});
for(const when of ['route','account','retirement']){
  test('Q04 a late provider response after '+when+' never updates the active quote',async t=>{
    const f=await fx(t),gate=pause(),before=f.storage.get('travelmate-eur-rates:CZK');
    f.reply.get=async()=>{await gate.wait();return {result:'success',base_code:'EUR',time_last_update_utc:good.date,rates:good.rates};};
    const loading=f.refresh();await gate.started;
    if(when==='route')f.win.location.search='?id=two&owner=A';
    if(when==='account')await f.switchTo('B');
    if(when==='retirement')f.win.TravelMateFx.retireBudget();
    gate.resume();await loading;
    assert.equal(f.changes.length,0);
    assert.equal(f.storage.get('travelmate-eur-rates:CZK'),before);
  });
}
for(const mode of ['reconnect','succeeded','ordinary','offline','route','account','retired','persistent failure','late reconnect']){
 test('FX reconnect during delayed last provider: '+mode,async t=>{
  const f=await fx(t),gate=pause(),key='travelmate-eur-rates:CZK';
  const before=f.storage.get(key), trip=f.storage.get('travelmate-trips-user:A');
  f.reply.get=async name=>{
   if(f.attempts.length<3)throw Error('synthetic network');
   if(f.attempts.length===3){
    await gate.wait();
    if(mode==='succeeded')return good;
    throw Error('last provider failed');
   }
   if(mode==='persistent failure')throw Error('still offline at provider');
   return {result:'success',base_code:'EUR',time_last_update_utc:good.date,rates:good.rates};
  };
  const first=f.refresh();await gate.started;
  f.nav.onLine=false;const lost=f.refresh();f.nav.onLine=true;
  if(mode==='late reconnect'){gate.resume();await first;}
  const joins=Array.from({length:3},()=>f.refresh(mode!=='ordinary'));
  if(mode==='route')f.win.location.search='?id=two&owner=A';
  if(mode==='account')await f.switchTo('B');
  if(mode==='retired')f.win.TravelMateFx.retireBudget();
  if(mode==='offline')f.nav.onLine=false;
  if(mode!=='late reconnect')gate.resume();
  await Promise.all([first,lost,...joins]);
  const updated=['reconnect','late reconnect','succeeded'].includes(mode);
  const expected=mode==='persistent failure'?6:updated&&mode!=='succeeded'?4:3;
  assert.equal(f.attempts.length,expected);
  assert.equal(f.changes.length,updated?1:0);
  if(updated){
   const result=f.reader.snapshot();assert.equal(result.fxQuoteStatus,'current');assert.equal(result.limit,75*26);
   assert.equal(f.reader.convert(52,'CZK','EUR',result.quote),2);
  }else assert.equal(f.storage.get(key),before);
  if(mode==='persistent failure'){await f.refresh();assert.equal(f.attempts.length,6);}
  if(mode!=='account')assert.equal(f.storage.get('travelmate-trips-user:A'),trip);
 });
}
test('Q05 Jerusalem midnight including leap day recomputes Today without changing deliberately selected day',async t=>{
  const row={start:'2024-02-28',end:'2024-03-02',budgetCurrency:'EUR',expenses:['2024-02-28','2024-02-29','2024-03-01'].map((date,i)=>({...values,id:'e'+i,amount:i+1,date}))};
  const f=await openBudget(t,{row});
  for(const [stamp,count,total,remaining] of [['2024-02-28T21:59:59Z',28,1,4],['2024-02-28T22:00:00Z',29,2,3],
     ['2024-02-29T21:59:59Z',29,2,3],['2024-02-29T22:00:00Z',1,3,2]]){
    f.setNow(Date.parse(stamp));assert.equal(new f.win.Date().getDate(),count);
    const model=f.reader.dailySnapshot('2024-02-29');
    assert.equal(model.smartSummary.todaySpent,total);
    assert.equal(model.daysRemaining,remaining);assert.equal(model.day.total,2);
    assert.equal(model.day.count,1);assert.equal(model.spent,6);
    assert.equal(model.day.date,'2024-02-29');
  }
  assert.equal(f.reader.dailySnapshot('2024-02-30').day,null);
  assert.equal(f.server.writes.length,0);
});
for(const [screen,key] of [['31','add'],['32','convert']]){
  test('Q06 RTL screen 15 opens '+screen+' and Escape returns focus to its invoking control',async t=>{
    const f=await openBudget(t);
    const logs=[];f.win.TravelMateHistory={pushOverlay:n=>logs.push('+'+n),closeOverlay:n=>logs.push('-'+n)};
    const root=f.at('.b40'),stage=f.at('.b40-stage'),status=f.at('.b40-status'),doc=f.win.document;
    assert.equal(root.dir,'rtl');assert.equal(status.getAttribute('aria-live'),'polite');
    const button=f.at('[data-b15-action="'+key+'"]');
    assert.ok(button);button.focus();await button.emit('click');await settle();
    assert.equal(stage.dataset.screenId,screen);
    assert.ok(stage.contains(doc.activeElement));
    let prevented=false;
    await root.emit('keydown',{key:'Escape',preventDefault(){prevented=true;}});await settle();
    assert.ok(prevented);assert.equal(stage.dataset.screenId,'15');
    assert.ok(stage.contains(doc.activeElement));assert.equal(doc.activeElement.dataset.b15Action,key);
    assert.deepEqual(logs,['+budget-subview','-budget-subview']);
    assert.equal(f.server.writes.length,0);
  });
}

test('Q07 moving past the active grant hides the daily summary as well as individual records',async t=>{
  const f=await openBudget(t,{row:{budgetCurrency:'EUR',expenses:[{...values,id:'e1',amount:2}]}});
  assert.equal(f.reader.dailySnapshot('2028-02-29').day.total,2);
  const {expiresAt}=f.cloud.currentSessionLease();
  f.setNow(expiresAt+1);
  const retired=f.reader.dailySnapshot('2028-02-29');
  assert.equal(retired.expensesReady,false);assert.equal(retired.expenses.length,0);
  assert.equal(retired.smartSummary,undefined);assert.equal(retired.day,undefined);
});

test('fresh admitted quote skips redundant network retrieval while remaining available for pricing',async t=>{
  const f=await fx(t,quote);
  await f.refresh();
  assert.equal(f.attempts.length,0);
  assert.equal(f.reader.snapshot().fxQuoteStatus,'current');
  assert.equal(f.reader.snapshot().quote.rates.CZK,quote.rates.CZK);
});
