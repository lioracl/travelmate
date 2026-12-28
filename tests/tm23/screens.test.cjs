'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {mount} = require('./runtime.cjs');

const later = () => new Promise(resolve => setImmediate(resolve));
const action = (f,name) => f.doc.body.querySelectorAll('button').find(b => b.dataset.homeAction === name);
function home21(preset, hooks) {
  const f = mount('01',preset);
  Object.assign(f.win.TravelMateHomeOwner,hooks);
  f.onRoute({screen:'21',tripId:'T'});
  return f;
}
test('21-04 | demo requests confirmation and never sends a deletion', async () => {
  let calls = 0;
  const f = home21({}, {isDemonstration:()=>true,remove:()=>assert.fail('no mutation in demo')});
  f.win.confirm = () => {calls++;return true;};
  action(f,'מחיקת טיול').click();
  await later();
  assert.equal(calls,1);
  assert.equal(f.routes.length,0);
});
test('21 | cached view offers no destructive action without a session', () => {
  const f = home21({user:null,tripList:{phase:'offline',showTrips:true}}, {remove:()=>assert.fail()});
  assert.equal(action(f,'מחיקת טיול').disabled,true);
});
test('21 | one delete per visible owner and trip, account transition retires navigation', async () => {
  const pending = Promise.withResolvers(), calls = [];
  const f = home21({}, {remove:(id,scope)=>{calls.push({id,scope});return pending.promise;}});
  const btn = action(f,'מחיקת טיול');
  btn.click();btn.click();
  assert.equal(calls.length,1);
  assert.equal(calls[0].id,'T');
  assert.equal(calls[0].scope.userId,'A');
  assert.equal(calls[0].scope.generation,7);
  assert.equal(calls[0].scope.isCurrent(),true);
  f.refresh();
  assert.equal(action(f,'מחיקת טיול').disabled,true);
  f.x.generation++;
  assert.equal(calls[0].scope.isCurrent(),false);
  pending.resolve(true);await later();
  assert.equal(f.routes.length,0);
});
test('21 | missing lock provides local feedback and a fresh authorized action can finish', async () => {
  let requests = 0;
  const f = home21({}, {remove:async()=>{
    if (++requests===1) throw Object.assign(new Error('internal'),{code:'LOCK_UNAVAILABLE'});
    return true;
  }});
  const control=action(f,'מחיקת טיול');
  control.click();await later();
  assert.ok(f.doc.body.querySelectorAll('p').some(p=>p.textContent.includes('נשמר ללא שינוי')));
  assert.equal(control.disabled,false);
  assert.equal(f.routes.length,0);
  control.click();await later();
  assert.equal(requests,2);
  assert.equal(f.routes[0][0],'01');
});

test('21 | return to the same trip while waiting releases only its new control on rejection', async () => {
  const gate = Promise.withResolvers();
  const f = home21({}, {remove:()=>gate.promise});
  action(f,'מחיקת טיול').click();
  f.onRoute({screen:'21',tripId:'U'});
  assert.equal(action(f,'מחיקת טיול').disabled,false);
  f.onRoute({screen:'21',tripId:'T'});
  const current = action(f,'מחיקת טיול');
  assert.equal(current.disabled,true);
  gate.reject(new Error('TRIP_OWNER_CHANGED'));
  await later();
  assert.equal(current.disabled,false);
  assert.equal(f.routes.length,0);
  assert.equal(f.doc.body.querySelectorAll('p').some(p=>p.textContent.includes('המחיקה לא אושרה')),false);
});

const fs17=require('node:fs'),vm17=require('node:vm');
function profile17(start='17',customize=()=>{}){
 const f=mount('06'),{win,doc,loc,x}=f;
 const host=doc.createElement('main'),dock=doc.createElement('nav'),entry=doc.createElement('button');
 host.dataset.v121Home='';dock.className='v121-home-dock';host.append(entry,dock);doc.body.append(host);
 const history={state:null}, listeners={};
 Object.assign(win.TravelMateHomeNavigation,{
  pushOverlay(n,close){history.state={travelMateHomeOverlay:n};f.overlay=close;},
  closeOverlay(n){assert.equal(n,'profile40');history.state=null;}
 });
 win.TravelMateUserProfile={fromUser:()=>({initials:'א',name:'אפרת',preferences:{interests:[]},greeting:'שלום'}),preferenceSummary:()=>({items:[]})};
 doc.addEventListener=(type,listener)=>{(listeners[type]??=[]).push(listener);};
 Object.assign(f,{entry,host,dock,history,cmd:key=>doc.querySelector('[data-pf40-command="'+key+'"]'),key(key,shiftKey=false){
  let prevented=false;
  for(const l of listeners.keydown||[])l({key,shiftKey,preventDefault(){prevented=true;},stopImmediatePropagation(){}});
  return prevented;
 }});
 function CustomEvent(type,{detail}={}){this.type=type;this.detail=detail;}
 loc.search=new URL(loc.href).search;win.location=loc;win.history=history;win.document=doc;
 customize(f);
 const profile='assets/v121-profile-17-18-36-39.js';
 vm17.runInNewContext(fs17.readFileSync(profile,'utf8'),{window:win,document:doc,CustomEvent,location:loc,history,URL,URLSearchParams,queueMicrotask,console,setTimeout,clearTimeout},{filename:profile});
 f.api=win.TravelMateProfile40;entry.focus();
 assert.equal(f.api.open(start,entry),true);
 return f;
}
test('17 • a current unambiguous recent trip uses its exact owner and URL-encoded id despite unrelated changes',()=>{
 const f=profile17('17',({x})=>{x.trips[0].id='T &?#';});
 f.x.trips[0].budget=90;
 f.cmd('recent-0').click();
 const u=new URL(f.loc.href);
 assert.equal(u.pathname,'/trip/custom/index.html');
 assert.deepEqual([...u.searchParams],[['id','T &?#'],['owner','A']]);
});
for(const [risk,mutate] of Object.entries({
 flagged:x=>{x.trips[0].deleted=true;}, pending:x=>{x.trips[0].deletePending=true;},
 deleted:x=>{x.trips[0].deletedAt='2027-04-01';}, tombstone:x=>{x.trips[0].deleted_at='2027-04-01';},
 repeated:x=>x.trips.push({...x.trips[0]}), retired:x=>{x.tripList.showTrips=false;},
 invalid:x=>{x.trips[0].id='  ';}, foreign:x=>{x.trips[0].ownerId='B';}
})){
 test('17 • do not display or count a '+risk+' recent trip',()=>{
  const f=profile17('17',({x})=>mutate(x));
  const shown=f.doc.body.querySelectorAll('.pf40-account-trip').map(n=>n.title);
  assert.deepEqual(shown,risk==='retired'?[]:['טיול U']);
  assert.equal(f.doc.querySelector('.pf40-account-stats').children[1].children[1].textContent,risk==='retired'?'אין נתון':'1');
 });
 test('17 • recheck '+risk+' at selection and keep an accessible status',()=>{
  const f=profile17(),start=f.loc.href;mutate(f.x);
  f.cmd('recent-0').click();
  assert.equal(f.loc.href,start);
  const s=f.doc.querySelector('[data-pf40-status]');
  assert.equal(s.getAttribute('role'),'status');assert.match(s.textContent,/טיול/);assert.doesNotMatch(s.textContent,/Auth/);
 });
}
for(const property of ['city','name','start','end','country','image']){
 test('17 • a changed '+property+' must not redirect an old card',()=>{
   const f=profile17(),start=f.loc.href;
   f.x.trips[0][property]=property==='image'?'assets/v121-media/rome.jpg':'different';
   f.cmd('recent-0').click();assert.equal(f.loc.href,start);
 });
}
test('17 • account ABA retires old controls without restoring stale focus',()=>{
 const f=profile17(),start=f.loc.href;f.x.generation+=2;f.cmd('recent-0').click();
 assert.equal(f.api.isOpen(),false);assert.equal(f.loc.href,start);assert.notEqual(f.doc.activeElement,f.entry);
});
test('17 → 18 → 17 • keyboard returns to settings, then to original entry',()=>{
 const f=profile17();f.cmd('settings').click();
 assert.equal(f.doc.activeElement.tagName,'h1');
 assert.ok(f.key('Escape'));assert.equal(f.doc.activeElement,f.cmd('settings'));
 assert.ok(f.key('Escape'));assert.equal(f.doc.activeElement,f.entry);
 assert.equal(f.entry.inert,undefined);assert.equal(f.dock.parentNode,f.host);
});
test('17 • redirect escaped Tab focus to the first or last usable modal control',()=>{
 const f=profile17(),controls=f.doc.querySelector('.pf40').querySelectorAll('button');
 controls[0].tabIndex=-1;controls.at(-1).inert=true;
 f.doc.activeElement=f.doc.body;assert.ok(f.key('Tab'));assert.equal(f.doc.activeElement,controls[1]);
 f.doc.activeElement=f.doc.body;assert.ok(f.key('Tab',true));assert.equal(f.doc.activeElement,controls.at(-2));
});

