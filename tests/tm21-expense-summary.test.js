'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const contextSource=fs.readFileSync('assets/trip-context.js','utf8');
const analyticsSource=fs.readFileSync('assets/trip-analytics.js','utf8');
function loadAnalytics(){const window={dispatchEvent(){}};const sandbox={window,Date,Object,Number,String,Array,Math,URL,Set,CustomEvent:function(type){this.type=type}};vm.runInNewContext(contextSource,sandbox);vm.runInNewContext(analyticsSource,sandbox);return window.TravelMateTripAnalytics}
// Four original, unmodified PR 170 regression tests from 45b6d6f3695e26d80cc50f1bac57b6c8a1babc63.

function loadReplay(analytics){
  const window={addEventListener(){},TravelMateEvents:null,TravelMateTripAnalytics:analytics};
  const document={readyState:'loading',addEventListener(){},getElementById(){return null}};
  vm.runInNewContext(fs.readFileSync('assets/trip-replay.js','utf8'),{window,document,URLSearchParams,Date,Object,Number,String,Array,Math,Intl,setTimeout(){}});
  return window.TravelMateTripReplay;
}
const invalidAmounts=[undefined,null,'','  \t\n',true,false,[],[5],{},NaN,Infinity,-Infinity,'NaN','Infinity',-1,'-2'];
function expenseRecords(amounts,date='2026-10-01'){
  return amounts.map((amount,index)=>Object.freeze({id:'validity-'+index,amount,currency:'EUR',category:'אוכל/קפה',date}));
}
function plain(value){return JSON.parse(JSON.stringify(value))}

test('Expense validity rejects coercible non-money values individually in Analytics and Replay fallback',()=>{
  const analytics=loadAnalytics(),fallback=loadReplay();
  for(const amount of invalidAmounts){
    const trip={expenses:expenseRecords([amount])};
    const data=analytics.build(trip),replay=fallback.build(trip);
    assert.equal(data.expenses.count,0,'Analytics accepted '+String(amount));
    assert.deepEqual(plain(data.expenses.totals),{});
    assert.equal(data.expenses.status,'unknown');
    assert.equal(data.status.expenses,'unknown');
    assert.equal(data.summaryDays.length,0);
    assert.equal(replay.expenses,0,'Replay accepted '+String(amount));
    assert.equal(replay.expenseLabels.length,0);
    assert.equal(replay.expenseLabel,'');
    assert.equal(replay.expenseCurrency,'');
  }
});

test('Expense validity keeps finite numeric strings, zero, currency policy, categories and daily counts aligned without mutation',()=>{
  const expenses=[...expenseRecords([0,'0',5,' 2.5 ','1e1','0x10']),...expenseRecords(invalidAmounts,'2026-10-02'),
    Object.freeze({amount:7,currency:'ILS',category:'קניות/מזכרות',date:'2026-10-02'}),
    Object.freeze({amount:3,currency:'??',category:'אחר',date:'2026-10-02'}),null,false,0];
  Object.freeze(expenses);
  const trip=Object.freeze({expenses}),before=structuredClone(trip),analytics=loadAnalytics(),data=analytics.build(trip);
  assert.equal(data.expenses.count,8);
  assert.deepEqual(plain(data.expenses.totals),{EUR:33.5,ILS:7,UNKNOWN:3});
  assert.equal(data.expenses.status,'confirmed');
  assert.equal(data.status.expenses,'confirmed');
  assert.deepEqual(plain(data.expenses.categories).map(x=>[x.name,x.count]),[['אוכל',6],['אחר',1],['קניות',1]]);
  assert.deepEqual(plain(data.expenses.days),[{date:'2026-10-01',count:6,totals:{EUR:33.5}},{date:'2026-10-02',count:2,totals:{ILS:7,UNKNOWN:3}}]);
  assert.deepEqual(plain(data.summaryDays).map(x=>[x.date,x.expenseCount,x.expenseTotals]),[['2026-10-01',6,{EUR:33.5}],['2026-10-02',2,{ILS:7,UNKNOWN:3}]]);
  for(const api of [loadReplay(analytics),loadReplay()]){
    const replay=api.build(trip);
    assert.equal(replay.expenses,8);
    assert.equal(replay.expenseTotal,0);
    assert.equal(replay.expenseLabels.length,3);
    assert.match(replay.expenseLabel,/מטבע לא ידוע/);
    assert.match(api.narrative(replay),/נרשמו 8 הוצאות/);
  }
  assert.deepEqual(trip,before);
});

