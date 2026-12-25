'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('assets/nearby.js','utf8'),app=fs.readFileSync('assets/app.js','utf8');
const fn=src.split('\n').filter(x=>x.includes('function placeMediaKey(')||x.includes('function osmCoordinate(')).join('\n');
const inv=src.match(/invalidateMedia: function \(place\) \{[^\n]*\}/)[0].replace('invalidateMedia: function','function invalidateMedia');
function fixture(){const c={placeMediaCache:new Map()};vm.createContext(c);vm.runInContext(fn+'\n'+inv,c);return c;}
for(const p of [{id:'77',source:'OSM'},{wikidata:'Q123'},{wikipedia:'en:Paris'},{name:'Cafe',lat:0,lon:0}]){
 test('invalidate removes exact canonical key '+JSON.stringify(p),()=>{const c=fixture();const key=c.placeMediaKey(p);c.placeMediaCache.set(key,'old');c.placeMediaCache.set('other','keep');c.invalidateMedia(p);assert.equal(c.placeMediaCache.has(key),false);assert.equal(c.placeMediaCache.get('other'),'keep');});
}
test('provider-qualified invalidation preserves same raw ID of other provider',()=>{const c=fixture(),a={id:'7',source:'A'},b={id:'7',source:'B'};c.placeMediaCache.set(c.placeMediaKey(a),'A');c.placeMediaCache.set(c.placeMediaKey(b),'B');c.invalidateMedia(a);assert.equal(c.placeMediaCache.size,1);assert.equal(c.placeMediaCache.get(c.placeMediaKey(b)),'B');});
test('saved-image retry supplies identical provider and coordinates as backfill',()=>{const call=app.match(/invalidateMedia\(\{([^}]+)\}\)/)[1];assert.match(call,/source:place.source\|\|''/);assert.match(call,/lat:place.lat/);assert.match(call,/lon:place.lon/);});
