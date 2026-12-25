'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
async function run({hidden=false,foreign=false,stale=false}={}){
 const source=fs.readFileSync('assets/ai-assistant.js','utf8');
 const a=source.indexOf('  function restoreNativeFocus()'),b=source.indexOf('  function setOpen(',a);assert.ok(a>=0&&b>a);
 const calls=[],rect={left:5,top:5,right:25,bottom:25,width:20,height:20};
 const doc={body:{},documentElement:{}};
 const ctl=(n,opts={})=>({isConnected:true,tabIndex:0,getClientRects(){return [rect]},matches(){return false},closest(){return null},focus(){calls.push(n);doc.activeElement=this},...opts});
 const target=ctl('trigger',hidden?{closest(selector){return selector.includes('[inert]')?{}:null}}:{});
 const orb=ctl('orb'),layer={closest(){return null},getClientRects(){return [rect]}};
 doc.activeElement=foreign?ctl('foreign',{closest(selector){return selector.includes('aria-modal')?layer:null}}):doc.body;
 const scope={document:doc,location:{href:'https://example.test/'},mateOpenToken:1,state:{lifecycleGeneration:1,open:false},lifecycleUserId:'owner',nativeOpenTrigger:target,ui:{panel:{hidden:true,contains(){return false}},orb},getComputedStyle:()=>({visibility:'visible'})};
 vm.runInNewContext(source.slice(a,b)+'\nrestoreNativeFocus()',scope);if(stale)scope.mateOpenToken++;
 await Promise.resolve();await Promise.resolve();return calls;
}
test('Mate restores the actual eligible opener',async()=>assert.deepEqual(await run(),['trigger']));
test('Mate rejects an inert opener and falls back to orb',async()=>assert.deepEqual(await run({hidden:true}),['orb']));
test('Mate does not steal focus from a visible foreign modal',async()=>assert.deepEqual(await run({foreign:true}),[]));
test('Mate cancels outdated focus restoration',async()=>assert.deepEqual(await run({stale:true}),[]));

