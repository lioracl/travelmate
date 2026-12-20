'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', 'assets', file), 'utf8');
const clone = value => JSON.parse(JSON.stringify(value));
const flush = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve;
  const promise = new Promise(yes => { resolve = yes; });
  return {promise, resolve};
}
class DetailEvent extends Event {
  constructor(type, options = {}) { super(type, options); this.detail = options.detail; this.persisted = options.persisted; }
}
class Element extends EventTarget {
  constructor() {
    super();
    this.children = [];
    this.controls = new Map();
    this.dataset = {};
    this.style = {setProperty() {}};
    this.classList = {contains: () => false, toggle() {}, remove() {}, add() {}};
    this.isConnected = true;
  }
  setAttribute() {}
  removeAttribute() {}
  appendChild(node) { node.parentNode = this; this.children.push(node); return node; }
  insertBefore(node) { return this.appendChild(node); }
  querySelector(selector) {
    if (!this.controls.has(selector)) this.controls.set(selector, new Element());
    return this.controls.get(selector);
  }
  set innerHTML(value) { this.markup = value; }
  get innerHTML() { return this.markup || ''; }
}
function row(owner, id = 'travel', name = owner + '-note') {
  return {
    id, ownerId: owner, cloudRevision: 7, budget: 50, activities: [{id: 'walk'}],
    lodging: [{id: 'hotel'}], expenses: [{id: 'dinner', receiptLocalKey: 'fixture-key'}],
    syncStatus: 'pending', syncMutationId: 'fixture-pending',
    aiNotes: [{id: name, question: name, answer: '**safe** &lt;img src=x&gt;', createdAt: '2026-10-20T00:00:00Z'}]
  };
}

function boot({view = 'documents', owner = 'A', rows = [row('A')], ready, vaultGate} = {}) {
  let actor = 'A', generation = 1, trips = clone(rows);
  const requests = [], writes = [], copies = [], emitted = [];
  const win = new EventTarget(), doc = new EventTarget(), body = new Element();
  const section = new Element(), list = section.appendChild(new Element());
  const archive = () => section.children.find(node => node.dataset.aiNotesArchive === '');
  let library;
  section.querySelector = selector => ({
    '[data-ai-notes-archive]': archive(), '.doc-list': list, '.vault-library': library
  })[selector] || null;
  doc.body = body;
  doc.documentElement = new Element();
  doc.getElementById = id => id === 'documents' ? section : null;
  doc.createElement = () => new Element();
  doc.querySelector = selector => selector === '.ai-orb' ? body.children.find(node => node.className === 'ai-orb') || null : null;
  const location = new URL('https://fixture.invalid/trip/custom/?id=travel');
  location.searchParams.set('view', view);
  if (owner !== null) location.searchParams.set('owner', owner);
  body.dataset.tripView = view;
  function emit(name, detail) { win.dispatchEvent(new DetailEvent(name, {detail})); }
  win.TravelMateCloud = {
    isAuthV2: () => true,
    currentUserId: () => actor,
    currentIdentityGeneration: () => generation,
    getLocalTrips: () => clone(trips),
    onAuthChange: async () => undefined,
    editTripFields: async (id, tripOwner, user, epoch, delay, edit) => {
      if (user !== actor || epoch !== generation) throw Error('AUTH_CONTEXT_CHANGED');
      const at = trips.findIndex(item => item.id === id && item.ownerId === tripOwner);
      if (at === -1) return null;
      const next = edit(clone(trips[at]));
      if (next === false) return clone(trips[at]);
      trips[at] = clone(next);
      writes.push(clone(next));
      return clone(next);
    }
  };
  if (ready) win.travelMateTripReady = ready;
  const storage = {getItem: () => null, setItem: () => assert.fail('unexpected direct storage write')};
  const context = vm.createContext({
    window: win, document: doc, location, navigator: {clipboard: {writeText: value => { copies.push(value); }}},
    localStorage: storage, sessionStorage: storage, URL, URLSearchParams, Event, CustomEvent: DetailEvent,
    console, setTimeout:()=>0, clearTimeout(){}, featureLoads: {}, readyFeatures: {}, loadStyle: async () => true, waitForSection: async () => true,
    loadTodayActivities: async () => true, loadPlanTravelIntelligence() {},
    fetch: () => assert.fail('unexpected network request'),
    loadSequence: async files => {
      for (const file of files) {
        requests.push(file);
        if (file === 'document-vault.js') {
          if (vaultGate) await vaultGate;
          library = section.appendChild(new Element());
          win.TravelMateDocuments = {refresh() {}};
        }
        if (file === 'ai-assistant.js') vm.runInContext(read(file), context, {filename: file});
      }
      return true;
    }
  });
  vm.runInContext(read('trip-store.js'), context, {filename: 'trip-store.js'});
  const app = read('app.js');
  function from(start, end) {
    const first = app.indexOf(start), last = app.indexOf(end, first);
    assert.ok(first !== -1 && last > first, start);
    return app.slice(first, last);
  }
  vm.runInContext(from('  var features={', '  function assetUrl(') +
    from('  function loadFeature(view){', '  function ensureLazyNavigation(') +
    from('  function activeView(){', '  if(isHomePage){'), context, {filename: 'app.js'});
  win.addEventListener('travelmate:ask-ai', () => emitted.push('ask-ai'));
  function go(next, newTrip = location.searchParams.get('id'), newOwner = location.searchParams.get('owner')) {
    location.searchParams.set('id', newTrip);
    if (newOwner === null) location.searchParams.delete('owner'); else location.searchParams.set('owner', newOwner);
    location.searchParams.set('view', next);
    body.dataset.tripView = next;
    emit('travelmate:viewchange', {view: next});
  }
  function click(handler, id, action) {
    return handler({target: {closest: selector => selector === '[data-ai-note-id]' ? {dataset: {aiNoteId: id}} :
      selector === '[data-' + action + '-ai-note]' ? {} : null}});
  }
  return {
    archive, emitted, writes, copies, requests, go, click, emit, win, location,
    load: name => context.loadFeature(name), all: () => clone(trips),
    scripts: () => vm.runInContext(read('ai-assistant.js'), context, {filename: 'ai-assistant.js'}),
    replace(next, notify = true) { trips = clone(next); if (notify) emit('travelmate:local-trips-updated'); },
    account(next, newRows, notify = true) {
      actor = next;
      generation++;
      if (newRows) trips = clone(newRows);
      if (notify) emit('travelmate:account-context-changed', {userId: next});
    }
  };
}
// Harness adapted from C338 tests/mate-notes-cold-entry-regression.test.cjs.
// Timers are inert. Exercise revocation using the current cloud lease notification.

