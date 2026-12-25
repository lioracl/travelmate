'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {openBudget,values,quote,settle}=require('../tm22/budget-runtime.cjs');
const experience=fs.readFileSync(path.resolve(__dirname,'../../assets/trip-experience.js'),'utf8');
function section(start,end){
  const a=experience.indexOf(start), z=experience.indexOf(end,a+1);
  assert.ok(a>=0 && z>a,start);
  return experience.slice(a,z);
}

// Use the same product functions as the PR170 companion checks. No generation of rates.
function summary(expenses,{rates={},local='EUR',actor='A',current=true}={}){
  const trip={ownerId:'A',id:'one',city:'טוקיו'};
  const state={expenses,trip,memories:[],localCurrency:local,rates};
  const ctx={state,experienceContext:()=>({userId:actor,trip}),experienceIsCurrent:()=>current,
    money:(v,c)=>c+'='+v,localFromEuros:v=>v*(rates[local]||0)};
  vm.runInNewContext(section('function expenseInEuros(', 'function renderExpenseList(')+
    section('function canUseExperienceSummary(', 'async function init('),ctx);
  return {text:ctx.summaryText(),prompt:ctx.buildSummaryPrompt()};
}
const eur=Object.freeze({...values,currency:'EUR',amount:4});
const usd=Object.freeze({...values,currency:'USD',amount:10});
for(const rate of [undefined,null,0,-2,Infinity,true,'invalid']){
  test('A1 unavailable foreign rate '+String(rate)+' never publishes a partial expense sum',()=>{
    const result=summary([eur,usd],{rates:{USD:rate}});
    assert.match(result.text,/נרשמו 2 הוצאות/);
    assert.match(result.text,/שער/);
    assert.doesNotMatch(result.text,/EUR=|NaN|Infinity/);
    assert.match(result.prompt,/4 EUR.*10 USD/);
  });
}
test('A1 conversion to an unpriced local currency does not show a fictitious zero',()=>{
  const {text}=summary([eur],{local:'CZK'});
  assert.doesNotMatch(text,/CZK=0/);assert.match(text,/שער/);
});
test('A1 an amount in an unidentified currency is never attributed to EUR',()=>{
  const {text,prompt}=summary([{...usd,currency:''}]);
  assert.doesNotMatch(text,/EUR=/);
  assert.doesNotMatch(prompt,/10 EUR/);
  assert.match(prompt,/מטבע לא ידוע/);
});
test('A1 no rate is required for all-local amounts or an explicit zero',()=>{
  assert.match(summary([usd],{local:'USD'}).text,/USD=10\b/);
  assert.match(summary([{...usd,amount:0}]).text,/EUR=0\b/);
  assert.match(summary([eur,{...usd,amount:'0'}]).text,/EUR=4\b/);
});
test('A1 converted, mixed and multi-currency estimates include every valid entry once',()=>{
  const {text}=summary([eur,usd,{...usd,amount:'0'},null,{...usd,amount:true}],{rates:{USD:2,CZK:25},local:'CZK'});
  assert.match(text,/נרשמו 3 הוצאות/);assert.match(text,/CZK=225\b/);
});
test('A1 owner-only amount and prompt stay unreadable to another account',()=>{
  const data=[{get amount(){throw Error('private amount accessed');}}];
  assert.deepEqual(summary(data,{actor:'B'}),{text:'טוקיו',prompt:''});
  assert.deepEqual(summary(data,{current:false}),{text:'',prompt:''});
});

