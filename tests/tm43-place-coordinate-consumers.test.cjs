'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const s=fs.readFileSync('assets/nearby.js','utf8');const a=s.indexOf('  async function fetchNamedPlaceThumbnail('),b=s.indexOf('  async function fetchCommonsNamedImage(',a);
const lines=s.split('\n').filter(x=>x.includes('function gpsMapsUrl(')||x.includes('function osmCoordinate(')).join('\n');
function setup(points=[]){const calls=[];const c={URLSearchParams,googleMapsUrl:x=>x,safeExternalUrl:x=>x||'',distance:(a,b,c,d)=>Math.hypot(a-c,b-d)*111000,fetchWithTimeout:async(url)=>{calls.push(url);return {ok:true,json:async()=>({query:{pages:points}})}}};vm.createContext(c);vm.runInContext(s.slice(a,b)+lines,c);return{c,calls};}
test('GPS map preserves zero longitude and latitude',()=>{const {c}=setup();assert.match(c.gpsMapsUrl({name:'POI',lat:0,lon:0},12,33),/0,0$/)});
test('Wikipedia lookup rejects null place coordinates before remote request',async()=>{const {c,calls}=setup();await c.fetchNamedPlaceThumbnail({name:'POI',lat:null,lon:null});assert.equal(calls.length,0)});
test('Wikipedia lookup rejects invalid page coordinates rather than selecting fake zero',async()=>{const {c}=setup([{coordinates:[{lat:null,lon:null}],thumbnail:{source:'https://example.test/false.jpg'}}]);assert.ok(!(await c.fetchNamedPlaceThumbnail({name:'POI',lat:0,lon:0})))});
test('Wikipedia lookup accepts valid zero and geospatially close page',async()=>{const {c}=setup([{coordinates:[{lat:0,lon:0}],thumbnail:{source:'https://example.test/true.jpg'}}]);assert.equal((await c.fetchNamedPlaceThumbnail({name:'POI',lat:0,lon:0})).image,'https://example.test/true.jpg')});

