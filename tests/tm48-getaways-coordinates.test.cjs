'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync('assets/travel-services.js','utf8');
const chunk=(a,b)=>src.slice(src.indexOf('function '+a+'('),src.indexOf('function '+b+'('));
function fixture(center,rows){
 let submit,rendered=null,fallback=0,requests=[];
 const status={classList:{add(){},remove(){}},textContent:''},results={children:[],innerHTML:''};
 const form={elements:{radius:{value:100000},type:{value:'all'}},addEventListener:(name,fn)=>{submit=fn}};
 const c={document:{querySelector:s=>({'[data-getaway-form]':form,'[data-getaway-status]':status,'[data-getaway-results]':results})[s]},trip:{city:'Synthetic',country:'QA'},setTimeout:()=>1,clearTimeout(){},AbortController,encodeURIComponent,fetch:async url=>{requests.push(url);return {ok:true,json:async()=>url.includes('nominatim')?center:{elements:rows}}},renderGetaways:v=>{rendered=JSON.parse(JSON.stringify(v))},getawayFallback(){fallback++}};
 vm.createContext(c);
 vm.runInContext(chunk('wireGetaways','renderGetaways')+chunk('geocode','escape'),c);c.wireGetaways();
 return {run:()=>submit({preventDefault(){}}),get rendered(){return rendered},get fallback(){return fallback},requests};
}
test('Getaways accepts valid zero coordinates from nodes and centers',async()=>{
 const f=fixture([{lat:'0.1',lon:'0.1'}],[{lat:0,lon:0,tags:{name:'Origin'}},{center:{lat:0,lon:.2},tags:{name:'Center'}}]);await f.run();
 assert.deepEqual(f.rendered.map(x=>[x.name,x.lat,x.lon]).sort((a,b)=>a[0].localeCompare(b[0])),[['Center',0,.2],['Origin',0,0]].sort((a,b)=>a[0].localeCompare(b[0])));
});
test('Getaways rejects out of range and malformed provider rows',async()=>{
 const f=fixture([{lat:'0.1',lon:'0.1'}],[{lat:91,lon:1,tags:{name:'Latitude'}},{lat:1,lon:181,tags:{name:'Longitude'}},{lat:' ',lon:1,tags:{name:'Blank'}},{lat:false,lon:1,tags:{name:'Boolean'}},{lat:1,lon:1,tags:{name:'Valid'}}]);await f.run();
 assert.deepEqual(f.rendered.map(x=>x.name),['Valid']);
});
for(const bad of [null,'',false,'NaN',91])test('Getaways rejects invalid destination '+JSON.stringify(bad)+' before querying Overpass',async()=>{
 const f=fixture([{lat:bad,lon:'0'}],[]);await f.run();assert.equal(f.fallback,1);assert.equal(f.requests.length,1);
});