test('A1 a legacy unlimited budget with retained limit cannot imply a remaining amount or utilization',async t=>{
  const b=await openBudget(t,{row:{budgetCurrency:'EUR',budgetSpecified:true,budgetUnlimited:true,budget:25,expenses:[eur]}});
  const read=b.reader.snapshot();
  assert.equal(read.mode,'unlimited');
  assert.equal(read.spent,4);
  assert.equal(read.limit,null);assert.equal(read.remaining,null);assert.equal(read.percent,null);
  assert.equal(b.disk().budget,25,'reading does not rewrite legacy data');
});
test('A1 real zero limit still shows an overrun and no estimate is written to the trip',async t=>{
  const b=await openBudget(t,{row:{budgetCurrency:'EUR',budget:0,expenses:[eur]},offline:true,quote:null});
  const model=b.reader.snapshot();
  assert.equal(model.mode,'zero');assert.equal(model.remaining,-4);
  assert.equal(model.percent,null);assert.equal(b.server.writes.length,0);
  assert.match(b.at('[data-b15-remaining]').textContent,/4/);
});
test('A1 Screen 15 missing selection cannot clear a budget',async t=>{
  const b=await openBudget(t,{offline:true,row:{budgetCurrency:'EUR',budget:35}});b.configure(30);
  const before=b.disk();
  b.fill({budgetMode:''});await b.submit();await settle();
  assert.deepEqual(b.disk(),before);
  assert.ok(b.field('budgetMode'));assert.match(b.status(),/מסגרת/);
});
test('A1 Screen 70 → 31 focuses amount and Escape restores the list action',async t=>{
  const b=await openBudget(t);
  b.show('list');
  const add=b.at('[data-b40-key="add70"]');add.focus();await add.emit('click');
  assert.equal(b.win.document.activeElement===b.field('amount'),true);
  await b.at('.b40').emit('keydown',{key:'Escape'});
  assert.equal(b.win.document.activeElement===b.at('[data-b40-key="add70"]'),true);
  assert.equal(b.disk().expenses.length,0);
});
for(const type of ['Escape','back']){
  test('A1 '+type+' cannot silently abandon a pending expense save or open duplicate entry',async t=>{
    const b=await openBudget(t,{offline:true});b.entry();
    let ready;
    b.win.TravelMateFeatures.ensureExpenseService=()=>new Promise(resolve=>{ready=resolve;});
    const saving=b.submit();await settle();
    assert.equal(typeof ready,'function');
    if(type==='Escape')await b.at('.b40').emit('keydown',{key:'Escape'});
    else await b.at('[data-b40-key="back"]').emit('click');
    const stage=b.at('.b40-stage').dataset.screenId;
    const status=b.status();
    ready(b.win.TravelMateExpenseService);await saving;await settle();
    assert.equal(stage,'31');assert.match(status,/שמירה/);
    assert.equal(b.disk().expenses.length,1);
    assert.equal(b.disk().expenses[0].amount,values.amount);
    assert.deepEqual(b.backup().expenses,b.disk().expenses);
    assert.equal(b.at('.b40-stage').dataset.screenId,'15');
    assert.equal(b.server.writes.length,0);
  });
}
test('A1 editing an admitted budget freezes its amount and mode while the lock is pending',async t=>{
  const b=await openBudget(t,{offline:true,row:{budgetCurrency:'EUR'}});b.configure(27);
  const run=b.nav.locks.request;
  let unlock;
  const wait=new Promise(resolve=>{unlock=resolve;});
  b.nav.locks.request=(name,opt,fn)=>run(name,opt,async lock=>{await wait;return fn(lock);});
  const saving=b.submit();await settle();
  const fields=[b.field('budgetMode'),b.field('budgetAmount')].map(n=>n.disabled);
  const busy=b.at('form').getAttribute('aria-busy');
  await b.submit();unlock();await saving;await settle();
  assert.deepEqual(fields,[true,true]);assert.equal(busy,'true');
  assert.equal(b.disk().budget,27);assert.equal(b.backup().budget,27);
});

// PR173 presentation on the retained converter and the current Screen 32 route.
function legacyConverter(value,{from='CZK',to='ILS',rates={CZK:25,ILS:4},source='Synthetic'}={}){
  const result={},info={},link={},card={dataset:{},querySelector(selector){
    return {'[data-converter-amount]':{value},'[data-converter-from]':{value:from},
      '[data-converter-to]':{value:to},'[data-converter-result]':result,'[data-converter-source]':info,'footer a':link}[selector];
  }};
  const ctx={document:{querySelector:()=>card},money:(v,c)=>v+' '+c,formatRateDate:d=>d,
    state:{rate:rates.ILS,rates,ilsRates:{ILS:1},secondaryCurrency:to,localCurrency:from,rateDate:'2026-01-02',rateSource:source}};
  vm.runInNewContext(section('function positiveFxRate(', 'function shekels(')+
    section('function renderCurrencyConverter(', 'function createBudgetTools('),ctx);
  ctx.renderCurrencyConverter();
  return {result,info,card,link,secondary:ctx.secondaryMoneyFromEuros(0)};
}
test('A1 PR173 zero cross-rate, per-unit quote and RTL currency isolation on legacy entry',()=>{
  const {result,info,card,secondary}=legacyConverter('0');
  assert.equal(card.dataset.quoteState,'ready');
  assert.match(result.innerHTML,/<bdi[^>]*>0 ILS/);
  assert.match(result.innerHTML,/1 CZK = 0\.16 ILS/);
  assert.match(info.textContent,/Synthetic/);
  assert.match(secondary,/0 ILS/);
});
for(const [amount,config,status] of [['',{},'empty'],['-1',{},'invalid'],['4',{source:''},'unavailable'],['0',{rates:{}},'unavailable']]){
  test('A1 PR173 '+JSON.stringify(amount)+' '+status+' never fabricates a converted result',()=>{
    const {card,result,link}=legacyConverter(amount,config);
    assert.equal(card.dataset.quoteState,status);
    assert.doesNotMatch(result.innerHTML,/<strong>|NaN|Infinity/);
    assert.equal(link.hidden,true);
  });
}
test('A1 PR173 same-currency preview never suggests fee or market-rate use',()=>{
  const {result,link}=legacyConverter('10',{from:'EUR',to:'EUR',source:'',rates:{}});
  assert.doesNotMatch(result.innerHTML,/עמלת|שער יציג/);
  assert.match(result.innerHTML,/1 EUR = 1 EUR/);
  assert.equal(link.hidden,true);
});
test('A1 Screen 32 announces a per-unit rate for zero, swaps and clears it when the quote expires',async t=>{
  const b=await openBudget(t);
  b.show('32');b.fill({fxAmount:0,fxFrom:'CZK',direction:'CZK:ILS'});await b.field('direction').emit('change');
  const output=b.at('.b40-result');
  assert.equal(output.dataset.quoteState,'ready');
  assert.match(output.textContent,/1 CZK = 0\.16 ILS/);
  assert.equal(output.querySelector('bdi').dir,'ltr');
  await b.slot.querySelectorAll('button').find(n=>n.textContent.includes('היפוך מטבעות')).emit('click');
  assert.match(output.textContent,/1 ILS = 6\.25 CZK/);
  b.fill({fxAmount:10});b.setQuote(null);await b.field('fxAmount').emit('input');
  assert.equal(output.dataset.quoteState,'unavailable');
  assert.doesNotMatch(output.textContent,/6\.25/);assert.match(output.textContent,/ממתין לשער/);
  b.fill({fxAmount:-1});await b.field('fxAmount').emit('input');
  assert.equal(output.dataset.quoteState,'invalid');
  assert.equal(b.field('fxAmount').getAttribute('aria-invalid'),'true');
  assert.equal(b.server.writes.length,0);
});
test('A1 Screen 32 identity has precedence over an unavailable quote and remains available offline',async t=>{
  const b=await openBudget(t,{quote:null,offline:true});b.show('32');
  b.fill({fxAmount:9,fxFrom:'EUR',direction:'EUR:EUR'});await b.field('direction').emit('change');
  assert.equal(b.at('.b40-result').dataset.quoteState,'ready');
  assert.match(b.slot.textContent,/1 EUR = 1 EUR/);
  assert.doesNotMatch(b.slot.textContent,/עמלות אינן כלולות/);
  b.fill({fxAmount:''});await b.field('fxAmount').emit('input');
  assert.equal(b.at('.b40-result').dataset.quoteState,'empty');
  assert.equal(b.server.writes.length,0);
});

