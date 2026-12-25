'use strict';
// PR 188: one explicit Home opt-in, default off. Do not suppress the destination wizard.
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path'), vm=require('node:vm');
const shell=fs.readFileSync(path.join(__dirname,'../assets/app-shell.js'),'utf8');
const marker='(function installProfileSettingsPilot()';
assert.equal(shell.split(marker).length,2);
function open(search,{wizard=false,home=true}={}) {
  let loads=0;
  const modal={addEventListener(){}};
  const document={readyState:'complete',body:{classList:{contains:key=>home&&key==='home-page'}},
    addEventListener(){},getElementById:id=>wizard&&id==='modal-destination'?modal:null};
  const window={addEventListener(){},TravelMateAppShell:{},TravelMateFeatures:{ensureAccount(){loads++;return false;}}};
  vm.runInNewContext(shell.slice(shell.indexOf(marker)),{location:{search},window,document,URLSearchParams});
  return {loads,installed:!!window.TravelMateAppShell.pilot};
}
for(const q of ['','?v12pilot=','?v12pilot=admin','?v12pilot=Profile',
  '?v12pilot=profile&v12pilot=settings','?v12pilot=settings&v12pilot=',
  '?v12pilot=settings&v12pilot=settings','?v12pilot=profile&v12%70ilot=profile']) {
  test('no unambiguous account pilot: '+(q||'absent'),()=>{
    assert.deepEqual(open(q,{wizard:true}),{loads:0,installed:true});
    assert.deepEqual(open(q),{loads:0,installed:false});
  });
}
for(const q of ['?v12pilot=profile','?v12pilot=settings','?id=A&v12pilot=profile&day=2']) {
  test('Home opt-in only: '+q,()=>{
    assert.deepEqual(open(q),{loads:1,installed:true});
    assert.deepEqual(open(q,{wizard:true}),{loads:1,installed:true});
    assert.deepEqual(open(q,{home:false}),{loads:0,installed:false});
  });
}
