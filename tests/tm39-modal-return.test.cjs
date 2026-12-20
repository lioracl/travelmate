'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
function behavior(kind,{mobile=false,invalid=false,foreign=false,reopen=false}={}){
 const source=fs.readFileSync(kind==='about'?'assets/about.js':'assets/security-center.js','utf8');
 const start=source.indexOf(kind==='about'?'  function visibleAboutControl(':'  function closeDialog()');
 const end=source.indexOf(kind==='about'?'  function addSidebarEntry(':'  function trapDialogFocus(',start);
 assert.ok(start>=0&&end>start);const code=source.slice(start,end);
 const calls=[],tasks=[];
 const rect={width:20,height:20,left:5,top:5,right:25,bottom:25};
 const control=(name,opts={})=>({isConnected:true,tabIndex:0,matches(){return false},closest(){return null},getBoundingClientRect(){return rect},getClientRects(){return [rect]},hasAttribute(){return false},focus(){calls.push(name)},...opts});
 const opener=control('opener',invalid?{isConnected:false}:{}),menu=control('menu'),fallback=control('fallback');
 let opened=true;
 const modal={isConnected:true,hidden:false,classList:{contains(){return opened},remove(){opened=false}},setAttribute(){},contains(){return false}};
 const oldFocus=control('old-dialog',{closest(){return modal}});
 const document={activeElement:oldFocus,body:{classList:{remove(){}}},querySelector(q){if(q==='[data-mobile-menu]')return menu;if(q.includes(':not([hidden])'))return modal.hidden?null:modal;return modal},querySelectorAll(q){return q==='[data-mobile-menu]'?[menu]:[fallback]}};
 const styles=()=>({visibility:'visible'});
 const window={matchMedia:()=>({matches:mobile}),setTimeout:fn=>{tasks.push(fn)},getComputedStyle:styles,innerHeight:800,innerWidth:400};
 const scope={window,document,requestAnimationFrame:fn=>tasks.push(fn),getComputedStyle:styles,innerHeight:800,innerWidth:400,aboutReturnFocus:opener,dialogReturnFocus:opener,dialogGeneration:0};
 vm.runInNewContext(code+'\n'+(kind==='about'?'closeAbout()':'closeDialog()'),scope);
 if(foreign){const layer={closest(){return null},getClientRects(){return [rect]},contains(){return false}};document.activeElement=control('foreign',{closest(selector){return selector.includes('aria-modal')?layer:null}});}
 if(reopen){opened=true;modal.hidden=false;scope.dialogGeneration++}
 for(const fn of tasks)fn();return calls;
}
for(const kind of ['about','settings']){
 test(kind+' restores desktop opener',()=>assert.deepEqual(behavior(kind),['opener']));
 test(kind+' restores visible mobile menu',()=>assert.deepEqual(behavior(kind,{mobile:true}),['menu']));
 test(kind+' falls back when opener detached',()=>assert.deepEqual(behavior(kind,{invalid:true}),['fallback']));
 test(kind+' does not steal focus from a newly opened dialog',()=>assert.deepEqual(behavior(kind,{foreign:true}),[]));
 test(kind+' deferred restore cannot override reopened dialog',()=>assert.deepEqual(behavior(kind,{reopen:true}),[]));
}