function charts(frame={},amount=10,localCurrency='EUR',rates={},expenseCurrency='EUR'){
  const host={},copy={},bars={querySelectorAll:()=>[]};
  const summary={children:[0,1,2].map(()=>({insertAdjacentHTML(_,text){this.text=text;}})),closest:()=>null};
  const bar={style:{}},label={},caption={},classes={};
  const meter={classList:{toggle:(k,v)=>{classes[k]=v;}},querySelector:q=>q==='strong'?label:q==='small'?caption:bar,
    setAttribute(k,v){this[k]=v;}};
  const nodes={'[data-budget-chart-bars]':bars,'[data-budget-chart-summary]':summary,'[data-budget-hero-meter]':meter,
    '#budget .budget-hero>div:first-child':copy};
  const sectionNode={querySelector:()=>host,classList:{toggle(){}}};
  const trip={budget:0,budgetSpecified:true,budgetUnlimited:false,...frame};
  const state={trip,budgetUnlimited:trip.budgetUnlimited,expenses:[{...eur,amount,currency:expenseCurrency}],budgetCategories:[],
    localCurrency,secondaryCurrency:'ILS',rates:{ILS:4,...rates},ilsRates:{ILS:1},rate:4};
  const ctx={state,money:(v,c)=>v+' '+c,escapeHtml:s=>s,budgetExpenseTotals:()=>({}),
    localFromEuros:v=>v*Number(state.rates[localCurrency]||0),
    budgetTiming:()=>({tripStarted:true,tripEnded:false,totalDays:3,elapsedDays:1,remainingDays:3}),
    document:{querySelector:q=>nodes[q],getElementById:()=>sectionNode}};
  vm.runInNewContext(section('function positiveFxRate(', 'function shekels(')+
    section('function pendingExpenseConversions(', 'function renderExpenseList(')+
    section('function budgetSmartMetrics(', 'function renderBudgetColumns('),ctx);
  ctx.renderBudgetCharts();
  return {read:ctx.budgetSmartMetrics(),host:host.innerHTML,copy:copy.innerHTML,classes,label:label.textContent,meter,summary};
}
test('A1 explicit zero has a real overrun in the retained charts with no zero-denominator percent',()=>{
  const f=charts();
  assert.equal(f.read.overrunEuros,10);assert.equal(f.read.usedPercent,null);
  assert.match(f.host,/חריגה מהתקציב/);
  assert.match(f.copy,/חריגה של 10 EUR/);
  assert.equal(f.classes['is-over-budget'],true);
  assert.doesNotMatch(f.label+f.host+f.meter['aria-label'],/0%|NaN|Infinity|0 אחוזים/);
  assert.match(f.summary.children[0].text,/0 ILS/);
});
for(const frame of [{budgetSpecified:false,budget:50},{budgetUnlimited:true,budget:50},{budgetSpecified:undefined,budget:0}]){
  test('A1 no ceiling or secondary cap leaked from '+JSON.stringify(frame),()=>{
    const f=charts(frame,75);
    assert.equal(f.read.overrunEuros,0);
    assert.equal(f.classes['is-over-budget'],false);
    assert.doesNotMatch(f.host,/חריגה מהתקציב|תקציב מוגדר/);
    assert.doesNotMatch(f.summary.children[0].text||'',/ILS/);
  });
}
test('A1 a positive budget keeps the overrun percentage independent of the graph clamp',()=>{
  const f=charts({budget:5});
  assert.equal(f.read.overrunEuros,5);assert.equal(f.read.usedPercent,200);
  assert.equal(f.label,'200%');
  assert.match(f.copy,/חריגה של 5 EUR/);
});

