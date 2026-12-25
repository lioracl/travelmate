'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('assets/v121-overview-06.js','utf8');
const a=source.indexOf('    var direct = function(selector)'),b=source.indexOf('    function openThrough',a);
function setup(rows){
 let closed=0,overlay=0,clicks=0;
 const target={isConnected:true,disabled:false,getAttribute:()=>null,click(){clicks++}};
 const state={rows:rows===undefined?[target]:rows};
 const env={document:{querySelectorAll:()=>state.rows,querySelector:()=>state.rows[0]},closeTools(){closed++},history:{closeOverlay(){overlay++}},toolsStatus:{}};
 const fn=vm.runInNewContext(source.slice(a,b)+'\ndirect',env);
 return {fn,target,state,env,counts:()=>[closed,overlay,clicks]};
}
test('missing, ambiguous or disabled More-menu target is not offered',()=>{
 assert.equal(setup([]).fn('#target'),null);
 const h=setup();h.state.rows.push(h.target);assert.equal(h.fn('#target'),null);
 h.state.rows=[h.target];h.target.disabled=true;assert.equal(h.fn('#target'),null);
});
test('target retired between menu render and click does not close the menu',()=>{
 const h=setup(),action=h.fn('#target');assert.equal(typeof action,'function');
 h.state.rows=[];action();assert.deepEqual(h.counts(),[0,0,0]);assert.ok(h.env.toolsStatus.textContent);
 h.state.rows=[h.target];action();assert.deepEqual(h.counts(),[1,1,1]);
});