function accountPilot17(){
 const f=mount('06'),{doc,win,loc,x}=f;
 doc.body.classList.add('is-authenticated');doc.getElementById=()=>null;
 doc.readyState='complete';doc.addEventListener=()=>{};doc.removeEventListener=()=>{};
 const add=(p,attrs)=>{let n=doc.createElement('div');Object.assign(n.dataset,attrs);p.append(n);return n;};
 const profile=add(doc.body,{cloudAccountBackdrop:''}),session=add(profile,{cloudSession:''});
 const panel=add(session,{cloudAccount:''});add(panel,{smartProfile:''});profile.hidden=true;
 const trigger=doc.createElement('button');trigger.className='home-profile-launcher';doc.body.append(trigger);
 let openings=0;
 trigger.addEventListener('click',()=>{openings++;profile.hidden=false;});
 const features={ensureAccount(){return new Promise(resolve=>{f.resolve=resolve;});}};
 Object.assign(win,{TravelMateAppShell:{},TravelMateFeatures:features,TravelMateCloud:{getCachedTrips:()=>structuredClone(x.trips),currentUserId:()=>x.user?.id,currentIdentityGeneration:()=>x.generation}});
 loc.search='?v12pilot=profile';loc.href='https://synthetic.invalid/index.html'+loc.search;
 const shell=fs17.readFileSync('assets/app-shell.js','utf8');
 const marker='(function installProfileSettingsPilot()';
 assert.equal(shell.split(marker).length,2);
 vm17.runInNewContext(shell.slice(shell.indexOf(marker)),{window:win,document:doc,location:loc,URL,URLSearchParams,console,getComputedStyle:()=>({visibility:'visible'}),MutationObserver:class {observe(){}disconnect(){}}});
 return Object.assign(f,{trigger,profile,panel,pilot:win.TravelMateAppShell.pilot,openings:()=>openings});
}
for(const [name,act] of Object.entries({
 moved:f=>{f.loc.href='https://synthetic.invalid/trip/custom/index.html?id=other';f.loc.search='?id=other';},
 duplicate:f=>{f.loc.search+='&v12pilot=settings';f.loc.href+='&v12pilot=settings';},
 hidden:f=>{f.trigger.hidden=true;},inert:f=>{f.trigger.inert=true;},
 switched:f=>{f.x.generation++;},loader:f=>{f.win.TravelMateFeatures={};},
 about:f=>{f.doc.body.classList.add('about-open');},
 focused:f=>{const input=f.doc.createElement('input');f.doc.body.append(input);input.focus();},
 canceled:f=>f.refresh('travelmate:account-context-changed')
}))test('PR188 • cold entry does not auto-open after '+name,async()=>{
 const f=accountPilot17();act(f);f.resolve(true);await later();
 assert.equal(f.openings(),0);assert.equal(f.pilot.snapshot().pending,false);
 assert.equal(f.pilot.snapshot().active,null);
});
test('PR188 • explicit profile cold entry shows only current unambiguous owned rows and restores original controls',async()=>{
 const f=accountPilot17();
 f.x.trips.push({...f.x.trips[0],id:'V',ownerId:'B',city:'foreign',start:'2029-01-01'},
  {...f.x.trips[0],id:'D',deletedAt:1,city:'deleted',start:'2029-02-10'},{...f.x.trips[1]},{...f.x.trips[1],id:'P',deletePending:true});
 f.resolve(true);await later();
 assert.equal(f.openings(),1);assert.equal(f.pilot.snapshot().active,'profile');
 const list=f.panel.querySelectorAll('.tm121-recent-trip');
 assert.deepEqual(list.map(b=>b.querySelector('strong').textContent),['תל אביב']);
 assert.equal(f.panel.querySelector('.tm121-metrics').querySelectorAll('strong')[1].textContent,'1');
 f.profile.hidden=true;f.pilot.sync();
 assert.equal(f.pilot.snapshot().active,null);assert.equal(f.trigger.inert,undefined);
 assert.equal(f.panel.querySelector('.tm121-metrics'),null);
});

test('17 • after refresh avoid retargeting focus to the new occupant of a list slot',()=>{
 const f=profile17();const old=f.cmd('recent-0'),start=f.loc.href;
 old.focus();f.refresh();assert.equal(f.doc.activeElement,old);
 f.x.trips.shift();f.refresh();assert.equal(old.isConnected,false);
 assert.equal(f.cmd('recent-0').title,'טיול U');assert.equal(f.doc.activeElement,f.cmd('all-trips'));
 old.click();assert.equal(f.loc.href,start);
 f.x.tripList.showTrips=false;f.refresh('travelmate:home-auth');
 assert.equal(f.cmd('recent-0'),null);assert.equal(f.doc.activeElement,f.cmd('all-trips'));
});
test('17 • after identity loss do not reveal stale rows or focus the previous user’s opener',()=>{
 const f=profile17();f.x.user={id:'B'};f.refresh();
 assert.equal(f.doc.querySelector('.pf40'),null);assert.notEqual(f.doc.activeElement,f.entry);
});
test('PR188 • two competing visible dialogs must never receive the pilot overlay',async()=>{
 const f=accountPilot17();const other=f.doc.createElement('div');other.dataset.securityDialog='';
 f.doc.body.append(other);f.profile.hidden=false;f.resolve(true);await later();
 assert.equal(f.pilot.snapshot().active,null);assert.equal(f.openings(),0);
 assert.equal(f.panel.querySelector('.tm121-metrics'),null);
});

for(const reason of ['hide','remove','revoke','swap'])test('PR188 • open profile respects live '+reason+' without replacing the list action',async()=>{
 const f=accountPilot17();f.resolve(true);await later();
 const selector='.tm121-recent-trip',list=f.panel.querySelector('.tm121-recent-trips'),action=list.parentNode.querySelector('button');
 action.focus();assert.equal(f.panel.querySelectorAll(selector).length,2);
 if(reason==='hide')f.x.tripList.showTrips=false;
 if(reason==='remove')f.x.trips.pop();
 if(reason==='revoke')f.x.generation++;
 if(reason==='swap'){f.x.user.id='B';f.x.trips=f.x.trips.map(t=>({...t,city:'other',ownerId:'B'}));}
 f.refresh();await later();
 assert.equal(f.panel.querySelectorAll(selector).length,reason==='remove'?1:0);
 assert.equal(f.panel.querySelector('.tm121-metrics').querySelectorAll('strong')[1].textContent,reason==='remove'?'1':'—');
 assert.equal(f.doc.activeElement,action);assert.equal(action.isConnected,true);
 if(reason==='hide'){f.x.tripList.showTrips=true;f.refresh();assert.equal(f.panel.querySelectorAll(selector).length,2);}
 f.pilot.dispose();f.refresh();assert.equal(f.doc.querySelector(selector),null);
});

