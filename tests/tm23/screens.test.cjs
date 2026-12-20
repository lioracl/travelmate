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
