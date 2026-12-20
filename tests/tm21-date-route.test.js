'use strict';
// PR 183's dialog contract, exercised against the current home writer.
// Use the installed event handlers. The account, DOM and storage boundary are synthetic.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const home = fs.readFileSync(path.join(__dirname, '../assets/home.js'), 'utf8');
function between(start, stop) {
  const a = home.indexOf(start);
  const b = home.indexOf(stop, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return home.slice(a, b);
}
const implementation = [
  between('var cloud = window.TravelMateCloud;', 'var reconcileCreationSession ='),
  between('function daysBetween(', '\n'),
  between('async function saveHomeTripChange(', "document.addEventListener('click', async function (event)")
].join('\n');

function events() {
  const listeners = new Map();
  return {
    addEventListener(k, fn) {
      if (!listeners.has(k)) listeners.set(k, new Set());
      listeners.get(k).add(fn);
    },
    removeEventListener(k, fn) { listeners.get(k)?.delete(fn); },
    emit(k, event = {}) { return Promise.all([...listeners.get(k) || []].map(fn => fn(event))); }
  };
}
function openEditor({hold, previewOnly = false, flags = {}} = {}) {
  const location = {href:'https://local.invalid/?screen=01'};
  const opening = location.href;
  const original = {id:'trip-1', ownerId:'A', start:'2028-03-23', end:'2028-03-26', days:4,...flags};
  let user = 'A', generation = 9, nav, pane, notice = 0, refreshed = 0;
  const calls = [], writes = [];
  const cloud = {
    currentUserId: () => user, currentIdentityGeneration: () => generation,
    cacheChangeType: key => key === 'travelmate-active-user' ? 'account' : 'other',
    async editOwnedHomeFields(row, fields, actor, epoch, valid, wait) {
      calls.push({actor, epoch, id:row.id, owner:row.ownerId, wait});
      if (hold) await hold;
      if (!valid()) return {saved:false};
      writes.push({...fields});
      return {saved:true};
    },
    upsertLocalTrip() { throw new Error('unexpected unbound cache write'); }
  };
  const window = {
    ...events(), TravelMateCloud:cloud, TravelMateHomeNavigation:{bind(fn) { nav = fn; fn(); }},
    dispatchEvent(event) { if (event.type === 'travelmate:home-date-edit-retired') notice++; return true; }
  };
  const candidate = previewOnly ? {bind:()=>({}), verify(){}, edit(row, delta, valid) {
    if (valid()) writes.push({...delta}); return {remote:'ACK'};
  }} : null;
  const document = {
    ...events(), body:{classList:{add(){},remove(){}}, appendChild(el) { pane = el; el.isConnected = true; }},
    getElementById: () => ({prepend(n) { n.isConnected = true; }}), querySelectorAll: () => [],
    createElement(tag) {
      if (tag === 'div') return {dataset:{}, setAttribute(){}};
      const save = {...events(),disabled:false}, cancel = events(), error = {};
      const editor = {
        ...events(), get isConnected() { return el.isConnected; },
        elements:{start:{value:'2028-03-24',focus(){}}, end:{value:original.end}},
        querySelector(q) { return q.endsWith('-save') ? save : q.endsWith('-error') ? error : cancel; }
      };
      const el = {...events(),editor,save,cancel,error, querySelector:()=>editor, remove() { el.isConnected = false; }};
      return el;
    }
  };
  const context = {
    location,window,document,candidate,
    CustomEvent:class { constructor(type) { this.type = type; } },
    escapeText:String, tripFromHomeCard:()=>null, hydrateCachedTrips() { refreshed++; }
  };
  vm.runInNewContext(implementation,context);
  context.currentSession = {user:{id:user}};
  context.editTripDates(original);
  const dialog = pane;
  return {
    dialog, writes, calls, window, opening, location, nav,
    submit: () => dialog.editor.emit('submit',{preventDefault(){}}),
    switchTo(id) { user = id; generation++; },
    openAnother: () => context.editTripDates({...original,id:'trip-2'}),
    refreshed:()=>refreshed, notices:()=>notice
  };
}

for (const kind of ['hashchange','screen','round-trip','before-route-event']) {
  test('older date form cannot submit after ' + kind, async () => {
    const h = openEditor();
    h.location.href = kind === 'hashchange' ? h.opening + '#archive' : 'https://local.invalid/?screen=19';
    if (kind === 'hashchange') await h.window.emit(kind);
    if (kind === 'screen' || kind === 'round-trip') h.nav();
    if (kind === 'round-trip') { h.location.href = h.opening; h.nav(); }
    await h.submit();
    assert.equal(h.calls.length, 0);
    assert.equal(h.writes.length, 0);
    assert.equal(h.dialog.isConnected, false);
    assert.equal(h.refreshed(), 0);
  });
}
for (const kind of ['popstate','pagehide','storage','cancel','replacement','A-B-A','identity-event']) {
  test('retained date form stays inert on ' + kind, async () => {
    const h = openEditor();
    if (kind === 'A-B-A') { h.switchTo('B'); h.switchTo('A'); }
    else if (kind === 'identity-event') {
      h.switchTo('B'); await h.window.emit('travelmate:account-context-changed');
      assert.equal(h.notices(), 1);
    } else if (kind === 'replacement') h.openAnother();
    else if (kind === 'cancel') await h.dialog.cancel.emit('click');
    else await h.window.emit(kind,{key:'travelmate-active-user'});
    await h.submit();
    assert.equal(h.calls.length, 0);
    assert.equal(h.dialog.isConnected, false);
  });
}
test('same-route refresh and double submit preserve one owned date change', async () => {
  const h = openEditor();
  h.nav();
  await h.window.emit('travelmate:account-context-changed',{detail:{storageReady:true}});
  await Promise.all([h.submit(), h.submit()]);
  assert.deepEqual(h.calls,[{actor:'A',epoch:9,id:'trip-1',owner:'A',wait:false}]);
  assert.deepEqual(h.writes,[{start:'2028-03-24',end:'2028-03-26'}]);
  assert.equal(h.refreshed(), 1);
  assert.equal(h.dialog.isConnected, false);
});
for (const kind of ['route','A-B-A']) test('pending writer checks freshness again after ' + kind, async () => {
  let release;
  const h = openEditor({hold:new Promise(resolve => { release = resolve; })});
  const result = h.submit();
  assert.equal(h.calls.length,1);
  if (kind === 'route') { h.location.href += '#away'; h.nav(); h.location.href = h.opening; h.nav(); }
  else { h.switchTo('B'); h.switchTo('A'); }
  release(); await result;
  assert.equal(h.writes.length,0);
  assert.equal(h.refreshed(),0);
});
test('existing home admission path keeps its own route guard', async () => {
  const h = openEditor({previewOnly:true});
  h.location.href += '#changed';
  await h.submit();
  assert.deepEqual(h.writes,[]);
  assert.equal(h.calls.length,0);
});

for (const flag of ['deleted','deletedAt','deleted_at','deletePending']) {
  test('Home date editor never opens a tombstoned trip: '+flag, () => {
    const h = openEditor({flags:{[flag]:true}});
    assert.equal(h.dialog,undefined);
    assert.equal(h.notices(),1);
    assert.equal(h.calls.length,0);
  });
}