for(const rate of [undefined,false,0,-5,Infinity]){
  test('A1 review unpriced display '+String(rate)+' never shows an overrun of 0 CZK for a real EUR expense',()=>{
    const f=charts({},10,'CZK',{CZK:rate});
    assert.match(f.host,/ממתין לשער/);
    assert.match(f.copy,/שער/);
    assert.doesNotMatch(f.copy+f.summary.innerHTML+f.host,/(?:0|Infinity|NaN) CZK/);
    assert.equal(f.label,'—');
    assert.doesNotMatch(f.meter['aria-label'],/אחוזים/);
  });
}
for(const rate of [Infinity,-2,true,[4],Number.MIN_VALUE]){
  test('TM82 legacy chart suppresses definitive totals for an invalid foreign expense rate '+String(rate),()=>{
    const f=charts({budget:50},100,'EUR',{USD:rate},'USD');
    assert.match(f.host,/\u05de\u05de\u05ea\u05d9\u05df \u05dc\u05e9\u05e2\u05e8/);
    assert.doesNotMatch(f.copy+f.host,/(?:Infinity|NaN) EUR/);
    assert.equal(f.label,'—');
  });
}
test('A1 a real foreign rate allows the zero-frame overrun and exact display price',()=>{
  const f=charts({},10,'CZK',{CZK:25});
  assert.match(f.copy,/חריגה של 250 CZK/);
  assert.match(f.host,/250 CZK/);
});
test('A1 a positive planned limit alone needs a display rate, but a completely zero frame does not',()=>{
  assert.match(charts({budget:90},0,'CZK').summary.innerHTML,/שער/);
  assert.match(charts({},0,'CZK').summary.innerHTML,/0 CZK/);
});

for (const outcome of ['save','leave','failure']){
  test('A1 history Back while awaiting service: '+outcome,async t=>{
    const b=await openBudget(t,{offline:true});
    let overlay,ready;
    const events=[];
    b.win.TravelMateHistory={
      pushOverlay(id,fn){events.push('open');overlay=fn;},
      closeOverlay(id){events.push('close');overlay=null;}
    };
    b.entry();
    b.win.TravelMateFeatures.ensureExpenseService=()=>new Promise(resolve=>{ready=resolve;});
    const saving=b.submit();await settle();
    overlay();overlay=null; // navigation-memory clears the registrations on popstate
    if(outcome==='leave') {b.win.document.body.dataset.tripView='plan'; b.ui.unmount();}
    await settle();
    const pending=b.at('.b40-stage')?.dataset.screenId, status=b.status();
    ready(outcome==='failure'?null:b.win.TravelMateExpenseService);
    await saving;await settle();
    if(outcome==='leave'){
      assert.deepEqual(events,['open']);
      assert.equal(b.disk().expenses.length,0);
      return;
    }
    assert.equal(pending,'31');
    assert.match(status,/שמירה/);
    if(outcome==='failure'){
      assert.deepEqual(events,['open','open']);
      assert.equal(b.field('note').value,values.note);
      assert.equal(b.disk().expenses.length,0);
      overlay();
    }else{
      assert.deepEqual(events,['open','open','close']);
      assert.equal(b.disk().expenses.length,1);
    }
    assert.equal(b.at('.b40-stage').dataset.screenId,'15');
  });
}

