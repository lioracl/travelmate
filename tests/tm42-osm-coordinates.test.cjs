'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/nearby.js','utf8');
const line=source.split('\n').filter(x=>x.includes('function placeFromOsm(item, origin)')||x.includes('function osmCoordinate(value, limit)')).join('\n');assert.ok(line);
const c={osmId:()=>1,categoryFor:()=>'',poiCategory:()=>'',distance:()=>0,detailsFromTags:()=>'',addressFromTags:()=>'',safeExternalUrl:()=>'',safeImageUrl:()=>'',wikipediaUrl:()=>''};vm.createContext(c);vm.runInContext(line,c);
const place=x=>c.placeFromOsm({tags:{name:'synthetic location'},...x},null);
test('OSM equator latitude zero is valid',()=>assert.equal(place({lat:0,lon:30})?.lat,0));
test('OSM prime meridian longitude zero is valid',()=>assert.equal(place({lat:30,lon:0})?.lon,0));
test('OSM zero center coordinates are valid',()=>assert.deepEqual([place({center:{lat:0,lon:0}})?.lat,place({center:{lat:0,lon:0}})?.lon],[0,0]));
test('OSM absent coordinates are rejected',()=>assert.equal(place({lat:null,lon:30}),null));
test('OSM malformed coordinates are rejected',()=>assert.equal(place({lat:'not-a-number',lon:30}),null));
test('OSM coordinate string is supported',()=>assert.equal(place({lat:'12.5',lon:'30.1'})?.lat,12.5));

test('OSM empty coordinate is rejected',()=>assert.equal(place({lat:' ',lon:30}),null));
test('OSM latitude outside valid bounds is rejected',()=>assert.equal(place({lat:91,lon:30}),null));
test('OSM longitude outside valid bounds is rejected',()=>assert.equal(place({lat:12,lon:181}),null));
