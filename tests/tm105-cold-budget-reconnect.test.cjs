'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const {createRequire} = require('node:module');

const root = path.resolve(__dirname, '..');
const budgetFixture = path.join(root, 'tests/tm22/budget-runtime.cjs');
const requireFixture = createRequire(budgetFixture);
const {runtime, ledger, trip, read, pause} = requireFixture('./runtime.cjs');
const {settle} = requireFixture('./budget-runtime.cjs');
const {dom} = vm.runInNewContext(
  fs.readFileSync(budgetFixture, 'utf8').replace(/module\.exports=.*;\s*$/, '({dom})'), {
    require:requireFixture, Date,
  });
const tripSource = read('assets/custom-trip.js');
function slice(first, last) {
  const i = tripSource.indexOf(first);
  const j = tripSource.indexOf(last, i + first.length);
  assert.ok(i >= 0 && j > i, first);
  return tripSource.slice(i, j);
}

async function cold(t) {
  const server = ledger([trip('one','A',{
    budget:7401, budgetCurrency:'EUR', budgetSpecified:true,
    expenses:[{id:'e1',amount:12,currency:'EUR',category:'אוכל',date:'2028-02-29',note:'private-cold-budget-expense'}],
  })]);
  const warm = await runtime(t, server);
  assert.equal((await warm.cloud.getTrip('one','A')).budget,7401);
  const storage = warm.storage;
  warm.dispose();
  const result = await runtime(t,server,{storage,online:false});
  const {win,cloud,store,nav} = result;
  const {document,slot} = dom();
  const location = {search:'?id=one&owner=A',pathname:'/trip/custom/index.html',href:'http://127.0.0.1/trip/custom/index.html?id=one&owner=A'};
  const pageTimers = new Map();
  let nextTimer = 0;
  const page = vm.createContext({
    window:win, navigator:nav, URL, URLSearchParams, Date, document, location, cloud, store,
    Event:win.CustomEvent, CustomEvent:win.CustomEvent,
    tripId:'one',tripOwner:'A',routeOwner:'A',routeInvite:'',tripPath:location.pathname,
    tripPhase:'INITIALIZING',tripRequest:0,tripEpoch:0,renderedTripSignature:'',
    tripUser:cloud.currentUserId(),tripGeneration:cloud.currentIdentityGeneration(),
    budgetSessionUntil:0,budgetSessionVersion:0,budgetExpiryTimer:null,observedLineage:null,
    tripAuthPending:null,inviteAttempted:false,
    subscribeTripAuth(){},stopTripAuth(){},refreshOverviewFromStore(){},reconcileConflictAction(){},
    rejectTripAuthority(){ page.tripPhase='TERMINATED'; },
    retireTrip(phase){ page.tripPhase=phase; },
    activateTripPage(){ win.travelMateTripReady=page.startTripPage(); },
    renderTrip(row){ page.renderedTripSignature=page.signature(row); },
    setTimeout(fn,ms){const id=++nextTimer;pageTimers.set(id,{fn,ms});return id;},
    clearTimeout(id){pageTimers.delete(id);},
    console,
  });
  vm.runInContext(
    slice('  function admitBudgetSession(', '  function stopTripAuth(') +
    slice('  function ownsTripRoute(', '  function invalidateTripContext(') +
    slice('  function sessionLineage(', '  function revokedTripSession(') +
    slice('  function matchingTrip(', '  // Screen25 consumes') +
    slice('  function signature(', '  function localDateValue(') +
    slice('  async function resolveCloudTrip(', '  var immediateTrip = localTrip();\n  var inviteToken') +
    slice('  function resumeLocalTrip(', "  window.addEventListener('focus', resumeLocalTrip)"), page);
  Object.assign(win,{document,URLSearchParams,location,URL,Event,AbortController,Date,File,Blob,queueMicrotask,structuredClone,
    TravelMateNext25Source:{
      snapshot:()=>page.localTrip() ? {ownerId:page.tripOwner,userId:page.tripUser,tripId:page.tripId,epoch:page.tripEpoch} : null,
      ownerBudgetCurrent:page.ownerBudgetCurrent,
    },
  });
  for (const asset of ['currency-metadata','budget-expense-service','v121-budget-read-service',
    'v121-screen-15','v121-budget-31-33']) result.load('assets/'+asset+'.js');
  win.travelMateTripReady=page.startTripPage();
  await win.travelMateTripReady;
  const ui=win.TravelMateBudget40;
  ui.mount(slot);
  await settle();
  function visible(query) {
    const element=slot.querySelector(query);
    if (!element || !element.isConnected) return false;
    for(let node=element;node;node=node.parentElement) if(node.hidden || node.inert) return false;
    return true;
  }
  async function reconnect() {
    nav.onLine=true;
    page.resumeLocalTrip();
    win.dispatchEvent(new win.CustomEvent('online'));
    await win.travelMateTripReady;
    const refresh=[...pageTimers].filter(([, timer])=>timer.ms===2800);
    for(const [id,timer] of refresh){ pageTimers.delete(id);timer.fn(); }
    await settle();
    return refresh.length;
  }
  return {...result,reader:win.TravelMateBudgetRead,ui,slot,page,visible,reconnect};
}