function ownedArchive(options = {}) {
  const h = boot(options);
  const service = h.win.TravelMateCloud;
  let lease = {actor:'A', generation:1, lineage:'fixture', expiresAt:Date.now()+60000};
  const subscribers = new Set();
  service.currentSessionLease = () => lease;
  service.onSessionLeaseChange = fn => { subscribers.add(fn); return () => subscribers.delete(fn); };
  h.retire = () => { lease = null; [...subscribers].forEach(fn=>fn()); };
  return h;
}
test('owner lease lets a cold Documents entry render the existing escaped note exactly once', async () => {
  const h = ownedArchive();
  await Promise.all([h.load('documents'), h.load('documents')]);
  assert.ok(h.requests.indexOf('document-vault.js') < h.requests.indexOf('ai-assistant.js'));
  assert.equal(h.requests.filter(f => f === 'ai-assistant.js').length, 1);
  const archive = h.archive();
  assert.match(archive.innerHTML, /A-note/);
  assert.match(archive.innerHTML, /<strong>safe<\/strong> &lt;img src=x&gt;/);
  assert.doesNotMatch(archive.innerHTML, /<img src=x>/);
  assert.deepEqual(h.emitted, []);
  assert.deepEqual(h.writes, []);
  assert.equal(typeof archive.onclick, 'function');
  h.retire();
  assert.equal(archive.innerHTML, '');
  assert.equal(archive.onclick, null);
});
test('no lease still means no private owner copy on the Documents route', async () => {
  const h = boot();
  await h.load('documents');
  assert.doesNotMatch(h.archive().innerHTML, /A-note/);
  assert.equal(h.archive().onclick, null);
});
for (const [key, value] of [['id','second'], ['owner','B'], ['invite','x']]) {
  test('Notes honors canonical rejection of ambiguous or invited route: ' + key, async () => {
    const h = ownedArchive();
    h.location.searchParams.append(key, value);
    await h.load('documents');
    assert.doesNotMatch(h.archive().innerHTML, /A-note/);
    assert.deepEqual(h.writes, []);
    assert.deepEqual(h.copies, []);
  });
}
for (const marker of ['deletedAt', 'deleted_at', 'deletePending']) {
  test('a removed trip never restores its owner archive on cold entry: ' + marker, async () => {
    const h = ownedArchive({rows:[{...row('A'),[marker]:marker === 'deletePending' ? true : '2026-12-18T00:00:00Z'}]});
    await h.load('documents');
    assert.doesNotMatch(h.archive().innerHTML, /A-note/);
    assert.deepEqual(h.writes, []);
  });
}
test('a retained action refuses a late deletion before the storage event is delivered', async () => {
  const h = ownedArchive();
  await h.load('documents');
  assert.match(h.archive().innerHTML, /A-note/);
  const handler = h.archive().onclick;
  h.replace([{...row('A'),deleted_at:'2026-12-18T00:00:00Z'}], false);
  await h.click(handler, 'A-note', 'copy');
  assert.deepEqual(h.copies, []);
  h.emit('travelmate:local-trips-updated');
  assert.doesNotMatch(h.archive().innerHTML, /A-note/);
  assert.deepEqual(h.writes, []);
});
test('retiring the original identity revokes retained actions even after A-B-A', async () => {
  const h = ownedArchive();
  await h.load('documents');
  const handler = h.archive().onclick;
  h.account('B',[row('B')],false); h.account('A',[row('A')],false);
  await h.click(handler,'A-note','copy');
  assert.deepEqual(h.copies, []);
  assert.deepEqual(h.writes, []);
});
test('a delayed readiness token triggers lookup of only the current canonical note', async () => {
  const ready = deferred(), h = ownedArchive({ready:ready.promise});
  await h.load('documents');
  assert.doesNotMatch(h.archive().innerHTML, /A-note/);
  h.replace([row('A','travel','latest')],false);
  ready.resolve(row('A'));
  await flush();
  assert.match(h.archive().innerHTML, /latest/);
  assert.doesNotMatch(h.archive().innerHTML, /A-note/);
  assert.deepEqual(h.writes, []);
});
// The Home trip editor uses "trip"; a generic id must not let MATE choose a different trip.
function homeNotesScope(search,home=true) {
  const service={currentIdentityGeneration:()=>6}, data=row('A');
  const ctx=vm.createContext({URLSearchParams,location:{search},document:{body:{classList:{contains:v=>home&&v==='home-page'}}},
    window:{TravelMateTripStore:{getRouteTrip:(id,owner)=>id===data.id&&(!owner||owner==='A')?data:null}},
    notesPageHidden:false,notesRouteEpoch:1,activeCloud:()=>service,currentAuthUserId:()=>'A',
    tripContext:null,state:{lifecycleGeneration:1}});
  const src=read('ai-assistant.js');
  function part(from,to) {
    const i=src.indexOf('  function '+from+'('),j=src.indexOf('  function '+to+'(',i);
    assert(i>0&&j>i);return src.slice(i,j);
  }
  vm.runInContext(part('selectedTripId','conversationStorageKey')+part('currentTripId','archiveTripReady'),ctx);
  return {scope:ctx.captureAiNoteScope('travel'),ctx};
}
for(const suffix of ['trip=travel&trip=other','trip=travel&trip=travel','id=travel&trip=other',
  'trip=travel&screen=21','id=travel&trip=','id=&trip=travel']) {
  test('Home 22 cannot bind MATE notes to ambiguous '+suffix,()=>{
    assert.equal(homeNotesScope('?screen=22&'+suffix).scope,null);
  });
}
for(const suffix of ['trip=travel','id=travel','id=travel&trip=travel']) {
  test('Home 22 admits the same canonical trip and retires it on route change: '+suffix,()=>{
    const {scope,ctx}=homeNotesScope('?screen=22&'+suffix);
    assert.equal(scope.current().ownerId,'A');
    ctx.location.search='?screen=22&trip=other';
    assert.equal(scope.current(),null);
  });
}
test('the Home trip alias has no authority on a custom trip route',()=>{
  assert.equal(homeNotesScope('?id=travel&trip=other',false).scope.current().ownerId,'A');
});

