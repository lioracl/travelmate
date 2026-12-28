'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
function read(relative) { return fs.readFileSync(path.join(root, relative), 'utf8'); }

const html = read('trip/custom/index.html');
const custom = read('assets/custom-trip.js');
const native = read('assets/v121-overview-06.js');
const css = read('assets/trip-redesign.css');

test('Overview V2 exposes exactly four control-center status cards', () => {
  const section = html.match(/<section class="trip-overview-summary overview-control-center"[^>]*>[\s\S]*?<\/section>/);
  assert.ok(section, 'Overview control center must exist');
  const cards = Array.from(section[0].matchAll(/data-overview-(next|budget|lodging|attention)(?:>|\s)/g), m => m[1]);
  assert.deepEqual(cards, ['budget', 'next', 'attention', 'lodging']);
});

test('Overview compact weather preserves destination dates and zero values without nested controls', () => {
  const widget = read('assets/weather-widget.js');
  const start = widget.indexOf('function renderCompactDays(');
  const end = widget.indexOf('  function clean(', start);
  const host = {};
  const context = {weatherDetails: () => ({icon:'sun'}), weatherSvg: () => '<svg></svg>',
    forecastNumber: v => Number.isFinite(v) ? v : null, round: v => v ?? '--', escapeText: String};
  const render = require('node:vm').runInNewContext(widget.slice(start, end)+'; renderCompactDays', context);
  render({button:{querySelector:() => host}}, {daily:{
    time:['2026-03-02','2026-02-30','2026-03-01','2026-03-02'],temperature_2m_max:[0,99,null,88]
  }});
  assert.deepEqual(Array.from(host.innerHTML.matchAll(/data-compact-date="([^"]+)"/g), m => m[1]),
    ['2026-03-02','2026-03-01']);
  assert.deepEqual(Array.from(host.innerHTML.matchAll(/<b>([^<]+)<\/b>/g), m => m[1]), ['0°','--°']);
  assert.doesNotMatch(host.innerHTML, /<(?:button|a)\b|tabindex|role="button"/);
  assert.equal((host.innerHTML.match(/\*<\/span>/g)||[]).length,1,'the repeated date is flagged once');
  render({button:{querySelector:() => host}}, {daily:{
    time:[{toString:null},'2026-03-01'],temperature_2m_max:[99,0]
  }});
  assert.match(host.innerHTML,/data-compact-date="2026-03-01"/);
  assert.match(host.innerHTML,/<b>0°<\/b>/);
  assert.doesNotMatch(host.innerHTML,/99°|\*<\/span>/);
});

test('Overview V2 uses lightweight trip data instead of eager-loading heavy features', () => {
  assert.match(custom, /function renderOverviewControlCenter\(trip\)/);
  assert.match(custom, /function nextOverviewItem\(trip, now\)/);
  assert.match(custom, /function overviewLodging\(trip\)/);
  assert.match(custom, /function renderOverviewBudget\(root,trip\)/);
  assert.doesNotMatch(custom, /TravelMateFeatures\.load\('budget'\)/);
  assert.doesNotMatch(custom, /TravelMateFeatures\.load\('plan'\)/);
});

test('Overview budget summary supports limited and unlimited modes', () => {
  assert.match(custom, /model\.mode==='unlimited'/);
  assert.match(custom, /model\.mode==='unset'/);
  assert.match(custom, /Number\.isFinite\(model\.limit\)/);
  assert.match(custom, /ownerBudgetCurrent\(\) && reader\?\.snapshot\(\)/);
  assert.match(custom, /model\.ownerId!==trip\.ownerId \|\| model\.tripId!==String\(trip\.id\)/);
});

test('Overview does not recycle a past item as the next activity', () => {
  assert.match(custom, /return items\.find\(function \(item\) \{[\s\S]*?\}\) \|\| null;/);
});

test('Overview attention state prioritizes missing plan, lodging, then budget setup', () => {
  const plan = custom.indexOf("attentionTitle.textContent = 'התוכנית עדיין ריקה'");
  const lodging = custom.indexOf("attentionTitle.textContent = 'לא הוגדר מקום לינה'");
  const budget = custom.indexOf("attentionTitle.textContent = 'לא הוגדר מצב תקציב'");
  assert.ok(plan > 0 && lodging > plan && budget > lodging);
});

test('Overview refreshes from canonical trip-store updates', () => {
  assert.match(custom, /function refreshOverviewFromStore\(\)/);
  assert.match(custom, /travelmate:local-trips-updated/);
  assert.match(custom, /travelmate:trip-synced/);
  assert.match(custom, /travelmate:activities-updated/);
  assert.match(custom, /travelmate:places-updated/);
});

test('Native Overview exposes admitted destinations instead of obsolete quick-action duplicates', () => {
  assert.match(html, /data-v121-view="plan"/);
  assert.match(html, /data-v121-view="places"/);
  assert.match(html, /data-v121-view="budget"/);
  assert.match(html, /data-view="documents"/);
  assert.match(html, /data-v121-more-launch/);
  assert.match(custom, /dataset\.overviewConverterOpen/);
  assert.match(custom, /prepareOverviewConverter\(shortcut\)/);
  assert.match(native, /data-a63-open="46"/);
});