const converter = '[data-b15-action="convert"]';
test('cold offline Budget masks the persisted owner amounts and form controls', async t => {
  const f=await cold(t);
  const active=f.store.getRouteTrip('one','A');
  assert.equal(active.ownerId,'A');
  assert.equal(f.disk().budget,7401);
  assert.equal(active.budget,undefined);
  const model=f.reader.snapshot();
  assert.equal(model?.expensesReady ?? false,false);
  assert.equal(model?.limit ?? null,null);
  assert.equal(model?.expenses.length ?? 0,0);
  assert.equal(f.visible(converter),false);
  assert.doesNotMatch(f.slot.textContent,/private-cold-budget-expense|7[,.]?401/);
  assert.equal(f.server.writes.length,0);
});

test('reconnection on the same cold-start route rereads authority, then restores the owner Budget UI once', async t => {
  const f=await cold(t);
  const routeReads=()=>f.server.calls.filter(call=>call.name==='wp_a_trip_rows' &&
    call.args.p_owner_id==='A' && call.args.p_trip_id==='one').length;
  const initialReads=routeReads();
  const refreshed=await f.reconnect();
  const route=f.store.getRouteTrip('one','A');
  assert.equal(refreshed,1,'the same route requests a remote refresh on reconnect');
  assert.equal(f.cloud.budgetProjectionState('one','A',route.cloudRevision),'available');
  assert.equal(f.reader.snapshot()?.limit,7401);
  assert.equal(f.visible(converter),true);
  assert.equal(routeReads(),initialReads+1);
  assert.equal(await f.reconnect(),0,'a second online event keeps the active route');
  assert.equal(routeReads(),initialReads+1);
  assert.equal(f.server.writes.length,0);
});

test('Budget stays masked while delayed owner proof is pending and after an account switch', async t => {
  const f=await cold(t), pending=pause();
  f.state.intercept=async (name,result,params)=>{
    if(name==='wp_a_owner_projection' && params.p_owner_id==='A') await pending.wait();
    return result;
  };
  const reconnect=f.reconnect();
  await Promise.race([pending.started,reconnect.then(()=>{throw new Error('No delayed owner projection was requested');})]);
  try {
    assert.equal(f.visible(converter),false);
    assert.equal(f.reader.snapshot()?.limit ?? null,null);
    await f.switchTo('B');
  } finally {
    pending.resume();
  }
  await reconnect;
  await settle();
  assert.equal(f.store.getRouteTrip('one','A'),null);
  assert.equal(f.reader.snapshot(),null);
  assert.equal(f.visible(converter),false);
  assert.doesNotMatch(f.slot.textContent,/private-cold-budget-expense|7[,.]?401/);
  assert.equal(f.server.writes.length,0);
});

test('denied financial proof after reconnect keeps cached expenses and controls private', async t => {
  const f=await cold(t);
  f.state.intercept=(name,result)=>name==='wp_a_owner_projection' ?
    {error:Object.assign(new Error('DENIED'),{code:'DENIED'})} : result;
  assert.equal(await f.reconnect(),1);
  const trip=f.store.getRouteTrip('one','A');
  assert.equal(trip.ownerId,'A');
  assert.equal(trip.budget,undefined);
  assert.equal(f.reader.snapshot()?.limit ?? null,null);
  assert.equal(f.visible(converter),false);
  assert.equal(f.disk().budget,7401);
  assert.equal(f.server.writes.length,0);
});