test('Expense validity preserves verified numeric and string zero, but empty summaries never fall back to rejected raw expenses',()=>{
  for(const amount of [0,'0']){
    const trip={expenses:expenseRecords([amount])},analytics=loadAnalytics(),data=analytics.build(trip);
    assert.equal(data.expenses.count,1);
    assert.equal(data.expenses.totals.EUR,0);
    assert.equal(data.status.expenses,'confirmed');
    for(const api of [loadReplay(analytics),loadReplay()]){
      const replay=api.build(trip);
      assert.equal(replay.expenses,1);
      assert.equal(replay.expenseTotal,0);
      assert.equal(replay.expenseCurrency,'EUR');
      assert.equal(replay.expenseLabels.length,1);
    }
  }
  const analytics={build(){return {expenses:{count:0,totals:{},status:'unknown'},status:{expenses:'unknown'}}}};
  const replay=loadReplay(analytics).build({expenses:expenseRecords([5,true,null])});
  assert.equal(replay.expenses,0);
  assert.equal(replay.expenseLabels.length,0);
  assert.equal(replay.expenseTotal,0);
  assert.equal(replay.expenseCurrency,'');
});

test('All-invalid expenses produce no expense narrative or daily amounts while completed visits remain visible',()=>{
  const trip={expenses:expenseRecords(invalidAmounts),activities:[{date:'2026-10-01',done:true,title:'Museum'}]},analytics=loadAnalytics(),data=analytics.build(trip);
  assert.equal(data.expenses.count,0);
  assert.equal(data.expenses.categories.length,0);
  assert.equal(data.expenses.days.length,0);
  assert.equal(data.summaryDays[0].completedVisits,1);
  assert.equal(data.summaryDays[0].expenseCount,0);
  assert.deepEqual(plain(data.summaryDays[0].expenseTotals),{});
  for(const api of [loadReplay(analytics),loadReplay()]){
    const replay=api.build(trip);
    assert.equal(replay.expenses,0);
    assert.doesNotMatch(api.narrative(replay),/נרשמו .* הוצאות/);
  }
});

// The Memories summary and its local prompt must agree with the PR 170 financial guard.
const experienceSource = fs.readFileSync('assets/trip-experience.js', 'utf8');
function section(from, to) {
  const start = experienceSource.indexOf(from);
  const end = experienceSource.indexOf(to, start + from.length);
  assert.ok(start !== -1 && end > start, from);
  return experienceSource.slice(start, end);
}
function memoriesSummary(expenses, actor = 'A', current = true) {
  const trip = {id:'T',ownerId:'A',city:'Test'};
  const state = {trip, expenses, memories:[], localCurrency:'EUR', rates:{USD:2}};
  const ctx = {state, money:amount => 'EUR=' + amount,
    experienceContext:() => ({userId:actor,trip}), experienceIsCurrent:()=>current};
  vm.runInNewContext(section('function expenseInEuros(', 'function renderExpenseList(') +
    section('function canUseExperienceSummary(', 'async function init('),ctx);
  return {text:ctx.summaryText(), prompt:ctx.buildSummaryPrompt()};
}
test('Memories omits all-invalid expenses from the count, amount and local prompt', () => {
  const bad = Object.freeze(expenseRecords(invalidAmounts).map(o => Object.freeze({...o,category:'invalid-row'})));
  const got = memoriesSummary(bad);
  assert.doesNotMatch(got.text,/נרשמו|EUR=/);
  assert.doesNotMatch(got.prompt,/invalid-row/);
});
test('invalid amounts never change Memories totals or enter the local prompt', () => {
  const items = Object.freeze([
    {amount:true, currency:'EUR', category:'invalid-row'}, {amount:[4],currency:'EUR',category:'invalid-row'},
    {amount:'0',currency:'EUR',category:'zero'}, {amount:'12.5',currency:'EUR',category:'lunch'},
    {amount:5,currency:'USD',category:'bus'}, {amount:-3,currency:'EUR',category:'invalid-row'}
  ].map(Object.freeze));
  const before = structuredClone(items);
  const got = memoriesSummary(items);
  assert.match(got.text,/נרשמו 3 הוצאות/);
  assert.match(got.text,/EUR=15\./);
  assert.doesNotMatch(got.prompt,/invalid-row/);
  assert.match(got.prompt,/zero 0 EUR.*lunch 12\.5 EUR.*bus 5 USD/);
  assert.deepEqual(items, before);
});
test('missing records cannot break the remaining valid summary', () => {
  const got = memoriesSummary([null,undefined,{amount:0,category:'free',currency:'EUR'}]);
  assert.match(got.text,/נרשמו 1 הוצאות/);
  assert.match(got.text,/EUR=0\./);
  assert.match(got.prompt,/free 0 EUR/);
});
test('valid amounts including numeric strings and zero agree with the analytics count', () => {
  const items = expenseRecords([0, '0', '  5.25 ', 10, '1e2']);
  const expected = loadAnalytics().summarizeExpenses(items);
  const got = memoriesSummary(items);
  assert.ok(got.text.includes('נרשמו ' + expected.count + ' הוצאות'));
  assert.ok(got.text.includes('EUR=' + expected.totals.EUR));
});
test('a shared or retired account never reads amounts when composing a summary', () => {
  const items = [{get amount() { throw Error('read private amount'); }}];
  assert.deepEqual(memoriesSummary(items, 'B'), {text:'Test',prompt:''});
  assert.deepEqual(memoriesSummary(items, 'A', false), {text:'',prompt:''});
});
