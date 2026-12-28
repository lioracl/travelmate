'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { mount } = require('./tm23/runtime.cjs');

const overview=fs.readFileSync(path.resolve(__dirname,'../assets/custom-trip.js'),'utf8');
const screen=fs.readFileSync(path.resolve(__dirname,'../assets/v121-screen-41.js'),'utf8');

function lodging(savedPlaces, activity={ linkedHotelId:'hotel' }) {
  const shell=mount('06'), {doc,win}=shell, opened=[], pages=[];
  let trip={id:'T',ownerId:'A',name:'QA trip',savedPlaces,
    activities:[{id:'stay',ownerId:'A',tripId:'T',title:'QA stay',category:'hotel',...activity}]};
  const state={window:win,document:doc,tripUser:'A',tripId:'T',tripEpoch:1,localTrip:()=>trip,
    AbortController,queueMicrotask,setTimeout,clearTimeout};
  doc.body.dataset.screenId='06';
  doc.body.dataset.tripView='overview';
  doc.addEventListener=doc.body.addEventListener.bind(doc.body);
  win.TravelMateToday=require('../assets/custom-trip.js');
  win.TravelMateTripStore={getTrip:()=>trip};
  win.TravelMatePlaces40={open:(id,trigger,place)=>opened.push({id,place})};
  win.TravelMateHistory={
    pushOverlay(){},closeOverlay(){},retireOverlay(){},
    navigate(route){pages.push(route);doc.body.dataset.tripView=route;}
  };
  const source=overview.slice(overview.indexOf('  function isLodgingRecord('),overview.indexOf('  function formatOverviewDate('));
  vm.createContext(state);
  vm.runInContext(source,state);
  vm.runInContext(screen,state);
  const trigger=doc.createElement('button');
  trigger.dataset.screen41Open='';
  doc.body.append(trigger);
  doc.body.emit('click',{target:trigger});
  const direction=()=>doc.querySelector('[data-screen41-directions]');
  function ready() {
    doc.body.dataset.places40='active';
    doc.body.emit('travelmate:wave20-ready');
  }
  return {doc,direction,ready,opened,pages,setPlaces:rows=>{trip={...trip,savedPlaces:rows};}};
}

const hotel={id:'hotel',name:'QA hotel',ownerId:'A',tripId:'T',category:'hotel'};
test('41-02 hands off to Screen 53 only for the exact eligible saved destination', () => {
  const f=lodging([hotel]);
  assert.equal(f.direction()?.dataset.screen41Directions,'hotel');
  f.direction().click();
  assert.deepEqual(f.pages,['places']);
  assert.deepEqual(f.opened,[]);
  f.ready();
  assert.deepEqual(f.opened,[{id:'53',place:'hotel'}]);
  f.ready();
  assert.equal(f.opened.length,1);
});
test('41-02 does not offer directions for absent or inadmissible linked destinations', () => {
  const cases=[
    [],[{...hotel,ownerId:'B'}],[{...hotel,tripId:'U'}],[{...hotel,deletedAt:'2028-02-29'}],
    [{...hotel,deletePending:true}],[hotel,{...hotel,ownerId:'B'}],[null]
  ];
  for(const places of cases){
    const f=lodging(places);
    assert.equal(f.direction(),null,JSON.stringify(places));
    assert.deepEqual(f.pages,[]);
    assert.deepEqual(f.opened,[]);
  }
});
test('41-02 revalidates the same saved place when the navigation surface becomes ready', () => {
  const f=lodging([{...hotel,category:''}]);
  assert.ok(f.direction());
  f.direction().click();
  f.setPlaces([{...hotel,category:'',ownerId:'B'}]);
  f.ready();
  assert.deepEqual(f.pages,['places']);
  assert.deepEqual(f.opened,[]);
});

for(const when of ['before click','while loading']){
  for(const linked of [false,true]){
    test('41-02 refuses a changed destination '+when+' linked='+linked,()=>{
      const first={...hotel,category:linked?'':'hotel',address:'First'};
      const f=lodging([first]),control=f.direction();
      if(when==='while loading')control.click();
      f.setPlaces([{...first,address:'Second'}]);
      if(when==='before click')control.click();
      f.ready();assert.deepEqual(f.opened,[]);
      assert.equal(f.pages.length,when==='before click'?0:1);
    });
  }
}
for(const action of ['directions','expense','document']){
  test('41 refresh restores the same action and identity after reorder: '+action,()=>{
    const other={...hotel,id:'other',name:'Second'};
    const f=lodging([hotel,other]),doc=f.doc;
    const controls=()=>doc.querySelectorAll('[data-screen41-'+action+']');
    const first=controls()[0];first.focus();
    f.setPlaces([other,hotel]);doc.body.emit('travelmate:places-updated');
    assert.notEqual(controls()[1],first);assert.equal(doc.activeElement===controls()[1],true);
    f.setPlaces([other]);doc.body.emit('travelmate:places-updated');
    assert.equal(doc.activeElement===doc.querySelector('.s41-back'),true);
  });
}