const original=Object.freeze({...values,id:'e1',note:'before'});
const receiptBtn=b=>b.slot.querySelectorAll('button').find(n=>n.textContent.includes('שמירת הקבלה'));
const testFile=name=>new File(['%PDF-1.5 synthetic '+name],name+'.pdf',{type:'application/pdf'});
async function fromDetail(t,rows=[original]){
  const b=await openBudget(t,{offline:true,row:{expenses:rows}});
  b.ui.show('detail',null,'e1');
  assert.match(b.slot.textContent,/before/);
  return b;
}
async function openPicker(b,name='example'){
  await b.at('[data-b40-key="attachReceipt"]').emit('click');
  const file=b.slot.querySelectorAll('input').filter(n=>n.type==='file')[1];
  assert.ok(file,'receipt input');
  file.files=[testFile(name)];await file.emit('change');
  return file;
}
test('A2 a receipt opened for the original expense cannot follow a concurrent edit',async t=>{
  const b=await fromDetail(t);await openPicker(b);
  await b.service().save({id:'e1'},{...values,note:'new row',amount:80},original);
  await settle();assert.equal(b.disk().expenses[0].amount,80);
  assert.equal(b.reader.snapshot().expenses[0].note,'new row');
  const previous=b.disk();
  assert.equal(previous.expenses[0].receiptName,'','the other edit writes the canonical empty receipt name');
  await receiptBtn(b).emit('click');await settle();
  assert.equal(b.at('.b40-stage').dataset.screenId,'33');
  assert.match(b.status(),/ההוצאה השתנתה/);
  assert.ok(!b.field('amount'));
  assert.deepEqual(b.disk(),previous,'no receipt, expense or sync field was changed by the stale action');
  assert.equal(b.server.writes.length,0);
});
test('A2 a distinct expense added while selecting a receipt does not suppress the selected target',async t=>{
  const b=await fromDetail(t);await openPicker(b);
  await b.service().save({id:'other'},{...values,note:'unrelated'});await settle();
  assert.equal(b.disk().expenses.length,2);
  await receiptBtn(b).emit('click');await settle();
  assert.equal(b.at('.b40-stage').dataset.screenId,'31');
  assert.equal(b.field('note').value,'before');
  assert.match(b.slot.textContent,/קבלה נבחרה/);
  assert.equal(b.disk().expenses.every(e=>!e.receiptName),true);
});
test('A2 ambiguous expense IDs do not offer an attachment, deletion or edit action',async t=>{
  const b=await fromDetail(t,[original,{...original,note:'duplicate'}]);
  for(const key of ['attachReceipt','deleteExpense','editExpense']){
    assert.equal(!!b.at('[data-b40-key="'+key+'"]'),false,key);
  }
  assert.match(b.slot.textContent,/זיהוי|לזהות/);
  assert.equal(b.disk().expenses.length,2);
});
test('A2 confirmation applies to exactly the selected file even if the chooser returns late',async t=>{
  const b=await fromDetail(t),file=await openPicker(b,'first');
  let ready;
  b.win.TravelMateFeatures.ensureExpenseService=()=>new Promise(resolve=>{ready=resolve;});
  await receiptBtn(b).emit('click');await settle();
  assert.equal(typeof ready,'function');
  file.files=[testFile('second')];await file.emit('change');
  const display=b.slot.textContent;
  ready(b.win.TravelMateExpenseService);await settle();
  assert.match(display,/first\.pdf/);assert.doesNotMatch(display,/second\.pdf/);
  assert.equal(b.at('.b40-stage').dataset.screenId,'31');
  assert.equal(b.disk().expenses[0].receiptName,undefined);
});
test('A2 retired finance projection while editing cannot reveal the original private draft',async t=>{
  const b=await fromDetail(t);
  await b.at('[data-b40-key="editExpense"]').emit('click');await settle();
  assert.equal(b.field('note').value,'before');
  b.win.TravelMateCloud={...b.cloud,budgetProjectionState:()=> 'unavailable'};
  b.ui.refresh();await settle();
  assert.equal(!!b.field('note'),false);
  assert.doesNotMatch(b.slot.textContent,/before/);
  assert.equal(b.disk().expenses.length,1);
});
test('A2 verifying projection cannot expose the selected receipt file name',async t=>{
  const b=await fromDetail(t);
  await openPicker(b,'private');
  assert.match(b.slot.textContent,/private\.pdf/);
  b.win.TravelMateCloud={...b.cloud,budgetProjectionState:()=> 'verifying'};
  b.ui.refresh();await settle();
  assert.doesNotMatch(b.slot.textContent,/private\.pdf/);
  assert.equal(!!receiptBtn(b),false);
  assert.equal(b.server.writes.length,0);
});

