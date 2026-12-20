'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync('assets/lodging-manager.js','utf8');
const helpers = source.slice(source.indexOf('  function anchorIdentity('),source.indexOf('  function formHtml('));
const mounting = source.slice(source.includes('  var lodgingFields=') ? source.indexOf('  var lodgingFields=') : source.indexOf('  function install('),source.indexOf('  function activate('));
const seed = (name='Saved') => ({id:'T',ownerId:'A',start:'2028-01-02',end:'2028-01-04',savedPlaces:[{id:'H',name,isTripBase:true}]});

function harness() {
  let trip = seed(), active, writes=0, settle, pendingError=false;
  const lookups = [];
  function form() {
    const values = Object.fromEntries(['hotel','arrivalAirport','departureAirport'].map(k=>[k,{value:''}]));
    const button = {disabled:false}, status = {textContent:''};
    const header = {insertAdjacentElement(position,toggle){assert.equal(position,'afterend');this.toggle=toggle}};
    const classes = new Set();
    const f = {dataset:{},elements:values,isConnected:true,status,button,header,
      classList:{toggle(name,on){if(on) classes.add(name);else classes.delete(name)},contains:name=>classes.has(name)},
      querySelector:k=>k==='header' ? header : k.includes('submit') ? button : status,
      addEventListener(k,cb){assert.equal(k,'submit');assert.equal(this.submit,undefined);this.submit=cb},
      remove(){this.isConnected=false;active=null}};
    return f;
  }
  function current() { return trip; }
  const ctx=vm.createContext({window:{TravelMateTripStore:{captureEditScope:t=>({current:q=>q?.id===t.id&&q.ownerId===t.ownerId})}},
    document:{getElementById:()=>({querySelector:k=>k==='[data-lodging-setup]'?active:null, appendChild:f=>{active=f}}),createElement:tag=>tag==='div'?{firstElementChild:form()}:{setAttribute(){},querySelector:()=>({}),addEventListener(){}}},
    current,formHtml:()=>'',render(){},locate:name=>new Promise(resolve=>{lookups.push(name);settle=()=>resolve({name:'Resolved',address:'Synthetic'})}),
    persist:async next=>{writes++;if(pendingError)throw Error('hold');trip=next;return next;}});
  vm.runInContext(helpers+'\n'+mounting+'\nthis.install=install;',ctx);
  return { enter:()=>{ctx.install();return active}, update:t=>{trip=t}, resolve:()=>settle(), writes:()=>writes,
           reject:()=>{pendingError=true}, lookups:()=>lookups.slice()};
}

test('lodging draft survives same-owner Places re-entry',()=>{
  const h=harness();const f=h.enter();
  assert.equal(f.elements.hotel.value,'Saved');
  f.elements.hotel.value='Draft';
  assert.equal(h.enter(),f);
  assert.equal(f.elements.hotel.value,'Draft');
  assert.equal(h.writes(),0);
});

test('clean lodging form still reflects newly saved details',()=>{
  const h=harness();const f=h.enter();h.update(seed('Fresh'));
  assert.equal(h.enter(),f);
  assert.equal(f.elements.hotel.value,'Fresh');
});

test('a rejected lookup/save retains the draft after Places re-entry',async()=>{
  const h=harness();const f=h.enter();f.elements.hotel.value='Retry draft';
  h.reject();f.submit({preventDefault(){}});
  assert.equal(f.button.disabled,true);
  assert.equal(h.enter().elements.hotel.value,'Retry draft');
  h.resolve();await new Promise(setImmediate);
  assert.equal(f.button.disabled,false);
  assert.equal(h.enter().elements.hotel.value,'Retry draft');
});

test('successful save updates a matching submitted draft but retains a later edit',async()=>{
 for (const later of [false,true]){
  const h=harness();const f=h.enter();f.elements.hotel.value='Draft';
  f.submit({preventDefault(){}});
  if(later) f.elements.hotel.value='Newer unsaved draft';
  h.resolve();await new Promise(setImmediate);
  assert.equal(h.writes(),1);
  assert.equal(h.enter().elements.hotel.value,later?'Newer unsaved draft':'Resolved');
 }
});

test('changing account replaces the form without copying its prior draft',()=>{
  const h=harness();const a=h.enter();a.elements.hotel.value='A private draft';
  h.update({...seed('B saved'),ownerId:'B'});
  const b=h.enter();assert.notEqual(a,b);assert.equal(b.elements.hotel.value,'B saved');
  assert.equal(h.writes(),0);
});

const withAirport = (name) => {
  const trip = seed();
  trip.savedPlaces.push({id:'ARR',name,travelAnchor:'arrival'});
  return trip;
};

test('re-entry refreshes a clean airport field without dropping a hotel draft',()=>{
  const h = harness();
  h.update(withAirport('Old Airport'));
  const f = h.enter();
  f.elements.hotel.value = 'Hotel draft';
  h.update(withAirport('Peer Airport'));
  assert.equal(h.enter(),f);
  assert.equal(f.elements.hotel.value,'Hotel draft');
  assert.equal(f.elements.arrivalAirport.value,'Peer Airport');
});

test('saving a hotel draft only resolves the edited field and preserves a newer airport',async()=>{
  const h = harness();
  h.update(withAirport('Old Airport'));
  const f = h.enter();
  f.elements.hotel.value = 'Hotel draft';
  h.update(withAirport('Peer Airport'));
  f.submit({preventDefault(){}});
  assert.deepEqual(h.lookups(),['Hotel draft']);
  h.resolve();
  await new Promise(setImmediate);
  assert.equal(h.writes(),1);
  assert.equal(h.enter().elements.arrivalAirport.value,'Peer Airport');
});

test('a peer update to the same lodging record blocks a stale draft before lookup',()=>{
  const h = harness();
  const f = h.enter();
  f.elements.hotel.value = 'Hotel draft';
  const peer = seed();
  peer.savedPlaces[0].address = 'Peer address';
  h.update(peer);
  h.enter();
  f.submit({preventDefault(){}});
  assert.equal(f.button.disabled,false);
  assert.deepEqual(h.lookups(),[]);
  assert.match(f.status.textContent,/טיוטה/);
  assert.equal(h.enter().elements.hotel.value,'Hotel draft');
  assert.equal(h.writes(),0);
});

test('first mount renders the correct lodging disclosure and wires submission',()=>{
  const h = harness();
  const populated = h.enter();
  assert.match(populated.header.toggle.innerHTML,/עריכת לינה/);
  assert.equal(typeof populated.submit,'function');
  h.update({...seed(),id:'New trip',savedPlaces:[]});
  const empty = h.enter();
  assert.match(empty.header.toggle.innerHTML,/הגדרת לינה/);
  assert.equal(typeof empty.submit,'function');
});
