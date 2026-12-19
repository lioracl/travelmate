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

function charts(frame={},amount=10,localCurrency='EUR',rates={}){
  const host={},copy={},bars={querySelectorAll:()=>[]};
  const summary={children:[0,1,2].map(()=>({insertAdjacentHTML(_,text){this.text=text;}})),closest:()=>null};
  const bar={style:{}},label={},caption={},classes={};
  const meter={classList:{toggle:(k,v)=>{classes[k]=v;}},querySelector:q=>q==='strong'?label:q==='small'?caption:bar,
    setAttribute(k,v){this[k]=v;}};
  const nodes={'[data-budget-chart-bars]':bars,'[data-budget-chart-summary]':summary,'[data-budget-hero-meter]':meter,
    '#budget .budget-hero>div:first-child':copy};
  const sectionNode={querySelector:()=>host,classList:{toggle(){}}};
  const trip={budget:0,budgetSpecified:true,budgetUnlimited:false,...frame};
  const state={trip,budgetUnlimited:trip.budgetUnlimited,expenses:[{...eur,amount}],budgetCategories:[],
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