test('A2 edits cannot depend on arbitrary field names from imported expenses',async t=>{
  const b=await fromDetail(t,[{...original,extraMetadata:'not part of entry'}]);
  const proto=Object.getPrototypeOf(b.slot),base=proto.querySelector;
  const queried=[];
  proto.querySelector=function(s){if(this.tagName==='FORM')queried.push(s);return base.call(this,s);};
  try{
    await b.at('[data-b40-key="editExpense"]').emit('click');await settle();
    assert.equal(b.field('amount').value,values.amount);
    assert.equal(b.field('note').value,'before');
    assert.equal(queried.some(s=>s.includes('extraMetadata')),false);
  }finally{proto.querySelector=base;}
});
test('A2 stale submit across a finance gate removes draft and never writes',async t=>{
  const b=await openBudget(t,{offline:true});b.entry({note:'private'});
  const submit=b.at('form');
  const before=b.disk();
  const baseCloud=b.win.TravelMateCloud;
  b.win.TravelMateCloud={...b.cloud,budgetProjectionState:()=> 'unavailable'};
  await submit.emit('submit');await settle();
  assert.equal(!!b.field('note'),false);assert.deepEqual(b.disk(),before);
  b.win.TravelMateCloud=baseCloud;
  b.ui.refresh();await settle();
  assert.equal(b.at('.b40-stage').dataset.screenId,'15');
  await submit.emit('submit');assert.deepEqual(b.disk(),before);
  b.show('31');assert.equal(b.field('note').value,'');
});
test('A2 cancel a receipt keeps the entered expense and restores its attachment focus without a write',async t=>{
  const b=await openBudget(t,{offline:true});b.entry();
  const before=b.disk();
  await b.at('[data-b40-key="receipt"]').emit('click');
  await b.at('[data-b40-key="cancel-receipt"]').emit('click');
  assert.equal(b.field('note').value,values.note);
  assert.equal(b.win.document.activeElement===b.at('[data-b40-key="receipt"]'),true);
  assert.deepEqual(b.disk(),before);
});

test('A2 review a row replaced during rendering cannot target a different expense than the visible note',async t=>{
  const b=await openBudget(t,{offline:true,row:{expenses:[original]}});
  const store=b.win.TravelMateTripStore;
  let reads=0;
  b.win.TravelMateTripStore={...store,getRouteTrip(...args){
    const row=store.getRouteTrip(...args);
    return ++reads===1 ? row : {...row,expenses:[{...original,note:'replacement'}]};
  }};
  b.ui.show('detail',null,'e1');
  const before=b.slot.textContent.includes('before');
  assert.ok(before||b.slot.textContent.includes('replacement'));
  await b.at('[data-b40-key="attachReceipt"]').emit('click');
  assert.equal(b.at('.b40-stage').dataset.screenId,before?'detail':'33');
  if(before)assert.match(b.status(),/ההוצאה השתנתה/);
  assert.equal(b.server.writes.length,0);
});
test('A2 review mirror duplicate with same first projection removes all actions on the live detail',async t=>{
  const b=await fromDetail(t);
  const store=b.win.TravelMateTripStore;
  assert.ok(b.at('[data-b40-key="editExpense"]'));
  b.win.TravelMateTripStore={...store,getRouteTrip(...args){
    const row=store.getRouteTrip(...args);
    return {...row,expenses:[{...original,note:'other'},...row.expenses]};
  }};
  const key='travelmate-trips-user:A';
  assert.equal(b.cloud.cacheChangeType(key),'trips');
  b.win.dispatchEvent({type:'storage',isTrusted:true,storageArea:b.win.localStorage,key});
  for(const name of ['editExpense','deleteExpense','attachReceipt'])assert.ok(!b.at('[data-b40-key="'+name+'"]'),name);
  assert.match(b.slot.textContent,/לזהות/);
  assert.equal(b.server.writes.length,0);
});

for(const [from,to] of [['JPY','ILS'],['USD','JPY'],['JPY','JPY']])test('32 • transient quote loss must not silently reprice '+from+' as a different currency • '+to,async t=>{
 const b=await openBudget(t,{row:{country:'Czechia'}});b.show('32');
 b.fill({fxFrom:from,fxAmount:1200});await b.field('fxFrom').emit('change');
 const pair=from+':'+to;
 assert.ok(b.field('direction').children.some(x=>x.value===pair));
 b.fill({direction:pair});await b.field('direction').emit('change');
 const output=b.at('.b40-result');
 assert.equal(output.dataset.quoteState,'ready');
 b.setQuote({...quote,rates:{ILS:4,USD:2,CZK:25}});
 await b.field('fxAmount').emit('input');
 assert.equal(b.field('fxFrom').value,from);assert.equal(b.field('direction').value,pair);
 assert.equal(b.field('fxAmount').value,'1200');
 assert.ok(b.field('direction').children.some(x=>x.value===pair));
 assert.ok(b.field('fxFrom').children.some(x=>x.value===from));
 assert.equal(output.dataset.quoteState,from===to?'ready':'unavailable');
 assert.doesNotMatch(output.textContent,/1 CZK =|1 USD = 2 ILS/);
 b.setQuote(quote);await b.field('fxAmount').emit('input');
 assert.equal(output.dataset.quoteState,'ready');assert.equal(b.field('direction').value,pair);
 assert.ok(output.textContent.includes('1 '+from+' = '));assert.equal(b.server.writes.length,0);
});
test('32 • dropping a quote between display and swap must not turn the swap into a conversion to another currency',async t=>{
 const b=await openBudget(t,{row:{country:'Czechia'}});b.show('32');
 b.fill({fxFrom:'JPY',fxAmount:1600});await b.field('fxFrom').emit('change');
 assert.equal(b.field('direction').value,'JPY:ILS');
 const swap=b.slot.querySelectorAll('button').find(n=>n.textContent.includes('היפוך מטבעות'));
 b.setQuote(null);await swap.emit('click');
 assert.equal(b.field('fxFrom').value,'ILS');assert.equal(b.field('direction').value,'ILS:JPY');
 assert.equal(b.at('.b40-result').dataset.quoteState,'unavailable');
 assert.equal(b.server.writes.length,0);
});
test('32 • initial CZK → ILS choice remains until the user changes it, clearing the pair is respected',async t=>{
 const b=await openBudget(t,{row:{country:'Czechia'}});b.show('32');
 assert.equal(b.field('fxFrom').value,'CZK');assert.equal(b.field('direction').value,'CZK:ILS');
 b.fill({fxAmount:70,direction:''});await b.field('direction').emit('change');
 b.setQuote(null);await b.field('fxAmount').emit('input');
 assert.equal(b.field('direction').value,'');assert.equal(b.at('.b40-result').dataset.quoteState,'unavailable');
 assert.equal(b.server.writes.length,0);
});

