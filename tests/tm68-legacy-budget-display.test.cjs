'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/trip-experience.js','utf8');
const begin=source.indexOf('  function budgetEditorEuros('),end=source.indexOf('  function createTotalBudgetEditor(',begin);
const update=source.slice(source.indexOf('  function updateTotalBudgetEditor('),source.indexOf('  function createCurrencyConverter('));
const now=Date.now(),date=new Date(now).toISOString().slice(0,10);
function view(currency,amount,rates={},extra={}){
 const form={total:{value:'previous'},elements:{budgetMode:{}},classList:{toggle(){}}};
 const state={localCurrency:currency,trip:{budget:amount,budgetSpecified:true},budgetUnlimited:false,rates,rateDate:date,rateRetrievedAt:now,rateSource:'Controlled fixture',...extra};
 const ctx={state,document:{querySelector:()=>form,activeElement:null},navigator:{onLine:true},experienceBudgetDeclared:()=>true,localFromEuros:e=>e*Number(rates[currency]||0)};
 vm.runInNewContext(source.slice(begin,end)+update+'\nupdateTotalBudgetEditor();',ctx);
 return form.total.value;
}
test('legacy budget display preserves fractional EUR values and the input accepts decimals',()=>{
 assert.equal(Number(view('EUR',125.75)),125.75);
 assert.match(source,/name="total" type="number" min="0" step="any"/);
});
test('missing FX leaves a positive foreign budget input blank rather than substituting an EUR amount',()=>{
 assert.equal(view('CZK',500,{}),'');
});
test('valid current foreign quote preserves fractional entered amount and true zero remains zero',()=>{
 assert.equal(Number(view('CZK',10.02,{CZK:25})),250.5);
 assert.equal(Number(view('CZK',0,{})),0);
});
test('stale, estimated or malformed FX cannot prefill a saveable foreign amount',()=>{
 assert.equal(view('CZK',500,{CZK:25},{rateRetrievedAt:now-43200001}),'');
 assert.equal(view('CZK',500,{CZK:25},{rateEstimated:true}),'');
 assert.equal(view('CZK',500,{CZK:true}),'');
});
