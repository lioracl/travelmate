'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const {openBudget,values}=require('./tm22/budget-runtime.cjs');
const read=file=>fs.readFileSync(path.join(__dirname,'..',file),'utf8').replaceAll(String.fromCharCode(13),'');
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject};}
function gpsHarness(){
  const consent=deferred(),status={classList:{remove(){},add(){}},textContent:''};
  const context={searchSequence:0,gpsRequestPending:false,gpsButton:{setAttribute(){},removeAttribute(){}},controls:{executeButton:{}},status,results:{},navigator:{onLine:true},panel:{dataset:{}},map:null,lastGps:null,lastPoint:null,searchLocationContext:null,calls:0,searches:0,
    requestGpsConsent:()=>consent.promise,currentPosition:async()=>{context.calls++;return{coords:{latitude:32.1,longitude:34.8,accuracy:15}}},searchAt:async()=>{context.searches++;}};
  Object.assign(context,{
    AbortController,location:{href:'https://qa.invalid/trip#places'},
    document:{body:{dataset:{tripView:'places'}}},
    window:{addEventListener(){},removeEventListener(){}},
    isAbortError:error=>error.name==='AbortError'
  });
  const source=read('assets/nearby.js');
  const a=source.indexOf('  function captureGpsScope('),b=source.indexOf('  function requireGpsScope(',a);
  const c=source.indexOf('    var displayedGpsScope;'),d=source.indexOf('    async function executePlacesSearch(',c);
  assert.ok(a>=0&&b>a&&c>b&&d>c);
  vm.runInNewContext(source.slice(a,b)+source.slice(c,d)+';run=executeGpsSearch;',context);
  return {context,consent};
}
test('deterministic GPS mock: repeated clicks share one active consent/search flow',async()=>{
  const {context,consent}=gpsHarness();const first=context.run();await context.run();assert.equal(context.gpsRequestPending,true);assert.equal(context.calls,0);
  consent.resolve('once');await first;assert.equal(context.calls,1);assert.equal(context.searches,1);assert.equal(context.gpsRequestPending,false);
});
test('deterministic GPS mock: denial and position failure release the request guard',async()=>{
  const {context,consent}=gpsHarness();const first=context.run();consent.resolve('denied');await first;assert.equal(context.calls,0);assert.equal(context.gpsRequestPending,false);
  context.requestGpsConsent=async()=> 'once';context.currentPosition=async()=>{throw new Error('mock timeout')};await context.run();assert.match(context.status.textContent,/mock timeout/);assert.equal(context.gpsRequestPending,false);
});
function expenseHarness(){
  const upload=Promise.withResolvers(), entered=Promise.withResolvers();
  const button={}, status={textContent:''};
  const file=new File(['QA receipt'],'mock.png',{type:'image/png'});
  const actor={userId:'qa-a',trip:{id:'qa-trip',ownerId:'qa-a'}};
  let active=actor, localWriteAttempts=0;
  const state={expenses:[]}, disk=new Map(), writes=[], uploads=[];
  const form={dataset:{},amount:{value:'42.50'},currency:{value:'EUR'},category:{value:'אוכל'},
    date:{value:'2026-10-12'},note:{value:'Deterministic QA'},reportValidity:()=>true,
    querySelector:()=>button,setAttribute(){},removeAttribute(){},reset(){}};
  const context={
    // The detached legacy service uses a separate in-memory storage adapter. A
    // real window/storage origin is covered by the locked journal acceptance tests.
    window:{},localStorage:{getItem:key=>disk.get(key)??null,setItem:(key,value)=>disk.set(key,value)},
    location:{search:''},URLSearchParams,crypto:require('node:crypto').webcrypto,
    form,panel:{querySelector:()=>status},state,receiptScan:{sequence:0},
    experienceContext:()=>active,experienceIsCurrent:current=>current===active,
    selectedReceiptFile:()=>file,expenseById:()=>null,
    localDateValue:()=> '2026-10-12',renderExpenseList(){},renderBudgetColumns(){},renderSummary(){},toast(){}
  };
  vm.runInNewContext(read('assets/budget-expense-service.js'),context);
  context.receiptService=context.window.TravelMateExpenseService.create({
    state,owned:false,shared:false,experienceContext:()=>active,
    experienceIsCurrent:current=>context.experienceIsCurrent(current),
    tripId:()=>active.trip.id,activeOwnerId:()=>active.userId,storageKey:name=>active.userId+':'+name,
    saveTripData(){ writes.push(JSON.parse(JSON.stringify(state.expenses))); return {saved:true}; },
    writeJson:(key,value)=>disk.set(key,JSON.stringify(value))
  });
  context.receiptService.setAdapters({
    upload(blob,expenseId){
      uploads.push({blob,expenseId,actor:active.userId});
      entered.resolve();
      return upload.promise;
    },
    put:async()=>{localWriteAttempts++;throw Error('mock disk failure');}
  });
  const source=read('assets/trip-experience.js'),start=source.indexOf('    var expenseSavePending = false;');
  const end=source.indexOf('    renderExpenseList();\n    renderBudgetCharts();',start);
  assert.ok(start>=0&&end>start);vm.runInNewContext(source.slice(start,end),context);
  const submitted={preventDefault(){}};
  return {context,form,button,status,upload,entered,uploads,writes,file,
    submit:()=>form.onsubmit(submitted),saves:()=>writes.length,
    localWriteAttempts:()=>localWriteAttempts, switchTo:next=>{active=next;},
    persisted:(user='qa-a')=>JSON.parse(disk.get(user+':expenses')??'[]')};
}
test('deterministic receipt mock: overlapping submits persist exactly one expense',{timeout:3000},async()=>{
  const h=expenseHarness(), first=h.submit();
  try {
    await h.entered.promise;
    await h.submit();
    assert.equal(h.button.disabled,true);
    assert.equal(h.uploads.length,1);
    assert.equal(h.uploads[0].blob,h.file);
    assert.equal(h.saves(),0);
  } finally { h.upload.resolve('qa-a/receipts/qa-trip/mock.png'); }
  await first;
  assert.equal(h.context.state.expenses.length,1);
  assert.equal(h.saves(),1);
  assert.equal(h.button.disabled,false);
  assert.equal(h.persisted()[0].amount,42.5);
  assert.equal(h.persisted()[0].receiptPath,'qa-a/receipts/qa-trip/mock.png');
});
test('deterministic receipt mock: failed receipt storage permits retry without partial expense',{timeout:3000},async()=>{
  const h=expenseHarness(), first=h.submit();
  await h.entered.promise;
  h.upload.reject(Error('mock offline'));
  await first;
  assert.equal(h.saves(),0);
  assert.deepEqual(h.persisted(),[]);
  assert.equal(h.localWriteAttempts(),1);
  assert.equal(h.context.state.expenses.length,0);
  assert.equal(h.button.disabled,false);
  h.context.selectedReceiptFile=()=>null;
  await h.submit();
  assert.equal(h.saves(),1);
  assert.equal(h.persisted().length,1);
  assert.equal(h.context.state.expenses.length,1);
});
test('expense validation rejects nonpositive and nonfinite amounts without persistence',async t=>{
  let admitted=0;
  for (const amount of ['0','-1','Infinity','bad']) {
    const h=expenseHarness();
    h.context.receiptService={saveExpense(){ admitted++; }};
    h.form.amount.value=amount;
    await h.form.onsubmit({preventDefault(){}});
    assert.equal(h.context.state.expenses.length,0);
    assert.equal(h.saves(),0);
  }
  assert.equal(admitted,0);
  const budget=await openBudget(t);
  const service=budget.service(), before=budget.disk(), backup=budget.backup();
  for(const amount of [0,-1,Infinity,Number('bad')]){
    await assert.rejects(service.save({id:'QA-invalid'}, {...values,amount}), /INVALID_EXPENSE/);
    assert.deepEqual(budget.disk(),before);
    assert.deepEqual(budget.backup(),backup);
    assert.equal(budget.server.writes.length,0);
  }
});

