'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('sw.js','utf8'),current=source.match(/const ASSET_VERSION='([^']+)'/)[1];
const old='a'.repeat(40),base='https://local.test/travelmate/';
function fixture({prior=false,poison=false}={}){
 const handlers={},lookups=[],writes=[],network=[];
 const scope={URL,Response,fetch:async req=>{network.push(req.url);return new Response('LATEST')},caches:{match:async(req,{cacheName}={})=>{lookups.push(cacheName);if(cacheName==='travelmate-smart-v266-'+old&&prior)return new Response('OLD');if(cacheName==='travelmate-smart-v266-'+current&&poison)return new Response('WRONG');return null},open:async name=>({put:async(req,res)=>writes.push([name,req.url,await res.text()])})},self:{location:{origin:'https://local.test',href:base+'sw.js'},addEventListener:(name,fn)=>handlers[name]=fn}};
 vm.runInNewContext(source,scope);
 return {lookups,writes,network,async request(version,file='app.js'){let response;const pending=[];handlers.fetch({request:{method:'GET',mode:'cors',url:base+'assets/'+file+'?v='+version},respondWith:p=>response=p,waitUntil:p=>pending.push(p)});const result=await response;await Promise.all(pending);return {status:result.status,body:await result.text()}}};
}
test('old build cache miss never returns or caches latest executable under obsolete SHA',async()=>{const w=fixture();const r=await w.request(old);assert.equal(r.status,503);assert.deepEqual(w.network,[]);assert.deepEqual(w.writes,[])});
test('old build uses retained cache instead of a contaminated current-cache alias',async()=>{const w=fixture({prior:true,poison:true});assert.deepEqual(await w.request(old),{status:200,body:'OLD'});assert.deepEqual(w.network,[]);assert.deepEqual(w.writes,[])});
test('old build with retained exact asset can still run',async()=>{const w=fixture({prior:true});assert.deepEqual(await w.request(old),{status:200,body:'OLD'});assert.deepEqual(w.network,[])});
test('current build absent asset still fetches and caches exact request',async()=>{const w=fixture();assert.deepEqual(await w.request(current),{status:200,body:'LATEST'});assert.equal(w.network.length,1);assert.equal(w.writes.length,1)});
test('non-build revision unaffected',async()=>{const w=fixture();assert.equal((await w.request('legacy')).status,200);assert.equal(w.network.length,1)});

