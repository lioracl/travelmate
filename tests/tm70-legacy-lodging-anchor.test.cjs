'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/lodging-manager.js','utf8');
const start=source.indexOf('  function anchorIdentity('),end=source.indexOf('  function formHtml(',start);
const api=vm.runInNewContext(source.slice(start,end)+'\n({upsert,anchorFor:typeof anchorFor==="function"?anchorFor:null})');
const hotel=(id,extra={})=>({id,ownerId:'A',tripId:'T',isTripBase:true,name:'Old',...extra});
const trip=rows=>({id:'T',ownerId:'A',savedPlaces:rows});
const match=row=>row.isTripBase;
test('legacy lodging editor does not overwrite a foreign or deleted anchor',()=>{
 const foreign=hotel('foreign',{ownerId:'B'}),deleted=hotel('deleted',{deleted:true}),t=trip([foreign,deleted]);
 api.upsert(t,match,{id:'new',name:'New',isTripBase:true});
 assert.equal(foreign.name,'Old');assert.equal(deleted.name,'Old');assert.equal(t.savedPlaces.length,3);assert.equal(t.savedPlaces[2].name,'New');
});
test('legacy lodging editor updates the admitted anchor but preserves its identity and other rows',()=>{
 const foreign=hotel('foreign',{tripId:'other'}),own=hotel('owned'),unrelated={id:'place',name:'Museum'},t=trip([foreign,own,unrelated]);
 api.upsert(t,match,{id:'stale-id',name:'New',isTripBase:true});
 assert.equal(foreign.name,'Old');assert.equal(own.id,'owned');assert.equal(own.name,'New');assert.equal(unrelated.name,'Museum');
});
test('legacy lodging editor refuses ambiguous record identities instead of rewriting one of them',()=>{
 const t=trip([hotel('x'),hotel('x',{ownerId:'B'})]),before=JSON.stringify(t);
 assert.throws(()=>api.upsert(t,match,{id:'x',name:'New',isTripBase:true}));
 assert.equal(JSON.stringify(t),before);
});
test('legacy anchor selection is safe for malformed collections and ignores ambiguous or foreign records',()=>{
 assert.ok(api.anchorFor);
 assert.equal(api.anchorFor(trip({}),match),null);
 assert.equal(api.anchorFor(trip([hotel('same'),hotel('same',{ownerId:'B'})]),match),null);
 assert.equal(api.anchorFor(trip([hotel('foreign',{ownerId:'B'}),hotel('valid')]),match).id,'valid');
 assert.equal(api.anchorFor(trip([hotel('a'),hotel('b')]),match),null);
});