test('receipt completion after account switch cannot persist to another owner',{timeout:3000},async()=>{
  const h=expenseHarness(), first=h.submit();
  await h.entered.promise;
  const next={userId:'qa-b',trip:{id:'qa-trip',ownerId:'qa-b'}};
  h.switchTo(next);
  h.upload.resolve('qa-a/receipts/qa-trip/mock.png');
  await first;
  assert.deepEqual(h.uploads.map(({actor})=>actor),['qa-a']);
  assert.equal(h.saves(),0);
  assert.equal(h.context.state.expenses.length,0);
  assert.deepEqual(h.persisted(),[]);
  assert.deepEqual(h.persisted('qa-b'),[]);
  assert.equal(h.localWriteAttempts(),0);
});
function planHarness(){
  const source=read('assets/plan-ux-polish.js'),start=source.indexOf('function nextPlanItem('),end=source.indexOf('function ensureNextBanner(',start);const ctx={window:{TravelMateToday:require('../assets/custom-trip.js')}};
  vm.runInNewContext(source.slice(start,end)+'; select=nextPlanItem;',ctx);return ctx.select;
}
test('Plan focus reuses Today for current, future, completion and flexible/window exclusions',()=>{
  const select=planHarness(),now=new Date(2026,9,12,10,30),trip={start:'2026-10-12',end:'2026-10-14',activities:[{id:'current',title:'Current',date:'2026-10-12',time:'10:00',duration:60,scheduleMode:'fixed'},{id:'flex',title:'Flexible',date:'2026-10-13',time:'08:00',scheduleMode:'flexible'},{id:'window',title:'Window',date:'2026-10-13',time:'09:00',scheduleMode:'window'},{id:'future',title:'Future',date:'2026-10-13',time:'12:00',scheduleMode:'fixed'}],savedPlaces:[]};
  assert.equal(select(trip,now).id,'current');trip.activities[0].done=true;assert.equal(select(trip,now).id,'future');trip.activities[3].done=true;assert.equal(select(trip,now),null);
});
test('Plan navigation uses valid coordinates and never converts blank coordinates to zero',()=>{
  const source=read('assets/plan-ux-polish.js'),start=source.indexOf('function navigationUrl('),end=source.indexOf('function scheduleMode(',start),helper={window:{}};vm.runInNewContext(read('assets/trip-context.js'),helper);
  const ctx={context:()=>helper.window.TravelMateTripContext,safeUrl:()=>'',encodeURIComponent};vm.runInNewContext(source.slice(start,end)+'; navigate=navigationUrl;',ctx);
  assert.match(decodeURIComponent(ctx.navigate({lat:'',lon:'',title:'Museum'},{city:'Rome'})),/Museum, Rome/);
  assert.match(ctx.navigate({lat:0,lon:0},{}),/destination=0%2C0/);
});

