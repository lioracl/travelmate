'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/home.js'),'utf8');
function slice(a,b){const start=source.indexOf(a),end=source.indexOf(b,start+a.length);assert.ok(start>=0&&end>start,a);return source.slice(start,end);}
function handler(kind){
 let helper=source.includes('function homeModalFocusables(')?slice('  function homeModalFocusables(', '  function editTripDates('):'';
 if(kind==='date'){
  let code=source.includes('    function onDateKeydown(event)')?slice('    function onDateKeydown(event)',"    document.addEventListener('keydown', onDateKeydown)"):slice("    editor.addEventListener('keydown', function (event)","    editor.addEventListener('submit'").replace("    editor.addEventListener('keydown', function (event)",'    function onDateKeydown(event)').trim().replace(/\}\);$/,'}');
  return helper+'\n'+code+'\nonDateKeydown;';
 }
 return helper+'\n'+slice("  document.addEventListener('keydown', function (event) {\n    if (accountBackdrop.hidden)","  function setMessage(").replace("  document.addEventListener('keydown', function (event)",'(function (event)').trim().replace(/\}\);$/,'})');
}
function fixture(kind,specs,active,shift=false,other=false){
 const document={activeElement:null};
 const controls=specs.map(spec=>({isConnected:true,tabIndex:0,offsetParent:{},...spec,matches(){return !!this.disabled},closest(){return this.excluded?{}:null},getClientRects(){return this.noRect?[]:[{}]},focus(){document.activeElement=this}}));
 const panel={querySelectorAll(){return controls},contains(node){return controls.includes(node)}};
 const foreign={contains(){return false},closest(){return null},getClientRects(){return [{}]}};
 const outside={closest(){return other?foreign:null}};
 document.activeElement=active<0?outside:controls[active];
 let prevented=false;
 const event={key:'Tab',shiftKey:shift,target:document.activeElement,preventDefault(){prevented=true}};
 const context={document,editor:panel,accountPanel:panel,accountBackdrop:{hidden:false},current:()=>true,getComputedStyle(n){return{visibility:n.visibility||'visible'}}};
 vm.runInNewContext(handler(kind),context)(event);
 return {index:controls.indexOf(document.activeElement),prevented};
}
for(const kind of ['date','account']){
 test(kind+' fixed control remains eligible',()=>assert.deepEqual(fixture(kind,[{offsetParent:null},{}],1),{index:0,prevented:true}));
 test(kind+' excludes inert and hidden controls',()=>assert.deepEqual(fixture(kind,[{excluded:true},{},{visibility:'hidden'},{}],3),{index:1,prevented:true}));
 test(kind+' restores focus from outside',()=>assert.deepEqual(fixture(kind,[{},{}],-1),{index:0,prevented:true}));
 test(kind+' reverse wrap stays within dialog',()=>assert.deepEqual(fixture(kind,[{},{}],0,true),{index:1,prevented:true}));
 test(kind+' preserves foreign modal ownership',()=>assert.deepEqual(fixture(kind,[{},{}],-1,false,true),{index:-1,prevented:false}));
}
test('date editor registers and removes document keydown listener',()=>{assert.match(source,/document\.addEventListener\('keydown', onDateKeydown\)/);assert.match(source,/document\.removeEventListener\('keydown', onDateKeydown\)/)});