test('cold owner Notes copy and delete preserve the latest unrelated trip fields', async () => {
  const h=ownedArchive();
  await h.load('documents');
  let handler=h.archive().onclick;
  await h.click(handler,'A-note','copy');
  assert.deepEqual(h.copies,['A-note\n\n**safe** &lt;img src=x&gt;']);
  const latest={...row('A'),cloudRevision:8,budget:99};
  latest.aiNotes.push({id:'new',question:'new',answer:'new answer'});
  h.replace([latest],false);
  await h.click(handler,'A-note','delete');
  assert.equal(h.writes.length,1);
  assert.equal(h.writes[0].cloudRevision,8);
  assert.equal(h.writes[0].budget,99);
  assert.deepEqual(h.writes[0].activities,latest.activities);
  assert.deepEqual(h.writes[0].expenses,latest.expenses);
  assert.deepEqual(h.all()[0].aiNotes,[latest.aiNotes[1]]);
  assert.doesNotMatch(h.archive().innerHTML,/A-note/);
});
test('retained copy and delete actions cannot target a concurrently changed note', async () => {
  const h=ownedArchive();
  await h.load('documents');
  const handler=h.archive().onclick, latest=row('A');
  latest.aiNotes[0].answer='changed elsewhere';
  h.replace([latest],false);
  await h.click(handler,'A-note','copy');
  await h.click(handler,'A-note','delete');
  assert.deepEqual(h.copies,[]);
  assert.deepEqual(h.writes,[]);
  assert.equal(h.all()[0].aiNotes[0].answer,'changed elsewhere');
});
