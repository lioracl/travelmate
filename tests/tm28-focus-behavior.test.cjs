const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
function source(file){return fs.readFileSync(path.join(root,file),'utf8')}
function handler(kind){
  const s=source(kind==='settings'?'assets/security-center.js':'assets/ai-assistant.js');
  const start=kind==='settings'?'  function trapDialogFocus(event) {':"    document.addEventListener('keydown', function (event) {\n      if (!state.open) return;";
  const end=kind==='settings'?'\n  function profileFromSession()':"\n    document.addEventListener('touchmove'";
  const a=s.indexOf(start),b=s.indexOf(end,a); assert.ok(a>=0&&b>a);
  let code=s.slice(a,b);
  if(kind==='settings')code+='\ntrapDialogFocus;';
  else code=code.replace("    document.addEventListener('keydown', function (event) {","(function (event) {").trim().replace(/\}\);$/,'});');
  return code;
}
function fixture(kind, specs, active, shift=false, nested=false){
  const doc={activeElement:null};
  const controls=specs.map(spec=>({
    isConnected:true,tabIndex:0,offsetParent:{},...spec,
    matches(){return !!this.disabled},closest(){return this.excluded?{}:null},
    getClientRects(){return this.noRect?[]:[{}]},
    focus(){doc.activeElement=this}
  }));
  const outside={closest(){return nested?{}:null}};
  doc.activeElement=active===-1?outside:controls[active];
  const dialog={hidden:false,dataset:{waveScreen:'14'},querySelectorAll(){return controls},contains(n){return controls.includes(n)}};
  doc.querySelector=()=>dialog;
  let prevented=false;
  const event={key:'Tab',shiftKey:shift,target:outside,preventDefault(){prevented=true}};
  const fn=vm.runInNewContext(handler(kind),{document:doc,ui:{panel:dialog},state:{open:true},getComputedStyle(n){return {visibility:n.visibility||'visible'}}});
  fn(event);
  return {index:controls.indexOf(doc.activeElement),prevented};
}
for (const kind of ['settings','mate']){
  test(kind+' wraps to fixed-position eligible first control',()=>{
    assert.deepEqual(fixture(kind,[{offsetParent:null},{}],1),{index:0,prevented:true});
  });
  test(kind+' excludes inert or aria-hidden control from tab wrap',()=>{
    assert.deepEqual(fixture(kind,[{excluded:true},{},{}],2),{index:1,prevented:true});
  });
  test(kind+' redirects outside focus into open dialog',()=>{
    assert.deepEqual(fixture(kind,[{},{}],-1),{index:0,prevented:true});
  });
  test(kind+' preserves reverse wrap',()=>{
    assert.deepEqual(fixture(kind,[{},{}],0,true),{index:1,prevented:true});
  });
}
test('mate preserves nested overlay keyboard ownership',()=>{
  assert.deepEqual(fixture('mate',[{},{}],-1,false,true),{index:-1,prevented:false});
});
