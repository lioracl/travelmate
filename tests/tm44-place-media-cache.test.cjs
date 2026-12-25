'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/nearby.js','utf8');
const fn=source.split('\n').filter(x=>x.includes('async function enrichWikidata(place)')||x.includes('function placeMediaKey(')||x.includes('function osmCoordinate(')).join('\n');
function setup(){let calls=0;const c={placeMediaCache:new Map(),placeMediaCacheLimit:120,fetchCommonsNamedImage:async()=>null,fetchNamedPlaceThumbnail:async(p)=>{calls++;return {image:'https://example.test/'+p.lat+'-'+p.lon+'.jpg',imageSource:'Wikipedia'};}};vm.createContext(c);vm.runInContext(fn,c);return{c,calls:()=>calls};}
test('homonymous places at different coordinates do not reuse images',async()=>{const {c,calls}=setup();const a=await c.enrichWikidata({name:'Central Cafe',lat:10,lon:20}),b=await c.enrichWikidata({name:'Central Cafe',lat:30,lon:40});assert.notEqual(a.image,b.image);assert.equal(calls(),2)});
test('same coordinate and name reuse cached image',async()=>{const {c,calls}=setup();await c.enrichWikidata({name:'Central Cafe',lat:10,lon:20});await c.enrichWikidata({name:'Central Cafe',lat:10,lon:20});assert.equal(calls(),1)});
test('places with missing coordinates and no stable identity do not share cache entry',async()=>{const {c,calls}=setup();await c.enrichWikidata({name:'Central Cafe'});await c.enrichWikidata({name:'Central Cafe'});assert.equal(calls(),2)});
test('stable provider id preserves cache reuse',async()=>{const {c,calls}=setup();await c.enrichWikidata({id:'osm-node-7',name:'Cafe',lat:10,lon:20});await c.enrichWikidata({id:'osm-node-7',name:'Cafe',lat:10,lon:20});assert.equal(calls(),1)});

test('different providers with equal raw ids cannot collide',async()=>{const {c,calls}=setup();const a=await c.enrichWikidata({id:'7',source:'ProviderA',name:'Cafe',lat:10,lon:20}),b=await c.enrichWikidata({id:'7',source:'ProviderB',name:'Cafe',lat:30,lon:40});assert.notEqual(a.image,b.image);assert.equal(calls(),2)});