test('expense inputs are snapshotted before delayed receipt upload',{timeout:3000},async()=>{
  const h=expenseHarness(), first=h.submit();
  await h.entered.promise;
  h.form.amount.value='999';
  h.form.note.value='Later edit';
  h.upload.resolve('qa-a/receipts/qa-trip/mock.png');
  await first;
  assert.equal(h.saves(),1);
  assert.equal(h.context.state.expenses[0].amount,42.5);
  assert.equal(h.context.state.expenses[0].note,'Deterministic QA');
  assert.deepEqual(h.persisted(),h.writes[0]);
});

function fxHarness(context) {
  const source=read('assets/trip-experience.js');
  const start=source.indexOf('  async function fetchRateJson(');
  const end=source.indexOf('  function secondaryMoneyFromEuros(',start);
  assert.ok(start>=0 && end>start);
  vm.runInNewContext(source.slice(start,end)+'; run=loadRate; convert=convertCurrency; ready=currencyConversionReady;',context);
  return context;
}
test('identity conversion remains exact without any exchange rates',()=>{
  const ctx=fxHarness({state:{rate:null,rates:{},ilsRates:{ILS:1}}});
  assert.equal(ctx.convert(100,'EUR','EUR'),100);
  assert.equal(ctx.ready('EUR','EUR'),true);
  assert.equal(ctx.ready('EUR','ILS'),false);
});
test('exhausted live providers mark rates unavailable without fabricating a rate',async()=>{
  const requests=[];
  let renders=0;
  const ctx=fxHarness({
    state:{localCurrency:'EUR',rate:null,rates:{},ilsRates:{ILS:1}},
    readJson:()=>null,
    fetch:async url=>{requests.push(new URL(url).hostname);throw Error('controlled provider failure');},
    renderCurrency(){},
    renderCurrencyConverter(){renders++;},
    writeJson(){assert.fail('A failed quote must not populate the cache');}
  });
  await ctx.run();
  assert.deepEqual(requests,['open.er-api.com','api.exchangerate-api.com','api.frankfurter.dev']);
  assert.equal(ctx.state.rateUnavailable,true);
  assert.equal(ctx.state.rate,null);
  assert.equal(ctx.ready('EUR','ILS'),false);
  assert.equal(renders,1);
});

test('unavailable-rate guard treats raw foreign expenses as pending without mutating data',()=>{const source=read('assets/trip-experience.js').split('\n').find(line=>line.includes('function pendingExpenseConversions('));const state={rates:{},expenses:[{amount:100,currency:'ILS'}]},before=JSON.stringify(state.expenses),ctx={state};vm.runInNewContext(source+'; pending=pendingExpenseConversions;',ctx);assert.equal(ctx.pending(),true);assert.equal(JSON.stringify(state.expenses),before);state.rates.ILS=4;assert.equal(ctx.pending(),false);state.expenses=[{amount:42,currency:'EUR'}];state.rates={};assert.equal(ctx.pending(),false);});