test('32 • live conversion keeps a selected pair on refresh, honors zero, takes a replacement quote and clears on revocation',async t=>{
 const b=await openBudget(t,{row:{country:'Czechia'}});b.show('32');
 b.fill({fxFrom:'JPY',fxAmount:160});await b.field('fxFrom').emit('change');
 const output=b.at('.b40-result');
 assert.match(output.textContent,/1 JPY = 0\.025 ILS/);
 b.setQuote(null);b.ui.refresh();await settle();
 assert.equal(b.field('fxFrom').value,'JPY');assert.equal(b.field('direction').value,'JPY:ILS');
 assert.equal(output.dataset.quoteState,'unavailable');assert.doesNotMatch(output.textContent,/0\.025/);
 b.fill({fxAmount:0});await b.field('fxAmount').emit('input');
 assert.equal(output.dataset.quoteState,'ready');assert.equal(output.querySelector('bdi').hidden,true);
 b.fill({fxAmount:160});
 b.setQuote({...quote,rates:{...quote.rates,JPY:80}});b.ui.refresh();await settle();
 assert.equal(output.dataset.quoteState,'ready');assert.match(output.textContent,/1 JPY = 0\.05 ILS/);
 b.win.TravelMateCloud={...b.cloud,budgetProjectionState:()=> 'unavailable'};b.ui.refresh();await settle();
 assert.ok(!b.field('fxAmount'));assert.doesNotMatch(b.slot.textContent,/0\.05|JPY/);assert.equal(b.server.writes.length,0);
});
test('32 • without an identified local currency the owner selects a pair explicitly, even after prices change',async t=>{
 const b=await openBudget(t,{row:{country:'not a real destination'}});b.show('32');
 assert.equal(b.field('fxFrom').value,'');assert.equal(b.field('direction').value,'');
 b.fill({fxFrom:'USD',fxAmount:4});await b.field('fxFrom').emit('change');
 b.fill({direction:'USD:JPY'});await b.field('direction').emit('change');
 b.setQuote(null);b.ui.refresh();await settle();
 assert.equal(b.field('fxFrom').value,'USD');assert.equal(b.field('direction').value,'USD:JPY');
 assert.equal(b.at('.b40-result').dataset.quoteState,'unavailable');
 assert.equal(b.server.writes.length,0);
});