test('Overview V2 control center is responsive and feature scoped', () => {
  assert.match(css, /Overview V2 control center/);
  assert.match(css, /body\[data-trip-view="overview"\] \.overview-control-center/);
  assert.match(css, /grid-template-columns:repeat\(2/);
  assert.match(css, /@media\(max-width:760px\)/);
});

test('25 binds a scheduled saved visit to its owner and kind and refuses ambiguous or linked records', () => {
  const script=read('assets/v121-screen-25.js'), data={tripId:'trip',ownerId:'A',userId:'A'};
  const place={id:'2',time:'12:30',name:'Garden',date:'2026-12-26'};
  const focus={...place,kind:'place',title:place.name,scheduleMode:'planned'};
  const trip={id:data.tripId,ownerId:'A',savedPlaces:[place],activities:[]};
  const ctx={window:{TravelMateToday:require('../assets/custom-trip.js'),TravelMateTripStore:{
    getRouteTrip(id,owner){assert.deepEqual([id,owner],['trip','A']);return trip;}
  }}};
  require('node:vm').runInNewContext(script.slice(script.indexOf('  function scheduledVisit('),script.indexOf('  function admitted(view)')),ctx);
  const shown=()=>ctx.shownActivity(focus,data);
  assert.ok(shown());
  assert.notEqual(shown(),ctx.shownActivity({...focus,kind:'activity'},data));
  assert.equal(ctx.shownActivity(focus,{...data,userId:'B'}),null);
  for(const change of [{ownerId:'B'},{tripId:'other'},{deleted:true},{time:'13:20'},{date:'2026-12-25'},{linkedActivityId:'other'}]){
    trip.savedPlaces=[{...place,...change}];
    assert.equal(shown(),null);
  }
  trip.savedPlaces=[place,{...place,id:2}];
  assert.equal(shown(),null);
  trip.savedPlaces=[place];
  for(const ref of ['savedPlaceId','linkedHotelId']){
    trip.activities=[{id:'other',[ref]:2}];
    assert.equal(shown(),null);
  }
});

test('25 distinguishes a visit ending tomorrow from one carried into today and keeps missing durations untimed', () => {
  const script=fs.readFileSync(path.join(root,'assets/v121-screen-25.js'),'utf8');
  const ctx={window:{TravelMateToday:require('../assets/custom-trip.js')}};
  require('node:vm').runInNewContext(script.slice(script.indexOf('  function activityRange('),script.indexOf('  async function openPlanDestination(')),ctx);
  const night={date:'2028-02-29',time:'23:30',duration:90};
  assert.equal(ctx.activityRange(night,'2028-02-29'),'23:30–01:00 (למחרת)');
  assert.equal(ctx.activityRange(night,'2028-03-01'),'23:30–01:00 (מאתמול)');
  assert.equal(ctx.activityRange({...night,duration:undefined},night.date),'23:30');
  assert.equal(ctx.activityRange({...night,time:'00:00',duration:35},night.date),'00:00–00:35');
});

test('Overview Trip Mode keeps an in-progress timed item ahead of the next future item', () => {
  const ctx={window:{TravelMateToday:require('../assets/custom-trip.js')}};
  require('node:vm').runInNewContext(custom.slice(custom.indexOf('  function localDateValue('),
    custom.indexOf('  function admittedLodgingRows(')),ctx);
  const visit={id:'evening',title:'Dinner',time:'23:40',date:'2028-02-29',duration:60};
  const next={id:'next',title:'Visit',time:'09:00',date:'2028-03-01'};
  const during=(item,minutes)=>ctx.nextOverviewItem({id:'T',ownerId:'A',activities:[next,item],savedPlaces:[]},
    new Date(2028,2,1,0,minutes));
  for(const duration of [60,undefined]){
    const active=during({...visit,duration},39);
    assert.equal(active.title,'Dinner');
    assert.equal(active.isNow,true);
    assert.equal(active.endTime,'00:40');
    assert.equal(during({...visit,duration},40).title,'Visit');
  }
  for(const duration of [0,-5,10])assert.equal(during({...visit,duration},10).title,'Visit');
  assert.match(custom, /startMinutes <= currentMinutes && currentMinutes < startMinutes \+ item\.duration/);
  assert.match(custom, /isNow: true, endTime: overviewClockValue/);
  assert.match(html, /data-overview-next-label/);
  assert.match(custom, /nextLabel\.textContent = next\.isNow \? 'עכשיו' : 'הבא בתוכנית'/);
  assert.match(custom, /next\.isNow \? 'עד ' \+ next\.endTime/);
});

test('Overview and Today agree on tied active and future visits without reversing earlier times',()=>{
  const api=require('../assets/custom-trip.js'),ctx={window:{TravelMateToday:api}};
  require('node:vm').runInNewContext(custom.slice(custom.indexOf('  function localDateValue('),
    custom.indexOf('  function admittedLodgingRows(')),ctx);
  const date='2028-02-29',base={date,time:'11:00',duration:60};
  const trip={id:'T',ownerId:'A',start:date,end:date,activities:[
   {...base,id:'a',title:'שוק'},{...base,id:'early',time:'09:00',title:'תצפית'}],
   savedPlaces:[{...base,id:'b',name:'אגם'}]};
  for(const hour of [8,9,10,11]){
    const now=new Date(2028,1,29,hour,5);
    const expected=hour<10?'תצפית':'אגם';
    assert.equal(api.model(trip,now).currentOrNext.title,expected);
    assert.equal(ctx.nextOverviewItem(trip,now).title,expected);
  }
});
