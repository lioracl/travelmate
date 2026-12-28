'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
function read(relative) { return fs.readFileSync(path.join(root, relative), 'utf8'); }
const js = fs.readFileSync(path.join(root, 'assets', 'trip-experience.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'assets', 'trip-experience.css'), 'utf8');
const customTrip = fs.readFileSync(path.join(root, 'assets', 'custom-trip.js'), 'utf8');
const glass = fs.readFileSync(path.join(root, 'assets', 'readable-glass.css'), 'utf8');

test('Budget Back cancels receipt selection before the draft and the filtered list', async t => {
  const {openBudget,settle}=require('./tm22/budget-runtime.cjs');
  const b=await openBudget(t,{offline:true});
  const views=[];
  b.win.history={state:{travelMateTrip:true,travelMateView:'budget'}};
  b.win.TravelMateHistory={
    pushOverlay(name,close){assert.equal(name,'budget-subview');views.push(close);}
  };
  async function back(){
    assert.equal(views.length,1);
    views.pop()();
    await settle();
  }
  b.show('list');
  const sort=b.field('expenseSort');
  sort.value='oldest';await sort.emit('change');
  await b.at('[data-b40-key="add70"]').emit('click');
  b.fill({amount:'48.17',note:'third night'});
  await b.at('[data-b40-key="receipt"]').emit('click');
  assert.ok(b.at('[data-b40-key="cancel-receipt"]'));
  await back();
  assert.equal(b.field('amount').value,'48.17');
  assert.equal(b.field('note').value,'third night');
  assert.equal(b.win.document.activeElement,b.at('[data-b40-key="receipt"]'));
  await back();
  assert.equal(b.field('expenseSort').value,'oldest');
  assert.equal(b.win.document.activeElement,b.at('[data-b40-key="add70"]'));
  await back();
  assert.equal(views.length,0);
  assert.ok(b.at('[data-b15-action="list"]'));
  assert.equal(b.field('amount'),null);
});

async function newReceiptDraft(t) {
  const {openBudget}=require('./tm22/budget-runtime.cjs');
  const b=await openBudget(t,{offline:true});
  b.entry();
  await b.at('[data-b40-key="receipt"]').emit('click');
  const file=b.slot.querySelectorAll('input').find(n=>n.type==='file'&&!n.getAttribute('capture'));
  file.files=[new File(['%PDF-1.5 fixture'],'synthetic-receipt.pdf',{type:'application/pdf'})];
  await file.emit('change');
  await b.slot.querySelectorAll('button').find(n=>n.textContent.includes('שמירת הקבלה')).emit('click');
  return b;
}

for (const marker of ['stagedReceipt','localKey']) test('A failed receipt stage cannot be detached or saved twice: '+marker,async t=>{
  const b=await newReceiptDraft(t);
  let attempts=0;
  b.win.TravelMateFeatures.ensureExpenseService=async()=>({create:()=>({
    async saveExpense(context,attempt){
      ++attempts;
      attempt[marker]=marker==='localKey'?'synthetic':{localKey:'synthetic'};
      throw new Error('RECEIPT_JOURNAL_TRANSITION_PENDING');
    }
  })});
  await b.submit();
  const detach=b.at('[data-b40-key="discard-draft-receipt"]');
  assert.match(b.status(),/לא ניתן לאמת את מצב הקבלה/);
  assert.doesNotMatch(b.slot.textContent,/הקובץ טרם נשמר/);
  assert.equal(detach.disabled,true);
  assert.equal(b.at('[data-b40-key="receipt"]').disabled,true);
  await detach.emit('click');
  await b.submit();
  assert.equal(attempts,1);
  assert.equal(b.disk().expenses.length,0);
  assert.equal(b.server.writes.length,0);
});

test('An unadmitted new receipt can be explicitly detached without saving or losing the expense draft', async t => {
  const {values,settle}=require('./tm22/budget-runtime.cjs');
  const b=await newReceiptDraft(t);
  await b.submit();await settle();
  assert.match(b.status(),/לא ניתן לשמור קבלה/);
  assert.equal(b.disk().expenses.length,0);
  await b.at('[data-b40-key="discard-draft-receipt"]').emit('click');
  assert.match(b.status(),/ההוצאה טרם נשמרה/);
  assert.equal(b.disk().expenses.length,0);
  for (const key of ['note','date','amount','currency','category']) assert.equal(b.field(key).value,String(values[key]));
  await b.submit();await settle();
  const expenses=b.disk().expenses;
  assert.equal(expenses.length,1);
  assert.equal(expenses[0].amount,values.amount);
  assert.ok(!Object.entries(expenses[0]).some(([key,v])=>/^receipt/i.test(key)&&v));
  assert.equal(b.server.writes.length,0);
});

test('Budget V2 supports limited and unlimited modes explicitly', () => {
  assert.match(js, /value="limited"/);
  assert.match(js, /value="unlimited"/);
  assert.match(js, /state\.budgetUnlimited/);
  assert.match(js, /ללא הגבלה/);
});

test('Budget V2 smart summary exposes required spending signals', () => {
  assert.match(js, /data-budget-smart-summary/);
  assert.match(js, /הוצא עד עכשיו/);
  assert.match(js, /ממוצע ליום/);
  assert.match(js, /קטגוריה מובילה/);
  assert.match(js, /אפשר להוציא ליום/);
  assert.match(js, /ההוצאה המשוערת לכל הטיול/);
});

test('unlimited mode uses spending-tracking language instead of remaining-budget language', () => {
  assert.match(js, /מעקב הוצאות ללא תקרה/);
  assert.match(js, /כמה הוצאתי עד עכשיו\?/);
  assert.match(js, /state\.budgetUnlimited/);
});

test('Budget V2 exposes real overrun instead of zero remaining', () => {
  assert.match(js, /overrunEuros/);
  assert.match(js, /חריגה מהתקציב/);
  assert.match(js, /budget-overrun-active/);
  assert.match(js, /meterPercent = Math\.min\(100, Math\.max\(0, usedPercent\)\)/);
  assert.match(customTrip, /is-over-budget',!!model && model\.remaining!==null && model\.remaining<0/);
  assert.match(customTrip, /is-over-budget/);
});

test('Budget overrun styling uses semantic error tokens', () => {
  assert.match(css, /budget-overrun-card/);
  assert.match(css, /is-over-budget/);
  assert.match(css, /var\(--tm-error\)/);
  assert.match(glass, /budget-card\.is-over-budget/);
  assert.match(glass, /var\(--tm-error\)/);
});

test('currency converter is promoted directly below the smart budget summary', () => {
  assert.match(js, /smartSummary\.insertAdjacentElement\('afterend', card\)/);
  assert.match(js, /המרת מטבע מהירה/);
});

test('Budget persistence delegates to the canonical Trip Store', () => {
  assert.match(js, /window\.TravelMateTripStore/);
  assert.match(js, /store\.saveTripFields\(draft, experienceBaseline/);
});

test('Budget V2 summary styling stays in the feature stylesheet and uses semantic tokens', () => {
  assert.match(css, /Budget V2 smart spending summary/);
  assert.match(css, /#budget \.budget-smart-summary/);
  assert.match(css, /var\(--tm-card-bg\)/);
  assert.match(css, /var\(--tm-text-primary\)/);
  assert.doesNotMatch(css, /--tm-card-bg-main|--tm-shadow-card|--tm-control-bg|--tm-border-strong|--tm-card-bg-interactive/);
});

test('Overview exposes direct lazy access to the quick currency converter', () => {
  const html = read('trip/custom/index.html');
  const redesign = read('assets/trip-redesign.js');
  assert.match(html, /data-budget-converter-open/);
  assert.match(html, />המרת מטבע</);
  assert.match(redesign, /TravelMateFeatures\.load\('budget'\)/);
  assert.match(redesign, /\[data-currency-converter\] \[data-converter-amount\]/);
});

test('zero spending is rendered as a valid converted amount once rates are ready', () => {
  assert.match(js, /function currencyConversionReady\(from, to\)/);
  assert.match(js, /summaryConversion\.textContent = currencyConversionReady\('EUR', state\.secondaryCurrency\)/);
  assert.match(js, /result\.innerHTML = currencyConversionReady\(from, to\)/);
  assert.doesNotMatch(js, /summaryConversion\.textContent = secondaryTotal \?/);
  assert.doesNotMatch(js, /result\.innerHTML = converted \?/);
});

test('pre-trip expenses count as spent without becoming a fake daily pace projection', () => {
  function extractFunction(name) {
    const match = js.match(new RegExp('  function ' + name + '\\(\\) \\{[\\s\\S]*?\\n  \\}'));
    assert.ok(match, 'expected to extract ' + name);
    return match[0];
  }

  const context = {
    state: {
      trip: {
        start: '2099-01-01',
        end: '2099-01-05',
        days: 5,
        budget: 1000
      },
      expenses: [
        { amount: 250, currency: 'EUR', category: 'לינה', date: '2098-12-20' }
      ],
      budgetUnlimited: false
    },
    localDateValue: () => '2098-12-20',
    expenseInEuros: (expense) => Number(expense.amount || 0),
    budgetExpenseTotals: () => ({})
  };

  vm.runInNewContext(
    extractFunction('budgetTiming') + '\n' +
    extractFunction('budgetSmartMetrics') + '\n' +
    'result = budgetSmartMetrics();',
    context
  );

  assert.equal(context.result.timing.tripStarted, false);
  assert.equal(context.result.spentEuros, 250);
  assert.equal(context.result.averageEuros, 0);
  assert.equal(context.result.projectedEuros, 250);
});

test('completed trips stop projecting future daily spend', () => {
  function extractFunction(name) {
    const match = js.match(new RegExp('  function ' + name + '\\(\\) \\{[\\s\\S]*?\\n  \\}'));
    assert.ok(match, 'expected to extract ' + name);
    return match[0];
  }

  const context = {
    state: {
      trip: {
        start: '2000-01-01',
        end: '2000-01-05',
        days: 5,
        budget: 1000
      },
      expenses: [
        { amount: 600, currency: 'EUR', category: 'אוכל', date: '2000-01-03' }
      ],
      budgetUnlimited: false
    },
    localDateValue: () => '2026-09-27',
    expenseInEuros: (expense) => Number(expense.amount || 0),
    budgetExpenseTotals: () => ({})
  };

  vm.runInNewContext(
    extractFunction('budgetTiming') + '\n' +
    extractFunction('budgetSmartMetrics') + '\n' +
    'result = budgetSmartMetrics();',
    context
  );

  assert.equal(context.result.timing.tripEnded, true);
  assert.equal(context.result.timing.remainingDays, 0);
  assert.equal(context.result.spentEuros, 600);
  assert.equal(context.result.projectedEuros, 600);
  assert.equal(context.result.safeTodayEuros, 0);
  assert.match(js, /יתרה סופית לאחר סיום הטיול/);
  assert.match(js, /הטיול הסתיים/);
});

test('currency source exposes a stale-cache fallback contract', () => {
  assert.match(js, /function applyCachedRates\(cached, stale\)/);
  assert.match(js, /present\(cached, true\)/);
  assert.match(js, /state\.rateStale = Boolean\(cached && stale\)/);
  assert.match(js, /שער שמור מהמכשיר/);
});



test('prior currency cache remains an estimate, never a new priced budget when providers fail', async t => {
  const {openBudget,quote,fixed}=require('./tm22/budget-runtime.cjs');
  const f=await openBudget(t,{quote:{...quote,date:'2026-12-16',savedAt:fixed-86400000}});
  let attempts=0;
  f.win.document.currentScript={dataset:{travelmateFxOnly:'true'}};
  f.win.fetch=async()=>{attempts++;throw Error('synthetic offline provider');};
  f.load('assets/trip-experience.js');
  await f.win.TravelMateFx.refreshBudget();
  const snap=f.reader.snapshot();
  assert.equal(attempts,3);
  assert.equal(snap.fxQuoteStatus,'estimated');
  assert.equal(snap.fxEstimate.rates.CZK,quote.rates.CZK);
  assert.equal(snap.quote,null);
  f.configure();await f.submit();
  assert.equal(f.server.writes.length,0);
});
