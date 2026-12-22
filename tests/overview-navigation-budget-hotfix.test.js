'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const custom = fs.readFileSync(path.join(root, 'assets', 'custom-trip.js'), 'utf8');
const nav = fs.readFileSync(path.join(root, 'assets', 'trip-redesign.js'), 'utf8');

test('Overview control-center arrows use canonical view navigation', () => {
  assert.match(nav, /\.overview-control-center a\[href\^="\#"\]/);
  assert.match(nav, /\.trip-home-actions a, \.overview-control-center a, \.places-hub-nav a/);
});

test('Overview budget uses a presentation currency instead of hardcoded EUR', () => {
  const start = custom.indexOf('  function renderOverviewBudget(');
  const end = custom.indexOf('\n  function ', start + 1);
  assert.ok(start >= 0 && end > start);
  const title = {closest:() => null}, meta = {append() {}};
  const map = {'[data-overview-budget-title]':title,'[data-overview-budget-meta]':meta};
  const root = {querySelector:selector => map[selector] || null};
  let model = {ownerId:'A',tripId:'T',mode:'amount',spent:12,limit:50,currency:'JPY',
    expensesReady:true,fxPending:false};
  let authority = true;
  const formats = [];
  const env = {
    window:{TravelMateBudgetRead:{snapshot:() => model,money:(amount,code) => {formats.push(code);return amount+' '+code;}}},
    document:{querySelectorAll:() => []},ownerBudgetCurrent:() => authority
  };
  const render = require('node:vm').runInNewContext(custom.slice(start,end)+'\nrenderOverviewBudget',env);
  render(root,{id:'T',ownerId:'A'});
  assert.equal(title.textContent,'12 JPY');
  assert.match(meta.textContent,/50 JPY/);
  model = {...model,currency:'ILS'};
  render(root,{id:'T',ownerId:'A'});
  assert.equal(title.textContent,'12 ILS');
  assert.deepEqual(formats,['JPY','JPY','ILS','ILS']);
  render(root,{id:'T',ownerId:'B'});
  assert.notEqual(title.textContent,'12 ILS');
  assert.equal(meta.textContent,'');
  authority = false;
  render(root,{id:'T',ownerId:'A'});
  assert.equal(formats.length,4);
});
