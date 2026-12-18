'use strict';
// Wave B. Exercise the actual V12.1 store and owner selection. No provider, browser or device claim.
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const source=f=>fs.readFileSync(path.join(__dirname,'..','assets',f+'.js'),'utf8');
const code=source('v121-places40');
function slice(from,to) {
  const i=code.indexOf('function '+from+'('), j=code.indexOf('function '+to+'(',i);
  assert(i>0 && j>i);
  return code.slice(i,j);
}
function fixture(search='?id=T&owner=A') {
  const trip={id:'T',ownerId:'A',savedPlaces:[{id:'7',name:'Park',address:'A only'}]};
  const admitted={tripId:'T',userId:'A',ownerId:'A',epoch:14};
  let gen=7;
  const rows=[trip,{id:'T',ownerId:'B',savedPlaces:[{id:'7',name:'Other'}]}];
  const window={TravelMateNext25Source:{snapshot:()=>admitted},
    TravelMateCloud:{getLocalTrips:()=>rows,currentIdentityGeneration:()=>gen,currentUserId:()=>admitted.userId}};
  const ui=[], node=()=>({append(){}});
  const ctx=vm.createContext({window,URLSearchParams,location:{search},selectedId:'7',draftPicker:null,
    header:node,routeButton:node,sourceRow:node,icon:node,el:(tag,cls,text)=>{ui.push(text);return node();}});
  vm.runInContext(source('trip-store'),ctx);
  vm.runInContext(slice('context','label')+slice('directions','dayTrips'),ctx);
  return {trip,admitted,rows,ctx,rotate:()=>++gen,render:()=>{ctx.directions(node(),ctx.context());return ui;}};
}
for(const [name,search] of Object.entries({
  'two IDs':'?id=T&id=U','same ID twice':'?id=T&id=T','other owner':'?id=T&owner=B',
  'no owner value':'?id=T&owner=','two owners':'?owner=A&owner=B&id=T','invite':'?id=T&invite='
})) test('saved-place selection rejects '+name,()=>assert.equal(fixture(search).ctx.context(),null));
for(const marker of ['deletedAt','deletePending','deleted_at']) test('retirement: '+marker,()=>{
  const f=fixture();assert.ok(f.ctx.context());f.trip[marker]='2026-12-18';assert.equal(f.ctx.context(),null);
});
for(const search of ['?id=T','?owner=A&id=T&day=3','?id=%54&owner=%41']) test('unique owned directions '+search,()=>{
  const f=fixture(search), ui=f.render();
  assert(ui.includes('Park') && ui.includes('A only') && !ui.includes('Other'));
});
test('two records for the same owner and trip remain ambiguous',()=>{
  const f=fixture();f.rows.push({...f.trip});assert.equal(f.ctx.context(),null);
});
test('Saved details and directions reject the same ambiguous place ID',()=>{
  const f=fixture();f.trip.savedPlaces.push({id:7,name:'Unexpected'});
  assert.equal(f.ctx.uniquePlace(f.ctx.context(),'7'),null);
  const ui=f.render();assert(!ui.includes('Park')&&!ui.includes('A only')&&!ui.includes('Unexpected'));
  assert(ui.includes('המקום אינו זמין בטיול הנוכחי.'));
});
test('A-B-A and epoch changes invalidate controls even for an identical saved-place id',()=>{
  const f=fixture(), a=f.ctx.context();
  f.admitted.userId='B';f.rotate();assert.equal(f.ctx.context(),null);
  f.admitted.userId='A';f.rotate();assert.equal(f.ctx.same(a,f.ctx.context()),false);
  const b=f.ctx.context();f.admitted.epoch++;assert.equal(f.ctx.same(b,f.ctx.context()),false);
});
for(const [label,name] of [['blank','  '],['absent',undefined],['invalid',42]]) {
  test('directions and placement count raw duplicate ids with '+label+' names before display filtering',()=>{
    const f=fixture();f.trip.savedPlaces.push({id:7,name});
    const scope=f.ctx.context();
    assert.equal(f.ctx.uniquePlace(scope,'7'),null);
    assert(!f.render().includes('A only'));
  });
}
test('a different invalid row does not mask a valid selection or become selectable',()=>{
  const f=fixture();f.trip.savedPlaces.push({id:8,name:' '},null,{name:'Orphan'});
  assert.equal(f.ctx.uniquePlace(f.ctx.context(),7).name,'Park');
  assert.equal(f.ctx.uniquePlace(f.ctx.context(),8),null);
  assert.equal(f.ctx.uniquePlace(f.ctx.context(),undefined),null);
});