const createVoice68=require('../../assets/settings-preferences.js');
function voice68(screen='68'){
 return profile17(screen,f=>{
  const {win,x}=f;
  f.data=new Map();f.emitted=[];f.notices=[];f.loads=[];
  const add=win.addEventListener.bind(win);
  win.addEventListener=(type,fn,opts)=>{if(!opts?.once)return add(type,fn);
   function once(e){win.removeEventListener(type,once);fn(e);}add(type,once);};
  win.CustomEvent=class {constructor(type,{detail}={}){Object.assign(this,{type,detail});}};
  win.TravelMateCloud={currentUserId:()=>x.user.id,currentIdentityGeneration:()=>x.generation};
  win.localStorage={getItem:k=>f.data.get(k)??null,setItem:(k,v)=>f.data.set(k,v)};
  win.TravelMateSettings=createVoice68(win);
  win.TravelMateFeatures={load(name){f.loads.push(name);return new Promise((resolve,reject)=>Object.assign(f,{resolve,reject}));}};
  win.TravelMateEvents={names:{askAi:'ask'},emit:(name,payload)=>f.emitted.push([name,payload.source])};
  win.addEventListener('travelmate:ui-notice',e=>f.notices.push(e.detail.message));
 });
}
const prefA='travelmate-settings:A:mate-voice';
function selected68(f){
 const values=f.doc.querySelector('.pf40-chips').querySelectorAll('button');
 return values.filter(n=>n.getAttribute('aria-pressed')==='true').map(n=>n.dataset.pf40Command);
}
test('38 ↔ 68 • only explicit voice choice is persistent, with keyboard return, account readback and reload',()=>{
 const f=voice68('38'),{win}=f;
 f.cmd('voice-style').click();assert.equal(f.data.size,0);
 f.cmd('voice-style-calm').click();assert.deepEqual(selected68(f),['voice-style-calm']);
 assert.equal(JSON.parse(f.data.get(prefA)).style,'calm');assert.equal(f.doc.querySelector('.pf40').dataset.actionState,'LOCAL_SAVED');
 assert.ok(f.key('Escape'));assert.equal(f.doc.activeElement,f.cmd('voice-style'));
 assert.match(f.cmd('voice-style').querySelector('small').textContent,/רגוע/);
 assert.equal(createVoice68(win).getVoicePreferences().style,'calm');
 f.x.user.id='B';assert.equal(createVoice68(win).getVoicePreferences().style,'auto');
 assert.equal(f.data.size,1);assert.deepEqual(f.loads,[]);
});
for(const screen of ['38','68'])test(screen+' • cross-tab storage refreshes all visible voice settings without losing focus',()=>{
 const f=voice68(screen),button=f.cmd(screen==='38'?'voice-style':'voice-style-auto');
 button.focus();f.data.set(prefA,JSON.stringify({style:'energetic',enabled:false}));
 f.win.dispatchEvent({type:'storage',key:prefA});
 if(screen==='38'){
  assert.equal(f.doc.querySelector('[data-voice-enabled]').checked,false);
  assert.match(button.querySelector('small').textContent,/נמרץ/);
 }else assert.deepEqual(selected68(f),['voice-style-energetic']);
 assert.equal(f.doc.activeElement,button);
});
for(const [reason,mock] of Object.entries({
 owner:f=>{f.win.TravelMateSettings=createVoice68(f.win);},
 disabled:f=>{f.win.localStorage.setItem=()=>{};},
 quota:f=>{f.win.localStorage.setItem=()=>{throw Error('quota');};},
 read:f=>{f.win.localStorage.getItem=()=>{throw Error('local unavailable');};}
}))test('68 • reject stale or unverified save after '+reason,()=>{
 const f=voice68();mock(f);f.cmd('voice-style-professional').click();
 assert.equal(f.data.size,0);assert.deepEqual(selected68(f),['voice-style-auto']);
 assert.equal(f.doc.querySelector('.pf40').dataset.actionState,'LOCAL_NOT_SAVED');
});
for(const mode of ['other','ABA','cloud','storage'])test('68 • storage read must not commit a preference across '+mode,()=>{
 const f=voice68(),{win}=f;
 const read=win.localStorage.getItem;
 win.localStorage.getItem=k=>{
  if(mode==='other')f.x.user.id='B';else if(mode==='ABA')f.x.generation+=2;
  else if(mode==='cloud')win.TravelMateCloud={...win.TravelMateCloud};
  else win.localStorage={...win.localStorage};
  return read(k);
 };
 const saved=win.TravelMateSettings.setVoicePreferences({style:'clear'},{accountId:'A'});
 assert.equal(saved,null);assert.equal(f.data.size,0);
});
test('68 • never report saved after a same-turn external preference replacement',()=>{
 const f=voice68();
 f.win.addEventListener('travelmate:voice-preferences-changed',()=>f.data.set(prefA,JSON.stringify({style:'clear'})));
 f.cmd('voice-style-calm').click();assert.deepEqual(selected68(f),['voice-style-clear']);
 assert.equal(f.doc.querySelector('.pf40').dataset.actionState,'LOCAL_NOT_SAVED');
});
function openMate68(){
 const f=voice68();assert.deepEqual(f.loads,[]);const source=f.cmd('mate-modes');
 source.click();assert.equal(f.api.isOpen(),false);assert.deepEqual(f.loads,[]);
 f.refresh('popstate');assert.deepEqual(f.loads,['assistant']);return f;
}
test('68 → MATE • one explicit request on the same route only after overlay return and readiness',async()=>{
 const f=openMate68();assert.deepEqual(f.emitted,[]);f.resolve(true);await later();f.refresh('popstate');await later();
 assert.deepEqual(f.emitted,[['ask','voice-settings']]);assert.deepEqual(f.loads,['assistant']);
});
for(const [reason,mutate]of Object.entries({
 account:f=>{f.x.generation+=2;},route:f=>{f.loc.href+='&trip=other';},
 loader:f=>{f.win.TravelMateFeatures={};},emitter:f=>{f.win.TravelMateEvents={};},
 hidden:f=>f.refresh('pagehide'),
 reentered:f=>{f.api.open('17',f.entry);f.api.close();},
 overlay:f=>{f.history.state={travelMateHomeOverlay:'other'};}
}))test('68 → MATE • no stale launch or failure notice after '+reason,async()=>{
 for(const success of [true,false]){
  const f=openMate68();mutate(f);if(success)f.resolve(true);else f.reject(new Error('old'));
  await later();assert.deepEqual(f.emitted,[]);assert.deepEqual(f.notices,[]);
 }
});
test('68 → MATE • an unavailable assistant returns a single visible failure notice without automatic retry',async()=>{
 for(const outcome of ['unavailable','error']){
  const f=openMate68();if(outcome==='error')f.reject(new Error('unavailable'));else f.resolve(false);
  await later();assert.deepEqual(f.loads,['assistant']);assert.deepEqual(f.emitted,[]);
  assert.equal(f.notices.length,1);assert.match(f.notices[0],/MATE/);
 }
});
test('68 • pressed indicator follows the approved system accent in Light and Dark',()=>{
 const css=fs17.readFileSync('assets/v121-profile-17-18-36-39.css','utf8');
 const choices=[...css.matchAll(/\.pf40\[data-wave-screen="68"\] \.pf40-chips button\[aria-pressed="true"\]\{([^}]+)\}/g)];
 assert.match(choices.at(-1)[1],/background:var\(--tm-action-primary/);
 assert.match(choices.at(-1)[1],/color:#fff/);
 const palette=fs17.readFileSync('assets/theme.js','utf8');
 const swatches=[...palette.matchAll(/primary: '#([\da-f]{6})'/ig)];
 assert.ok(swatches.length>=5);
 for(const [,hex] of swatches){
  const [r,g,b]=hex.match(/../g).map(pair=>parseInt(pair,16)/255).map(n=>n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4);
  assert.ok(1.05/(.2126*r+.7152*g+.0722*b+.05)>=4.5,hex);
 }
});

test('68 • failed current actor lookup cannot write a preference to the guest slot',()=>{
 const f=voice68();
 f.win.TravelMateCloud.currentUserId=()=>{throw Error('unavailable');};
 assert.equal(f.win.TravelMateSettings.setVoicePreferences({style:'friendly'}),null);
 assert.equal(f.data.size,0);
});
test('68 • never merge a local edit over an intervening preference write',()=>{
 const f=voice68(),old=f.win.localStorage.getItem;
 let count=0;
 f.win.localStorage.getItem=k=>{
  if(++count===2)f.data.set(prefA,JSON.stringify({style:'clear',enabled:false}));
  return old(k);
 };
 f.cmd('voice-style-calm').click();
 assert.equal(f.win.TravelMateSettings.getVoicePreferences().enabled,false);
 assert.equal(f.win.TravelMateSettings.getVoicePreferences().style,'clear');
 assert.deepEqual(selected68(f),['voice-style-clear']);
 assert.equal(f.doc.querySelector('.pf40').dataset.actionState,'LOCAL_NOT_SAVED');
});
function voiceRouter68(){
 return profile17('68',f=>{
  const {win,loc,doc,history}=f;
  loc.href='https://synthetic.invalid/index.html?screen=19';loc.search='?screen=19';
  const stack=[];f.events=[];f.requests=[];f.transitions=0;
  Object.assign(history,{
   pushState(state,unused,url){stack.push([this.state,loc.href]);this.replaceState(state,unused,url);},
   replaceState(state,unused,url){this.state=state;loc.href=String(url);loc.search=new URL(loc.href).search;},
   back(){f.transitions++;assert.ok(stack.length);queueMicrotask(()=>{const [state,url]=stack.pop();this.replaceState(state,'',url);win.dispatchEvent({type:'popstate',state});});}
  });
  win.TravelMateFeatures={load(name){f.requests.push(name);return new Promise(resolve=>{f.resolve=resolve;});}};
  win.TravelMateEvents={names:{askAi:'ask'},emit:(name,payload)=>f.events.push([name,payload.source])};
  const path='assets/navigation-memory.js';
  vm17.runInNewContext(fs17.readFileSync(path,'utf8'),{window:win,document:doc,location:loc,history,URLSearchParams,URL,queueMicrotask,setTimeout,clearTimeout},{filename:path});
 });
}
for(const path of ['normal','queued','roundtrip'])test('68 → 14 • Home route '+path+' across actual overlay and navigation owner',async()=>{
 const f=voiceRouter68(),nav=f.win.TravelMateHomeNavigation;
 assert.equal(f.history.state.travelMateHomeOverlay,'profile40');
 f.cmd('mate-modes').click();assert.equal(f.transitions,1);
 if(path==='queued')nav.navigate('01');
 await later();
 if(path==='queued'){assert.deepEqual(f.requests,[]);assert.equal(nav.snapshot().screen,'01');}
 else{
  assert.deepEqual(f.requests,['assistant']);
  if(path==='roundtrip'){nav.navigate('01');nav.navigate('19');}
  f.resolve(true);
 }
 await later();
 assert.deepEqual(f.events,path==='normal'?[['ask','voice-settings']]:[]);
});

test('68 • an explicit write can repair a corrupt preference in this account alone',()=>{
 const f=voice68();f.data.set(prefA,'not json');f.data.set('travelmate-settings:B:mate-voice','keep');
 f.cmd('voice-style-calm').click();
 assert.deepEqual(selected68(f),['voice-style-calm']);assert.equal(JSON.parse(f.data.get(prefA)).style,'calm');
 assert.equal(f.data.get('travelmate-settings:B:mate-voice'),'keep');
});
test('68 • unavailable assistant is announced by a connected visible product status and focus is restored',async()=>{
 const f=openMate68();f.resolve(false);await later();
 const s=f.doc.querySelector('[data-pf40-status]');
 assert.equal(s?.getAttribute('role'),'status');assert.ok(!s.closest('[inert],[hidden]'));assert.match(s.textContent,/MATE/);
 assert.equal(f.doc.activeElement,f.cmd('mate-modes'));
 assert.deepEqual(f.loads,['assistant']);
});
for(const reason of ['about','new-focus'])test('68 • never steal focus from '+reason+' while the assistant loads',async()=>{
 for(const ok of [true,false]){
  const f=openMate68();
  if(reason==='about')f.doc.body.classList.add('about-open');
  else {const input=f.doc.createElement('input');f.doc.body.append(input);input.focus();}
  const focus=f.doc.activeElement;f.resolve(ok);await later();
  assert.deepEqual(f.emitted,[]);assert.deepEqual(f.notices,[]);assert.equal(f.api.isOpen(),false);
  assert.equal(f.doc.activeElement,focus);
 }
});

const hText = elem=>[elem.textContent,...elem.children.map(hText)].join(' ');
function trip22(){
 const f=mount('01');f.onRoute({screen:'22',tripId:'T'});
 return {...f,form:f.doc.body.querySelector('form')};
}
for (const [reason,update] of Object.entries({
 generation:x=>x.generation++, logout:x=>{x.user=null;}, switched:x=>{x.user={id:'B'};},
 denied:x=>{x.tripList.showTrips=false;}, notReady:x=>{x.ready=false;},
 retired:x=>{x.trips[0].deletedAt=123;},pending:x=>{x.trips[0].deletePending=true;},
 invalidOwner:x=>{x.trips[0].ownerId=['A'];},wrongTrip:x=>{x.trips[0].id=['T'];},
 alias:x=>{x.trips.push({...x.trips[0],id:'T '});}
})){
 test('21-01 • retained opener never navigates after '+reason,()=>{
  const f=home21({},{});const where=f.loc.href;const opener=action(f,'פתיחת הטיול');assert.ok(opener);
  update(f.x);opener.click();assert.equal(f.loc.href,where);assert.deepEqual(f.routes,[]);
 });
}
for(const dst of ['overview','plan','places']){
 for(const marker of ['dirty','busy','switched','stale']){
  test('22 • '+dst+' preserves editor on '+marker,()=>{
   const f=trip22(),start=f.loc.href,control=action(f,'trip-nav:'+dst);
   assert.ok(f.form);assert.ok(control);
   if(marker==='dirty')f.form.dataset.dirty='true';
   if(marker==='busy')f.form.setAttribute('aria-busy','true');
   if(marker==='switched')f.x.generation++;
   if(marker==='stale')f.onRoute({screen:'21',tripId:'T'});
   control.click();assert.equal(f.loc.href,start);
   if(marker==='dirty'||marker==='busy')assert.ok(f.form.isConnected);
  });
 }
 test('22 • '+dst+' accepts a clean current editor',()=>{
  const f=trip22();action(f,'trip-nav:'+dst).click();
  assert.equal(f.loc.href,'trip/custom/index.html?id=T&owner=A'+(dst==='overview'?'':'&view='+dst));
 });
}
for(const screen of ['19','21','22','61']){
 test(screen+' • an inaccessible personal list must never populate the page from retained trip data',()=>{
  const f=mount('01',{tripList:{showTrips:false,phase:'unavailable'},summary:{nextTrip:'טיול T',todayActivities:666}});
  f.onRoute({screen,tripId:screen==='19'?'':'T'});
  assert.doesNotMatch(hText(f.doc.body),/טיול T|666/);
  assert.equal(!!f.doc.body.querySelector('form'),false);
  assert.equal(!!action(f,'מחיקת טיול'),false);
 });
}
test('21-01 • a verified offline cache opens with an encoded id and no account mutation when no session is available',()=>{
 const f=mount('01',{user:null,tripList:{phase:'offline',showTrips:true}});
 f.x.trips[0].id='T&?';f.onRoute({screen:'21',tripId:'T&?'});
 action(f,'פתיחת הטיול').click();
 assert.equal(f.loc.href,'trip/custom/index.html?id=T%26%3F&owner=A');
});
test('21-04 • a pending delete stays manually retryable but never opens the pending trip',async()=>{
 let count=0;const f=mount('01');f.win.TravelMateHomeOwner.remove=async()=>{count++;return true;};
 f.x.trips[0].deletePending=true;f.onRoute({screen:'21',tripId:'T'});
 const open=action(f,'פתיחת הטיול'),url=f.loc.href;open?.click();assert.equal(f.loc.href,url);
 action(f,'מחיקת טיול').click();await later();assert.equal(count,1);
});

test('01 • owner-specific rows with the same id retain display identity but cannot lend an action to each other',()=>{
 const f=mount('01',{trips:['A','B'].map(ownerId=>({id:'T',ownerId,name:'Trip '+ownerId,v121Active:true}))});
 const controls=f.doc.body.querySelectorAll('button').filter(b=>b.dataset.homeAction==='trip:T');
 assert.deepEqual(controls.map(b=>b.dataset.homeTripOwner),['A','B']);
 const start=f.loc.href;
 controls[1].click();assert.equal(f.loc.href,start);
 controls[0].click();assert.equal(f.loc.href,'trip/custom/index.html?id=T&owner=A');
});
test('21 • no transfer of a trip action to a replacement card when the original is detached',()=>{
 const f=home21({},{}),before=f.loc.href,opener=action(f,'פתיחת הטיול');
 f.onRoute({screen:'01',tripId:''});opener.click();assert.equal(f.loc.href,before);
});
test('21 • owner request 53 keeps both regular and destructive icons legible in dark mode',()=>{
 const css=require('node:fs').readFileSync('assets/v121-home-account.css','utf8');
 assert.match(css,/data-theme="dark"[^{}]*data-screen-id="21"[^{}]*:not\(:last-child\)>i\{[^}]*color:#c5e4ff/);
 assert.match(css,/data-theme="dark"[^{}]*data-screen-id="21"[^{}]*:last-child>i\{[^}]*color:#ffc4d0/);
});

for(const actionName of ['overview','places','plan'])test('22 • no-change save stays busy across refresh until admitted acknowledgement: '+actionName,async()=>{
 const f=trip22(),url=f.loc.href,gate=Promise.withResolvers(),calls=[];
 f.win.TravelMateHomeOwner.update=(id,fields,scope)=>{calls.push({id,fields,scope});return gate.promise;};
 f.form.emit('submit',{preventDefault(){}});
 assert.equal(calls.length,1);assert.equal(Object.keys(calls[0].fields).length,0);
 assert.notEqual(f.form.dataset.dirty,'true');assert.equal(f.form.getAttribute('aria-busy'),'true');
 f.refresh();
 action(f,'trip-nav:'+actionName).click();
 assert.equal(f.loc.href,url);assert.equal(f.doc.body.querySelector('form')===f.form,true);
 assert.equal(calls[0].scope.isCurrent(),true);
 f.form.emit('submit',{preventDefault(){}});assert.equal(calls.length,1);
 gate.resolve(true);await later();
 assert.deepEqual(f.routes,[['21','T']]);
});
test('22 • retirement wins over no-change retry when the visible account changes',async()=>{
 const f=trip22(),gate=Promise.withResolvers();
 f.win.TravelMateHomeOwner.update=()=>gate.promise;f.form.emit('submit',{preventDefault(){}});
 assert.equal(f.form.getAttribute('aria-busy'),'true');f.x.generation++;f.x.user={id:'B'};f.refresh();
 assert.equal(f.form.isConnected,false);gate.resolve(true);await later();assert.deepEqual(f.routes,[]);
});

test('20 → 21 • an archived pending deletion still reaches the owner confirmation, never the private summary',()=>{
 const f=mount('20');f.x.trips[0].deletePending=true;f.refresh();
 action(f,'archive:T').click();assert.deepEqual(f.routes,[['21','T']]);
 f.onRoute({screen:'21',tripId:'T'});
 assert.ok(action(f,'מחיקת טיול'));assert.equal(action(f,'פתיחת הטיול').disabled,true);
});
for(const phase of ['at open','during lookup','eligible'])test('19 → 56 • delete-pending trip: '+phase,async()=>{
 const f=mount('01'),gate=Promise.withResolvers();const before=f.loc.href;
 f.win.navigation={currentEntry:{key:'synthetic-home'}};
 f.win.TravelMateCloud={getSession:()=>gate.promise};
 if(phase==='at open')f.x.trips[0].deletePending=true;
 f.onRoute({screen:'19',tripId:''});action(f,'nav:56').click();
 const select=f.doc.body.querySelector('dialog').querySelector('select');
 if(phase==='at open'){
  assert.deepEqual(select.children.map(n=>n.value),['','U']);
  assert.equal(f.sessionStorage.size,0);return;
 }
 select.value='T';select.closest('form').emit('submit',{preventDefault(){}});
 if(phase==='during lookup')f.x.trips[0].deletePending=true;
 const payload=Buffer.from(JSON.stringify({sub:'A',session_id:'synthetic',exp:Date.now()/1000+60})).toString('base64url');
 gate.resolve({user:{id:'A'},access_token:'synthetic.'+payload+'.test'});await later();
 if(phase==='eligible'){
  assert.equal(f.sessionStorage.size,1);const search=new URL(f.loc.href).searchParams;
  assert.equal(search.get('view'),'places');assert.equal(search.get('id'),'T');
 }else{
  assert.equal(f.loc.href,before);assert.equal(f.sessionStorage.size,0);
  assert.match(hText(f.doc.body.querySelector('dialog')),/לא ניתן לאמת/);
 }
});

test('01 • the active card for a pending deletion opens only the manual confirmation path',()=>{
 const f=mount('01');f.x.trips[0].deletePending=true;f.refresh();
 const where=f.loc.href;action(f,'trip:T').click();
 assert.deepEqual(f.routes,[['21','T']]);assert.equal(f.loc.href,where);
});
test('22 • a blocked navigation tells the user in the visible editor and leaves other status messages intact',()=>{
 const f=trip22();f.form.dataset.dirty='true';
 action(f,'trip-nav:plan').click();const msg=f.doc.body.querySelector('.v121-notice');
 assert.ok(msg?.isConnected);assert.match(msg.textContent,/שמרו או בטלו/);assert.equal(msg.role,'status');
});

test('19 • Nearby feedback never overwrites the account date-edit cancellation announcement',async()=>{
 const f=trip22();f.x.generation++;f.x.user={id:'B'};f.x.trips=[];
 f.onRoute({screen:'19',tripId:''});await later();
 const retirement=f.doc.body.querySelector('[data-home-date-edit-cancelled]');
 const previous=retirement.textContent;assert.match(previous,/בוטלה/);
 action(f,'nav:56').click();assert.equal(retirement.textContent,previous);
 assert.match(hText(f.doc.body),/בחרו טיול פעיל/);
});

function authDoors(mode='login'){
 const f=mount('01',{user:null,trips:[],tripList:{showTrips:false,phase:'initial'}});
 const calls=[],notify={dispatch:0};
 const api=f.win.TravelMateHomeOwner;
 api.openAccount=(mode,admit)=>{
  const gate=Promise.withResolvers(),log={mode,admit,gate};calls.push(log);
  return gate.promise.then(()=>{log.visible=!admit||admit();});
 };
 const go=(screen,tripId='',options={})=>{f.routes.push([screen]);f.onRoute({screen,tripId,authMode:options.authMode??'signup'});};
 f.win.TravelMateHomeNavigation.navigate=go;
 f.onRoute({screen:mode==='login'?'23':'24',authMode:mode});
 return {...f,calls,notify};
}
for(const [source,target,actionName]of [['login','signup','הרשמה / שחזור'],['signup','login','חזרה להתחברות'],['recovery','login','חזרה להתחברות']]){
 test('23/24 • '+source+' → '+target+' requests once and retains only the current form after out-of-order load',async()=>{
  const f=authDoors(source);
  const change=action(f,actionName);assert.ok(change);
  change.click();assert.equal(f.calls.length,2);assert.equal(f.calls[0].mode,source);
  assert.equal(f.calls[1].mode,target);
  f.calls[1].gate.resolve();await later();f.calls[0].gate.resolve();await later();
  assert.equal(f.calls[0].visible,false);assert.equal(f.calls[1].visible,true);
  assert.equal(f.routes.length,1);
  change.click();assert.equal(f.calls.length,2);
 });
}
for(const change of ['account','generation','left']){
 test('23 • a late manual open is denied after '+change+' without a second prompt',async()=>{
  const f=authDoors();f.calls[0].gate.resolve();await later();
  action(f,'התחברות').click();
  if(change==='left')f.onRoute({screen:'19',tripId:''});
  if(change==='generation')f.x.generation++;
  if(change==='account')f.x.user={id:'B'};
  f.calls[1].gate.resolve();await later();
  assert.equal(f.calls[1].visible,false);assert.equal(f.routes.length,0);
 });
}
function modal23(){
 const vm=require('node:vm'),src=require('node:fs').readFileSync('assets/home.js','utf8');
 const start=src.indexOf('  async function openAccountModal('),end=src.indexOf('  accountOpenButtons.forEach',start);
 assert.ok(end>start&&start>0);
 const gates=[],actions=[];
 const backdrop={hidden:true,setAttribute(){}};
 const win={TravelMateSecurity:{resumeCaptcha:()=>actions.push('resume'),pauseCaptcha:()=>actions.push('pause')},
  TravelMateFeatures:{ensureAccount:()=>{const g=Promise.withResolvers();gates.push(g);return g.promise;}}};
 const env={window:win,accountBackdrop:backdrop,lastAccountOpenButton:null,document:{body:{classList:{add(){},remove(){}}}},
  accountPanel:{querySelector:()=>({focus:()=>actions.push('focus')})}};
 vm.runInNewContext(src.slice(start,end),env);
 return {env,actions,gates,backdrop};
}
test('23 • closing a pending account modal prevents late CAPTCHA activation and focus',async()=>{
 const f=modal23(),promise=f.env.openAccountModal();f.env.closeAccountModal();f.gates[0].resolve();await promise;
 assert.equal(f.backdrop.hidden,true);assert.deepEqual(f.actions,['pause']);
});
test('24 • competing opens resume CAPTCHA and move keyboard focus only once',async()=>{
 const f=modal23(),first=f.env.openAccountModal(),second=f.env.openAccountModal();
 f.gates[1].resolve();await second;f.gates[0].resolve();await first;
 assert.deepEqual(f.actions,['resume','focus']);assert.equal(f.backdrop.hidden,false);
});

async function resend23(t,scenario) {
 const vm=require('node:vm'),fs=require('node:fs');
 const p=require.resolve('../tm22/home-resend.test.cjs'),file=fs.readFileSync(p,'utf8');
 const cut=file.indexOf("for(const outcome of ['reject'");
 assert.ok(cut>0);
 // Retain a handle to the synthetic email field for a mid-request input event.
 const stop=file.indexOf('  return {button,msg,gate,actions,timeouts,resets,address};');assert.ok(stop>0&&stop<cut);
 const init=vm.runInNewContext(file.slice(0,stop)+"  return {button,msg,gate,actions,timeouts,resets,address,form:found.get('[data-cloud-auth-form]')};}\nhome",{require:require('node:module').createRequire(p),URL,URLSearchParams,setImmediate,setInterval,clearInterval});
 return init(t,scenario);
}
test('23 • a duplicate listener dispatch during a pending resend cannot reach the synthetic provider twice',async t=>{
 const h=await resend23(t,'success'),first=h.button.press();await h.gate.started;
 const replay=h.button.listeners.click[0]({currentTarget:h.button});await later();h.gate.resume();await Promise.all([first,replay]);
 assert.equal(h.actions.length,1);assert.equal(h.timeouts.filter(x=>x.ms===60000).length,1);
});

for(const outcome of ['success','error','reject'])test('23 • ignore a late '+outcome+' resend message after the address changes, retain the real throttle',async t=>{
 const h=await resend23(t,outcome),first=h.button.press();await h.gate.started;
 h.form.elements.email.value='later@example.invalid';
 for(const handler of h.form.listeners.input||[])handler({target:h.form.elements.email});
 h.msg.textContent='מידע לטופס המעודכן';
 h.gate.resume();await first;
 assert.equal(h.msg.textContent,'מידע לטופס המעודכן');
 assert.equal(h.actions.length,1);
 assert.equal(h.button.disabled,outcome==='success');
 assert.equal(h.timeouts.filter(x=>x.ms===60000).length,outcome==='success'?1:0);
});

test('24 • another account action keeps its status even if the email value stayed identical',async t=>{
 const h=await resend23(t,'success'),pending=h.button.press();await h.gate.started;
 h.msg.textContent='פעולה אחרת הושלמה';
 h.gate.resume();await pending;
 assert.equal(h.msg.textContent,'פעולה אחרת הושלמה');
 assert.equal(h.actions.length,1);assert.equal(h.button.disabled,true);
});
test('23 • a stale form rejection cannot surface over the current view',async()=>{
 const f=authDoors();
 f.onRoute({screen:'19',tripId:''});f.calls[0].gate.reject(Error('synthetic late response'));
 await later();assert.doesNotMatch(hText(f.doc.body),/לא ניתן לפתוח/);
});
test('24 • continuing a current recovery view opens recovery explicitly and a current rejection is announced once',async()=>{
 const f=authDoors('recovery');
 f.calls[0].gate.resolve();await later();action(f,'שחזור גישה').click();
 assert.equal(f.calls[1].mode,'recovery');f.calls[1].gate.reject(Error('synthetic current response'));await later();
 assert.equal(f.doc.body.querySelectorAll('p.v121-notice').length,1);
 assert.match(hText(f.doc.body),/לא ניתן לפתוח את טופס החשבון/);
});

for(const mode of ['login','signup','recovery'])test('23/24 • home refresh does not reopen '+mode+' after dismissal or steal focus',async()=>{
 const f=authDoors(mode);
 f.refresh();f.refresh('travelmate:home-auth');
 assert.equal(f.calls.length,1);
 f.calls[0].gate.resolve();await later();assert.equal(f.calls[0].visible,true);
 f.win.TravelMateHomeOwner.closeAccount();
 f.refresh();f.refresh('travelmate:home-auth');assert.equal(f.calls.length,1);
 action(f,mode==='login'?'התחברות':mode==='signup'?'הרשמה':'שחזור גישה').click();
 assert.equal(f.calls.length,2);f.calls[1].gate.resolve();await later();assert.equal(f.calls[1].visible,true);
 f.onRoute({screen:'19',tripId:''});f.onRoute({screen:'23',tripId:''});
 assert.equal(f.calls.length,3);
});
function pendingFeedback(mode,demo=false) {
 const vm=require('node:vm'),src=require('node:fs').readFileSync('assets/home.js','utf8');
 function part(a,b){const i=src.indexOf(a),j=src.indexOf(b,i);assert.ok(i>=0&&j>i,a);return src.slice(i,j);}
 const gate=Promise.withResolvers(),sent=[],timers=[],events={},fields={},focus=[];
 const control=k=>fields[k]??={disabled:false,addEventListener:(_,fn)=>{events[k]=fn;},setAttribute(){},removeAttribute(){}};
 const message={textContent:''},trigger=mode==='login'?'login':mode==='signup'?'[data-cloud-signup]':'[data-cloud-forgot]';
 const authForm={elements:{email:{value:'example@example.invalid',reportValidity:()=>true},password:{value:'synthetic-only',focus:()=>focus.push('pw')}},
  reportValidity:()=>true,querySelector:control,addEventListener:(_,fn)=>{events.login=fn;}};
 function send(){sent.push(mode);return gate.promise;}
 const cloud={authRedirectUrl:()=>'',signIn:send,signUp:send,resetPassword:send};
 const env={authForm,message,accountPanel:{querySelector:control},accountBackdrop:{hidden:false},sessionGeneration:1,
  window:{TravelMateWave60PreviewEnabled:demo,location:{search:'?screen='+(mode==='login'?'23':'24')},TravelMateCloud:cloud},URLSearchParams,
  v121AuthMode:mode,cloud,authMessage:()=> 'synthetic provider error',console:{error(){}},
  setTimeout:(fn,ms)=>timers.push({fn,ms}),setMessage:text=>{message.textContent=text;}};
 vm.runInNewContext(part('  function focusInvalidSignIn(','  function clearPendingAvatar(')+
  part("  accountPanel.querySelector('[data-cloud-signup]').addEventListener","  accountPanel.querySelector('[data-cloud-resend]').addEventListener"),env);
 return {env,gate,send:()=>events[trigger]({preventDefault(){},currentTarget:control(trigger)}),message,sent,timers,focus};
}
for(const mode of ['login','signup','recovery']){
 test('23/24 • '+mode+' cannot submit while in demonstration mode',async()=>{
  const h=pendingFeedback(mode,true);h.gate.resolve({data:{}});await h.send();assert.deepEqual(h.sent,[]);assert.match(h.message.textContent,/לא נשלחו/);
 });
 for (const result of ['reply','reject','current'])test('23/24 • '+mode+' feedback after '+result+' stays with its own view',async()=>{
  const h=pendingFeedback(mode),p=h.send();assert.deepEqual(h.sent,[mode]);
  if(result!=='current'){
   h.env.v121AuthMode=mode==='signup'?'recovery':'signup';
   h.message.textContent='הטופס החדש';
  }
  const error={code:'invalid_credentials'};
  if(result==='reject')h.gate.reject(error);else h.gate.resolve(mode==='login'?{error}:{data:{user:{identities:[{}]}}});
  await p;
  if(result!=='current'){assert.equal(h.message.textContent,'הטופס החדש');assert.deepEqual(h.focus,[]);}
  else assert.match(h.message.textContent,mode==='login'?/synthetic provider error/:mode==='signup'?/בקשת ההרשמה התקבלה/:/קישור לאיפוס הסיסמה נשלח/);
  assert.equal(h.timers.filter(t=>t.ms===60000).length,Number(mode==='recovery'&&result!=='reject'));
 });
}

function dashboard19(customize=()=>{}){
 const vm=require('node:vm'),fs=require('node:fs');
 const src=fs.readFileSync('assets/home.js','utf8');
 const slice=(start,end)=>{const i=src.indexOf(start),j=src.indexOf(end,i+start.length);
  assert.ok(i>=0&&j>i,start);return src.slice(i,j);};
 const trips=[
  {ownerId:'A',id:'now',name:'ירושלים',start:'2028-02-28',end:'2028-02-29',activities:[
   {id:'x',date:'2028-02-29',ownerId:'A',tripId:'now'},
   {id:'y',date:'2028-02-29',done:true},
   {id:'z',date:'2028-02-28'}]},
  {ownerId:'A',id:'next',name:'אילת',start:'2028-03-02',end:'2028-03-04'},
  {ownerId:'A',id:'later',name:'טוקיו',start:'2028-04-02',end:'2028-04-04'},
  {ownerId:'B',id:'other',name:'פרטי',start:'2028-03-01',end:'2028-03-03'}
 ];
 customize(trips);
 let time=Date.parse('2028-02-29T12:00:00+02:00');
 const provider={currentUserId:()=> 'A',currentIdentityGeneration:()=>5};
 const env={window:{dispatchEvent(){}},CustomEvent:class{},Date:class extends Date {
    constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}},
  cloud:provider,currentSession:{user:{id:'A'}},renderedTrips:new Map(trips.map((x,i)=>[i,x])),
  tripListPresentation:()=>({showTrips:true,phase:'confirmed'}),sessionGeneration:1,storageUnavailable:false};
 vm.runInNewContext(fs.readFileSync('assets/user-profile.js','utf8'),env);
 vm.runInNewContext(slice('  function todayValue()', '  function readStaticActivity(')+
   slice('  function homeDateTime(', '  var closeTripDateEditor')+slice('  function adaptiveHomeContext(', '  function renderAdaptiveHome(')+
   'this.api={'+slice('    snapshot: function () {\n      var user=cloud', '    openAccount: function(mode,admit)')+'}',env);
 return {summary:()=>structuredClone(env.api.snapshot().summary),env,advance(){time=Date.parse('2028-03-01T00:00:01+02:00');}};
}
test('19 • concurrent current and upcoming trips populate each existing statistic independently in local time',()=>{
 const h=dashboard19();
 assert.deepEqual(h.summary(),{todayActivities:2,nextTrip:'אילת'});
 h.advance();assert.deepEqual(h.summary(),{todayActivities:'—',nextTrip:'אילת'});
});
for(const [key,change] of Object.entries({
 removed:row=>row.deletedAt=1, pending:row=>row.deletePending=true, archive:row=>row.isActive=false,
 invalid:row=>row.start='2028-02-30',otherOwner:row=>row.ownerId='B'
}))test('19 • upcoming selection skips '+key+' trip',()=>{
 const h=dashboard19(trips=>{trips[0].isActive=false;change(trips[1]);});
 assert.equal(h.summary().nextTrip,'טוקיו');
});
for(const [key,patch]of Object.entries({
 deleted:{deleted:true},retired:{deleted_at:'2028-02-29'},owner:{ownerId:'B'},wrongTrip:{tripId:'other'},
 malformed:{ownerId:['A']},pending:{deletePending:true}
}))test('19 • today counter ignores '+key+' activity and counts completed entries once',()=>{
 const h=dashboard19(trips=>Object.assign(trips[0].activities[0],patch));assert.equal(h.summary().todayActivities,1);
});
test('19 • unavailable list must never return stale stats through HomeOwner',()=>{
 const h=dashboard19();h.env.tripListPresentation=()=>({showTrips:false,phase:'unavailable'});
 assert.deepEqual(h.summary(),{todayActivities:'—',nextTrip:'—'});
});
test('19 • existing cards show separate labels and refresh both values on return without stealing focus',()=>{
 const f=mount('19',{summary:{nextTrip:'אילת',todayActivities:2}});
 const readValues=()=>f.doc.body.querySelector('.v121-home-stats').querySelectorAll('strong').map(n=>n.textContent);
 assert.deepEqual(readValues(),['אילת','2']);
 assert.deepEqual(f.doc.body.querySelector('.v121-home-stats').querySelectorAll('small').map(n=>n.textContent),['הטיול הקרוב','פעילויות היום']);
 const control=action(f,'nav:01');control.focus();f.x.summary={nextTrip:'טוקיו',todayActivities:0};f.refresh('pageshow');
 assert.deepEqual(readValues(),['טוקיו','0']);assert.equal(f.doc.activeElement===control,true);
 f.x.tripList.showTrips=false;f.refresh('focus');assert.deepEqual(readValues(),['—','—']);
});

test('19 • the existing greeting tick refreshes an open dashboard only when the local date changes',()=>{
 const f=mount('19',{summary:{nextTrip:'אילת',todayActivities:2}});
 const fs=require('node:fs'),vm=require('node:vm'),src=fs.readFileSync('assets/home.js','utf8');
 const ticks=[],events=[];
 let local='2028-02-29';const scope={window:f.win,document:f.doc,localDateString:()=>local,
  setInterval:(fn,ms)=>ticks.push({fn,ms}),currentSession:{user:{id:'A'}},
  personalizedUser:()=>({greeting:'ערב טוב'}), CustomEvent:class{constructor(type,{detail}){this.type=type;this.detail=detail;}}
 };
 f.doc.addEventListener=()=>{};f.win.addEventListener('travelmate:home-rendered',evt=>events.push(evt.detail));
 vm.runInNewContext(src.slice(src.indexOf('  function refreshLocalGreeting()'),src.indexOf('  setInterval(refreshLocalGreeting,60000);')+41),scope);
 assert.equal(ticks.length,1);assert.equal(ticks[0].ms,60000);
 const nav=action(f,'nav:01');nav.focus();ticks[0].fn();
 const initialEvents=events.length;ticks[0].fn();assert.equal(events.length,initialEvents);
 local='2028-03-01';f.x.summary={nextTrip:'אילת',todayActivities:0};
 ticks[0].fn();
 assert.equal(f.doc.body.querySelector('.v121-home-todayActivities').textContent,'0');
 assert.equal(f.doc.activeElement===nav,true);assert.equal(events.length,initialEvents+1);
 ticks[0].fn();assert.equal(events.length,initialEvents+1);
});

for (const patch of [{deletePending:true},{deletedAt:1}]) test('19 • unrelated retired trip cannot blank an eligible summary • '+Object.keys(patch)[0],()=>{
 const h=dashboard19(trips=>Object.assign(trips[1],patch));
 h.env.dateState=()=>({active:true});
 const f=mount('19',structuredClone(h.env.api.snapshot()));
 const read=()=>f.doc.body.querySelector('.v121-home-stats').querySelectorAll('strong').map(n=>n.textContent);
 assert.deepEqual(read(),['טוקיו','2']);
});

for (const [name,patch,expected] of [
 ['shorter live duration',{days:1},'—'],['unknown duration',{days:0},'—'],
 ['reduced owner projection',{activities:undefined},'—'],['incomplete activities',{activities:{}},'—'],
 ['confirmed empty',{activities:[]},0],['matching duration',{days:'2'},2]
])test('19 • current trip • '+name,()=>{
 const h=dashboard19(trips=>Object.assign(trips[0],patch));
 assert.deepEqual(h.summary(),{todayActivities:expected,nextTrip:'אילת'});
});
for(const key of ['nav:01','להמשיך לטיולים שלי'])test('19 • live trip list refresh preserves the active dashboard action • '+key,()=>{
 const f=mount('19');action(f,key).focus();f.refresh();assert.equal(f.doc.activeElement===action(f,key),true);
 f.x.generation++;f.refresh();assert.equal(f.doc.activeElement===action(f,key),false);
});
test('19 • do not show cached statistics after switching owner, even with clean rows',()=>{
 const f=mount('19',{summaryOwner:'B',summary:{nextTrip:'חסוי',todayActivities:7}});
 assert.deepEqual(f.doc.body.querySelector('.v121-home-stats').querySelectorAll('strong').map(n=>n.textContent),['—','—']);
});

function cards06(kind='attention',href='#plan'){
 const f=mount('06'),{win,doc,loc}=f, listeners={}, calls=[];
 loc.href='https://synthetic.invalid/trip/custom/index.html?id=T&owner=A#overview';
 Object.assign(doc.body.dataset,{screenId:'06',tripView:'overview'});
 const html=fs17.readFileSync('trip/custom/index.html','utf8');
 const type='data-overview-'+kind;
 assert.ok(html.includes(type+'>'));
 const card=doc.createElement('article'),body=doc.createElement('div'),control=doc.createElement(kind==='next'?'button':'a');
 card.dataset['overview'+kind[0].toUpperCase()+kind.slice(1)]='';
 if(kind==='attention')control.dataset.overviewAttentionLink='';
 if(kind==='next')control.dataset.next25Open='';
 else control.setAttribute('href',href);
 card.append(body,control);doc.body.append(card);
 const find=card.querySelector.bind(card);
 card.querySelector=s=>s===':scope > a'?card.children.find(x=>x.tagName==='a'):find(s);
 const many=doc.querySelectorAll;
 doc.querySelectorAll=s=>s.startsWith('[data-overview-budget] > a')?(kind==='budget'?[control]:[]):many(s);
 doc.addEventListener=(type,fn,capture)=>{(listeners[type]??=[]).push({fn,capture:capture===true})};
 Object.assign(win,{TravelMateHistory:{navigate(key){calls.push(key)}},TravelMateActivityPresentation:{},
  TravelMatePlaces40:{isAvailable:()=>true},TravelMateBudget40:{isAvailable:()=>true}});
 const source=fs17.readFileSync('assets/v121-overview-06.js','utf8');
 vm17.runInNewContext(source,{window:win,location:loc,document:doc,history:{state:null},URL,console,
   getComputedStyle:()=>({visibility:'visible'}),MutationObserver:class{observe(){}disconnect(){}}});
 function click(target=body,detail={}){
   const e={button:0,target,...detail,preventDefault(){this.defaultPrevented=true},stopImmediatePropagation(){this.stop=true}};
   for(const {fn}of [...listeners.click].sort((a,b)=>Number(b.capture)-Number(a.capture))){
     fn(e);if(e.stop)break;
   }
   if(!e.defaultPrevented && target===control)calls.push(kind==='next'?'25':control.getAttribute('href'));
 }
 control.click=()=>click(control);
 return Object.assign(f,{card,control,body,click,calls,recheck(){
   for (const {fn}of listeners['travelmate:wave20-ready']) fn({});
 }});
}
for(const [kind,href,expected] of [['attention','#places','#places'],['attention','#budget','#budget'],
 ['attention','#plan','#plan'],['budget','#budget','#budget'],['next','#plan','plan']])
 test('06 • primary card action and native control remain distinct • '+kind+' '+href,()=>{
  const f=cards06(kind,href);f.click();assert.deepEqual(f.calls,[expected]);
  f.click(f.control,{detail:0});assert.deepEqual(f.calls,[expected,kind==='next'?'25':expected]);
 });
for(const [name,modify]of Object.entries({
  'ctrl':(f,e)=>e.ctrlKey=true,'prevented':(f,e)=>e.defaultPrevented=true,
  'middle':(f,e)=>e.button=1,'sleep':f=>f.refresh('pagehide'),'other view':f=>f.doc.body.dataset.tripView='budget',
  'hidden':f=>f.card.hidden=true,'hidden parent':f=>f.doc.body.inert=true,
  'detached':f=>f.card.remove(),'changed trip':f=>f.control.setAttribute('href','?id=X&owner=A#places'),
  'duplicate id':f=>f.control.setAttribute('href','?id=T&owner=A&id=X#budget'),
  'destination retired':f=>f.win.TravelMateActivityPresentation=null
}))test('06 • attention card must ignore '+name,()=>{
 const f=cards06(),e={};modify(f,e);f.click(f.body,e);assert.deepEqual(f.calls,[]);
});
for (const kind of ['attention','budget'])for (const [name,alter] of Object.entries({
 'external':f=>f.control.setAttribute('href','https://other.invalid/#budget'),
 'cross-owner':f=>f.control.setAttribute('href','?owner=C&id=T#budget'),
 'lost admission':f=>f.win.TravelMateBudget40.isAvailable=()=>false
}))test('06 • revalidate native '+kind+' arrow on '+name,()=>{
 const f=cards06(kind,'#budget');alter(f);f.click(f.control);assert.deepEqual(f.calls,[]);
});

for (const interrupted of [false,true])test('06 • respect independent disabled budget links through admission refresh '+interrupted,()=>{
 const f=cards06('budget','#budget');f.control.setAttribute('aria-disabled','true');
 f.control.setAttribute('title','ללא גישה זמנית');
 if(interrupted){f.win.TravelMateBudget40.isAvailable=()=>false;f.recheck();f.win.TravelMateBudget40.isAvailable=()=>true;}
 f.recheck();f.click();assert.deepEqual(f.calls,[]);assert.equal(f.control.getAttribute('title'),'ללא גישה זמנית');
});
test('06 • return the budget link after a transient availability loss',()=>{
 const f=cards06('budget','#budget');f.win.TravelMateBudget40.isAvailable=()=>false;
 f.recheck();f.click();assert.deepEqual(f.calls,[]);
 f.win.TravelMateBudget40.isAvailable=()=>true;f.recheck();f.click();assert.deepEqual(f.calls,['#budget']);
});
test('06 • narrow RTL overview leaves room for the label and thumbnail next to the touch action',()=>{
 const css=fs17.readFileSync('assets/v121-overview-06.css','utf8');
 const rules=css.split('\n').filter(x=>x.includes('[data-overview-next]') && x.includes('[data-overview-lodging]'));
 const columns=rules.findLast(x=>x.includes('grid-template-columns:'));
 assert.ok(columns.includes('minmax(0,1fr)')&&columns.includes('min(38%,70px)'),columns);
 assert.ok(rules.some(rule=>rule.includes('>img{')&&rule.includes('max-width:100%')));
 assert.ok(css.split('\n').some(x=>x.includes('.overview-status-card')&&x.includes('overflow-wrap:anywhere')));
 assert.ok(css.split('\n').some(x=>x.includes('.overview-status-card')&&x.includes('focus-visible')&&x.includes('outline-offset:-')));
 assert.ok(css.split('\n').some(x=>x.includes('.overview-status-card > button')&&x.includes('44px')));
});

function viewFromCard(f){
 const source=fs17.readFileSync('assets/trip-redesign.js','utf8');
 const i=source.indexOf('  function viewFromLink('),j=source.indexOf('  // Feature shortcuts',i);
 assert.ok(i>0 && j>i);
 const window={location:new URL(f.loc.href)};
 return vm17.runInNewContext(source.slice(i,j)+'\nviewFromLink(link)',{
  window,URL,link:{href:new URL(f.calls[0],f.loc.href).href}
 });
}
for(const view of ['places','plan','budget'])for(const native of [true,false])
 test('06 • the installed router opens '+view+' from a refreshed attention link under ?view=overview • native='+native,()=>{
  const f=cards06();
  f.loc.href='https://synthetic.invalid/trip/custom/index.html?id=T&owner=A&view=overview';
  f.control.setAttribute('href','#'+view);
  f.click(native?f.control:f.body);
  assert.equal(f.calls.length,1);assert.equal(viewFromCard(f),view);
  const target=new URL(f.calls[0],f.loc.href);assert.equal(target.searchParams.get('id'),'T');assert.equal(target.searchParams.get('owner'),'A');
 });
for(const conflict of ['?id=T&owner=A&view=places#budget','?id=T&owner=A&view=budget&view=plan'])
 test('06 • the effective router must never see contradictory destinations '+conflict,()=>{
  const f=cards06('budget','#budget');f.control.setAttribute('href',conflict);f.click();f.click(f.control);assert.deepEqual(f.calls,[]);
 });

function profileSave(mode='account'){
 const fs=require('node:fs'),vm=require('node:vm'),source=fs.readFileSync('assets/profile-wizard.js','utf8');
 const controls={},timers=new Map(),events=[],calls=[],ui={};
 const node=selector=>controls[selector]??={value:selector==='[name="displayName"]'?'Changed':'',disabled:false,
  focus(){env.document.activeElement=this;},closest(){return {hidden:false};},classList:{toggle(){}},
  setAttribute(k,v){this[k]=v;},insertBefore(){},replaceChildren(){}};
 const save=node('[data-profile-save]'),close=node('[data-profile-wizard-close]'),name=node('[name="displayName"]');
 const modal={hidden:false,dataset:{},querySelector:node,querySelectorAll:s=>s.startsWith('button:not(')?[save,name]:[],
   contains:x=>Object.values(controls).includes(x)};
 let account='A',generation=1,reply='ok',uid=0;
 async function write(kind){
  calls.push(kind);
  if(ui.wait)await ui.wait;
  if(reply==='reject')throw Error('OFFLINE');
  return {data:{user:{id:'A',name:'Changed'}}};
 }
 const cloud={getSession:async()=>({user:{id:account},access_token:'synthetic.FIXTURE.local'}),
  currentUserId:()=>account,currentIdentityGeneration:()=>generation,
  updateProfileForOwner:()=>write('profile'),updatePreferencesForOwner:()=>write('preferences'),uploadAvatar:()=>write('photo')};
 const env={navigator:{onLine:true},window:{TravelMateCloud:cloud,TravelMateUserProfile:{
  fromUser:()=>({preferences:{profile2:{}},name:'Previous'}),normalizeTraveler:x=>x},
  dispatchEvent(e){events.push(e);ui.notify?.();}},document:{activeElement:save,body:{style:{}},querySelector(){return null;}},
  CustomEvent:class{constructor(type,init){Object.assign(this,init,{type});}},
  atob:()=>JSON.stringify({sub:'A',session_id:'unit',exp:4102444800}),
  setTimeout(fn,delay){timers.set(++uid,{fn,delay});return uid;},clearTimeout:id=>timers.delete(id)};
 const cut=source.indexOf('window.TravelMateProfileWizard=Object.freeze');assert.ok(cut>0);
 vm.runInNewContext(source.slice('(function(){'.length,cut),env);
 Object.assign(env,{modal,ownerId:'A',step:3,wizardMode:mode,wizardGeneration:7,user:{id:'A'},
  nativeEdit:mode==='account'?{account:'A',generation:7,identityGeneration:1,cloud,current:()=>!ui.retired,lineage:'unit'}:null,
  collectPreferences:()=>({profile2:{}}),syncPhotoActions(){},resetFiles(){},fileFromBlob:()=>({type:'image/png'}),
  profileImageKind:'photo',profilePhotoBlob:mode==='full'?{}:null});
 return {env,ui,modal,close,save,name,timers,calls,events,submit:()=>env.saveProfileSafely({preventDefault(){}}),
  switchUser(){account='B';generation++;},restart(){generation++;},reject(){reply='reject';},recover(){reply='ok';}};
}
for(const mode of ['account','interests','full']){
 const expected=mode==='account'?['profile']:mode==='interests'?['preferences']:['photo','profile'];
 test('D5 • '+mode+' acknowledges once and stays non-editable until the success message closes',async()=>{
  const h=await openedProfile(mode);await h.submit();
  assert.deepEqual(h.calls,expected);assert.equal(h.timers.size,1);
  h.env.updateOnlineState();
  await h.submit();
  assert.deepEqual(h.calls,expected);assert.equal(h.timers.size,1);
  assert.equal(h.name.disabled,true);assert.equal(h.save.disabled,true);
  assert.equal(h.save['aria-busy'],'false');assert.equal(h.close.disabled,false);
  const timer=[...h.timers.values()][0];assert.equal(timer.delay,450);timer.fn();assert.equal(h.modal.hidden,true);
 });
 test('D5 • '+mode+' failed save retains edits and only a manual retry writes again',async()=>{
  const h=await openedProfile(mode);h.reject();await h.submit();
  assert.equal(h.name.value,'Changed');assert.equal(h.save.disabled,false);assert.equal(h.timers.size,0);
  assert.equal(h.close.disabled,false);assert.equal(h.modal.hidden,false);
  h.recover();await h.submit();assert.deepEqual(h.calls,[expected[0],...expected]);
 });
 test('D5 • '+mode+' while one save is in progress and during the receipt, the close action follows its own scope',async()=>{
  const h=await openedProfile(mode);let release;
  h.ui.wait=new Promise(r=>{release=r;});const saving=h.submit();await later();
  assert.equal(h.close.disabled,mode!=='account');await h.submit();assert.deepEqual(h.calls,[expected[0]]);
  release();await saving;assert.equal(h.close.disabled,false);assert.deepEqual(h.calls,expected);
  const old=[...h.timers.values()][0];h.env.closeWizard();assert.equal(h.modal.hidden,true);assert.equal(h.timers.size,0);
  h.modal.hidden=false;old.fn();assert.equal(h.modal.hidden,false);
 });
}

for(const mode of ['account','interests','full']){
 test('D5 • '+mode+' success remains truthful when connectivity changes during the 450 ms display',async()=>{
  const h=await openedProfile(mode);await h.submit();const status=h.env.el('[data-profile-wizard-status]');
  const receipt=status.textContent;
  assert.match(receipt,/נשמר/);h.env.navigator.onLine=false;h.env.updateOnlineState();
  assert.equal(status.textContent,receipt);assert.equal(h.save.disabled,true);
 });
 test('D5 • '+mode+' a synchronous profile listener retiring the editor cannot change or close its successor',async()=>{
  const h=await openedProfile(mode);h.ui.notify=()=>{
   h.env.closeWizard(true,false);h.modal.hidden=false;h.env.wizardGeneration++;h.env.busy=true;h.env.saving=true;
   h.env.setStatus('new scope');
  };
  await h.submit();assert.deepEqual(h.calls,[mode==='account'?'profile':mode==='full'?'photo':'preferences']);
  assert.equal(h.env.el('[data-profile-wizard-status]').textContent,'new scope');
  assert.equal(h.timers.size,0);assert.equal(h.env.saving,true);assert.equal(h.env.busy,true);
 });
 test('D5 • '+mode+' a changed generation cannot publish the provider reply to the new session',async()=>{
  const h=await openedProfile(mode);let resume;
  h.ui.wait=new Promise(resolve=>{resume=resolve;});const saving=h.submit();await later();
  h.restart();resume();await saving;
  assert.deepEqual(h.events,[]);assert.equal(h.timers.size,0);assert.equal(h.calls.length,1);
 });
}

async function openedProfile(mode,prepare){
 const h=profileSave(mode),env=h.env;
 Object.assign(env,{setStep(k){env.step=k;},renderPreferences(){},showExistingPhoto(){}});
 env.document.body.children=[];h.modal.hidden=true;
 if(prepare)prepare(h);
 await env.openWizard(null,mode,env.nativeEdit);
 if(!prepare)assert.equal(h.modal.hidden,false);
 env.step=3;h.name.value='Changed';return h;
}
for(const mode of ['interests','full','account']){
 test('D5 • '+mode+' generation replaced between opening and submission cannot write',async()=>{
  const h=await openedProfile(mode);h.restart();await h.submit();
  assert.deepEqual(h.calls,[]);assert.deepEqual(h.events,[]);assert.equal(h.timers.size,0);
 });
 test('D5 • '+mode+' generation changes before the opening read comes back',async()=>{
  const h=await openedProfile(mode,h=>{
   const api=h.env.window.TravelMateCloud,get=api.getSession;
   api.getSession=async()=>{const result=await get();h.restart();return result;};
  });
  assert.ok(h.modal.hidden || (!h.env.ownerId && h.save.disabled));
  assert.deepEqual(h.calls,[]);
 });
}

for(const mode of ['interests','full','account'])for(const change of ['lineage','cloud','account']){
 test('D5 • '+mode+' different '+change+' cannot inherit the open editors draft',async()=>{
  const h=await openedProfile(mode);
  if(change==='lineage')h.env.atob=()=>JSON.stringify({sub:'A',session_id:'other',exp:4102444800});
  if(change==='cloud')h.env.window.TravelMateCloud={...h.env.window.TravelMateCloud};
  if(change==='account')h.switchUser();
  await h.submit();
  assert.equal(h.calls.length,0);assert.deepEqual(h.events,[]);assert.equal(h.timers.size,0);
 });
}
test('D5 • closing after an acknowledged photo cannot let a replaced session receive the profile mutation',async()=>{
 const h=await openedProfile('full');
 h.ui.notify=()=>{h.env.atob=()=>JSON.stringify({sub:'A',session_id:'other',exp:4102444800});};
 await h.submit();assert.deepEqual(h.calls,['photo']);assert.equal(h.events.length,1);assert.equal(h.timers.size,0);
});

test('Z1 adaptive Home and personal summary both skip impossible days and deletion-pending rows',()=>{
  const h=dashboard19();
  const bad={ownerId:'A',name:'hidden',id:'bad',start:'2028-02-30',end:'2028-03-05'};
  const deleted={ownerId:'A',name:'removed',id:'pending',deletePending:true,start:'2028-02-29',end:'2028-03-04'};
  const valid={ownerId:'A',name:'good',id:'ok',start:'2028-03-02',end:'2028-03-04'};
  const rows=[bad,deleted,valid];
  const summary=()=>h.env.adaptiveHomeContext(rows,new h.env.Date());
  assert.equal(summary().trip.id,'ok');
  assert.equal(summary().type,'upcoming');
  h.env.renderedTrips=new Map(rows.map(x=>[x.id,x]));
  assert.equal(h.summary().nextTrip,valid.name);
});


function appearanceFixture(screen,accent='blue') {
 const state = {theme:'light', accent, fail:false};
 const f = profile17(screen, ({win,doc}) => {
  doc.documentElement ||= doc.createElement('html');
  doc.documentElement.dataset.theme = state.theme;
  win.TravelMateUserProfile.preferenceOptions = {pace: []};
  const sync = (kind, value) => {
   state[kind] = value;
   if (kind === 'theme') doc.documentElement.dataset.theme = value;
   win.dispatchEvent({type:'travelmate:' + kind + '-change'});
  };
  state.sync = sync;
  win.TravelMateTheme = {
   accents:{ocean:{label:'אוקיינוס',primary:'#147D92'},emerald:{label:'אמרלד',primary:'#176B52'}},
   getPreference: () => state.theme, getAccent: () => state.accent,
   set: value => { if (state.fail) throw Error('theme owner unavailable'); sync('theme', value); return {value, persisted:true}; },
   setAccent: value => { if (state.fail) throw Error('accent owner unavailable'); sync('accent', value); return {value, persisted:true}; }
  };
 });
 return {f,state};
}

test('18 • device accent and theme changes update controls and preserve their focus', () => {
 const {f,state} = appearanceFixture('18');
 f.cmd('mode-light').focus();
 state.sync('theme', 'dark');
 state.sync('accent', 'green');
 assert.equal(f.cmd('mode-dark').getAttribute('aria-pressed'), 'true');
 assert.equal(f.cmd('mode-light').getAttribute('aria-pressed'), 'false');
 assert.equal(f.cmd('accent-green').getAttribute('aria-pressed'), 'true');
 assert.equal(f.doc.querySelector('.pf40').dataset.renderTheme, 'dark');
 assert.equal(f.doc.activeElement, f.cmd('mode-light'));
});
test('39 • a failed appearance request keeps the actual choice and announces the failure', () => {
 const {f,state} = appearanceFixture('39');
 state.fail = true;
 f.cmd('color-green').click();
 assert.equal(f.cmd('color-blue').getAttribute('aria-pressed'), 'true');
 assert.equal(f.cmd('color-green').getAttribute('aria-pressed'), 'false');
 assert.equal(f.doc.querySelector('.pf40').dataset.actionState, 'LOCAL_NOT_APPLIED');
 assert.equal(f.doc.activeElement, f.cmd('color-green'));
});
test('36 • external appearance changes leave the account editor nodes in place', () => {
 const {f,state} = appearanceFixture('36');
 const entry = f.cmd('edit-account-profile');
 entry.focus();
 state.sync('theme', 'dark');
 state.sync('accent', 'green');
 assert.equal(f.cmd('edit-account-profile'), entry);
 assert.equal(f.doc.activeElement, entry);
 assert.equal(f.doc.querySelector('.pf40').dataset.renderTheme, 'dark');
 assert.equal(f.doc.querySelector('.pf40').dataset.previewAccent, 'green');
});

test('18 • theme and accent events preserve a focused checkbox and the scroll position', () => {
 const {f,state} = appearanceFixture('18');
 const root = f.doc.querySelector('.pf40');
 const toggle = root.querySelectorAll('input').find(item => item.dataset.pf40Field === 'continuousVoice');
 toggle.focus();
 root.scrollTop = 143;
 state.sync('theme', 'dark');
 state.sync('accent', 'green');
 assert.equal(f.doc.activeElement, toggle);
 assert.equal(root.scrollTop, 143);
 assert.ok(toggle.isConnected);
 const external = f.doc.createElement('button');
 f.doc.body.append(external);
 external.focus();
 state.sync('theme', 'light');
 assert.equal(f.doc.activeElement, external);
});

test('18 → 39 | device accent remains truthful without extending the reference palette',()=>{
 const {f,state}=appearanceFixture('18','ocean');
 const label=()=>f.doc.querySelector('[data-pf40-accent-summary]').textContent;
 assert.match(label(),/אוקיינוס/);
 assert.equal(f.cmd('accent-blue').getAttribute('aria-pressed'),'false');
 f.cmd('accent-green').click();
 assert.equal(state.accent,'green');
 f.cmd('appearance').click();
 const restore=f.cmd('restore-device-accent');
 assert.equal(restore.hidden,false);
 state.fail=true;restore.click();
 assert.equal(state.accent,'green');
 assert.equal(restore.hidden,false);
 state.fail=false;restore.click();
 assert.equal(state.accent,'ocean');
 assert.equal(restore.hidden,true);
 assert.match(f.doc.querySelector('[data-pf40-accent-heading]').textContent,/אוקיינוס/);
});
test('39 | an external change retires the previous device color and a stale control cannot apply it',()=>{
 const {f,state}=appearanceFixture('39','emerald');
 const restore=f.cmd('restore-device-accent');
 assert.ok(restore.hidden);
 f.cmd('color-green').click();f.cmd('color-blue').click();
 assert.equal(restore.hidden,false);
 state.sync('accent','pink');
 assert.equal(restore.hidden,true);
 restore.click(); assert.equal(state.accent,'pink');
 assert.equal(f.cmd('color-pink').getAttribute('aria-pressed'),'true');
});