async function delayedFx(t,date) {
  const {fixed}=require('../tm22/budget-runtime.cjs');
  const gate=require('../tm22/runtime.cjs').pause();
  const f=await openBudget(t,{quote:{...quote,date:'2026-12-16',savedAt:fixed-86400000}});
  let calls=0,changes=0;
  f.win.document.currentScript={dataset:{travelmateFxOnly:'true'}};
  f.win.fetch=async()=>{calls++;await gate.wait();return {ok:true,json:async()=>({
    result:'success',base_code:'EUR',time_last_update_utc:date,rates:{...quote.rates,CZK:22}
  })};};
  f.win.addEventListener('travelmate:currency-rates-updated',()=>changes++);
  f.load('assets/trip-experience.js');
  const refreshing=f.win.TravelMateFx.refreshBudget();
  await gate.started;
  const key='travelmate-eur-rates:CZK';
  return {...f,key,fixed,read:()=>f.storage.get(key),complete:async()=>{
    gate.resume();await refreshing;assert.equal(calls,1);
    assert.equal(f.server.writes.length,0);
    return changes;
  }};
}
for (const [name,posted,other,expected] of [
  ['a later publication already in storage','2026-12-16','2026-12-17',29],
  ['a concurrent replacement of equal publication time','2026-12-17','2026-12-17',29],
  ['an earlier publication already in storage','2026-12-17','2026-12-15',22],
  ['a future publication is rejected','2026-12-17','2026-12-19',22],
  ['a broken publication is rejected','2026-12-17','2026-02-29',22]
]) test('A4 FX overlapping refresh respects '+name,async t=>{
  const f=await delayedFx(t,posted);
  const fromOtherTab=JSON.stringify({...quote,date:other,savedAt:f.fixed-1,rates:{...quote.rates,CZK:29}});
  f.storage.set(f.key,fromOtherTab);
  const updates=await f.complete();
  assert.equal(f.reader.snapshot().limit,75*expected);
  assert.equal(updates,expected===29?0:1);
  if(expected===29) assert.equal(f.read(),fromOtherTab);
  else assert.equal(JSON.parse(f.read()).date,posted);
});
for(const cause of ['destination currency','lost finance projection','replaced reader']){
  test('A4 pending quote cannot publish after '+cause+' changes within the same route',async t=>{
    const f=await delayedFx(t,quote.date);
    const prior=f.read();
    if(cause==='destination currency'){
      const get=f.store.getRouteTrip;
      f.win.TravelMateTripStore={...f.store,getRouteTrip:(...args)=>({...get(...args),country:'Japan'})};
      assert.equal(f.reader.snapshot().localCurrency,'JPY');
    } else if(cause==='lost finance projection'){
      f.win.TravelMateCloud={...f.cloud,budgetProjectionState:()=> 'restricted'};
      assert.equal(f.reader.snapshot().mode,'restricted');
    } else f.win.TravelMateBudgetRead={...f.reader};
    assert.equal(await f.complete(),0);
    assert.equal(f.read(),prior);
  });
}

for(const tab of ['15','32'])test('A4 mounted '+tab+' observes trusted peer EUR quotes and ignores payloads',async t=>{
  const b=await openBudget(t,{row:{country:'Czechia'}});
  if(tab==='32') {
    b.show(tab);
    b.fill({fxAmount:100});await b.field('fxAmount').emit('input');
  }
  const rendered=()=>b.at(tab==='15'?'[data-b15-limit]':'.b40-result').textContent;
  const initial=rendered();
  b.setQuote({...quote,rates:{...quote.rates,CZK:20}});
  const update={type:'storage',key:'travelmate-eur-rates:CZK',isTrusted:true,storageArea:b.win.localStorage,
    newValue:JSON.stringify({...quote,rates:{CZK:7,ILS:100}})};
  for (const other of [{isTrusted:false},{storageArea:{}},{key:'travelmate-eur-rates:JPY'},{key:'any'}]){
    b.win.dispatchEvent({...update,...other});
    assert.equal(rendered(),initial);
  }
  b.win.dispatchEvent(update);
  assert.notEqual(rendered(),initial);
  if(tab==='32'){
    assert.match(rendered(),/1 CZK = 0\.2 ILS/);assert.equal(b.field('fxAmount').value,'100');
    assert.equal(b.field('direction').value,'CZK:ILS');
  } else assert.ok(rendered().includes(b.reader.money(1500,'CZK')));
  b.setQuote(null);b.win.dispatchEvent({...update,newValue:null});
  if(tab==='32')assert.equal(b.at('.b40-result').dataset.quoteState,'unavailable');
  else assert.match(rendered(),/אינה זמינה/);
  assert.equal(b.server.writes.length,0);
});
test('A4 shared FX writer cannot save while the same currency commit is outstanding',async t=>{
  const f=await delayedFx(t,'2026-12-16');
  await f.nav.locks.request(f.key,{mode:'exclusive'},async()=>{
    const prior=f.read();
    f.final=f.complete();
    await settle();
    assert.equal(f.read(),prior);
    f.storage.set(f.key,JSON.stringify({...quote,rates:{...quote.rates,CZK:30}}));
  });
  assert.equal(await f.final,0);
  assert.equal(f.reader.snapshot().limit,2250);
});

test('A4 account loss while waiting for the FX commit lock drops the write',async t=>{
  const f=await delayedFx(t,quote.date), before=f.read();
  await f.nav.locks.request(f.key,{mode:'exclusive'},async()=>{
    f.final=f.complete();await settle();
    f.retire();
  });
  assert.equal(await f.final,0);assert.equal(f.read(),before);
});
test('A4 lock rejection does not retry or perform a fallback write',async t=>{
  const f=await delayedFx(t,quote.date), before=f.read();let calls=0;
  f.nav.locks={request:async()=>{calls++;throw Error('rejected');}};
  assert.equal(await f.complete(),0);assert.equal(calls,1);assert.equal(f.read(),before);
});
test('A4 a public rate still respects a later publication where Web Locks are unavailable',async t=>{
  const f=await delayedFx(t,'2026-12-16');
  f.nav.locks=undefined;f.setQuote(quote);
  const prior=f.read();
  assert.equal(await f.complete(),0);assert.equal(f.read(),prior);
});
