'use strict';
// Node DOM double: action/state evidence only. CSS contracts are STATIC_ONLY.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const sourceRoot=process.env.P05_SOURCE_ROOT||path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(sourceRoot,'assets',f),'utf8');
function fixture(file){
 let document;
 function events(o){const e={};o.addEventListener=(k,f,opt)=>{(e[k]??=[]).push(f);opt?.signal?.addEventListener('abort',()=>o.removeEventListener(k,f));};o.removeEventListener=(k,f)=>{e[k]=(e[k]||[]).filter(v=>v!==f);};o.dispatchEvent=x=>{for(const f of [...(e[x.type]||[])])f(x);};return o;}
 const dk=s=>s.slice(5).replace(/-([a-z])/g,(_,c)=>c.toUpperCase());
 class Node{
  constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this.parentNode=null;this.dataset={};this.attrs={};this.className='';this._text='';this.style={setProperty(k,v){this[k]=v;},getPropertyValue(k){return this[k]||'';}};events(this);this.classList={add:(...v)=>{this.className+=' '+v.join(' ');}};}
  set textContent(v){this._text=String(v);this.replaceChildren();}get textContent(){return this._text+this.children.map(n=>n.textContent).join(' ');}
  get elements(){return this.tagName==='FORM'?Object.fromEntries(this.querySelectorAll('input,select,textarea').filter(n=>n.name).map(n=>[n.name,n])):undefined;}
  get firstChild(){return this.children[0]||null;}get nextSibling(){return this.parentNode?.children[this.parentNode.children.indexOf(this)+1]||null;}
  append(...nodes){for(const n of nodes){n.remove();n.parentNode=this;this.children.push(n);}}appendChild(n){this.append(n);return n;}
  prepend(...nodes){for(const n of nodes.reverse()){n.remove();n.parentNode=this;this.children.unshift(n);}}
  remove(){if(this.parentNode){const a=this.parentNode.children;a.splice(a.indexOf(this),1);this.parentNode=null;}}
  replaceChildren(...nodes){for(const n of this.children)n.parentNode=null;this.children=[];this.append(...nodes);}
  insertBefore(n,next){n.remove();n.parentNode=this;const i=this.children.indexOf(next);if(i<0)this.children.push(n);else this.children.splice(i,0,n);}
  replaceWith(n){const p=this.parentNode;p.insertBefore(n,this);this.remove();}
  setAttribute(k,v){this.attrs[k]=String(v);if(k.startsWith('data-'))this.dataset[dk(k)]=String(v);}
  getAttribute(k){return k.startsWith('data-')?this.dataset[dk(k)]??null:this.attrs[k]??null;}
  matches(s){if(s.includes(','))return s.split(',').some(x=>this.matches(x.trim()));if(s[0]==='.')return this.className.split(/\s+/).includes(s.slice(1));if(s[0]==='#')return this.id===s.slice(1);const m=/^\[([^=\]]+)(?:=["']?([^"'\]]+)["']?)?\]$/.exec(s);if(m){const v=this.getAttribute(m[1]);return v!==null&&(m[2]===undefined||v===m[2]);}return this.tagName.toLowerCase()===s;}
  querySelectorAll(s){return this.children.flatMap(n=>[...(n.matches(s)?[n]:[]),...n.querySelectorAll(s)]);}querySelector(s){return this.querySelectorAll(s)[0]||null;}
  contains(n){return n===this||this.children.some(c=>c.contains(n));}closest(s){return this.matches(s)?this:this.parentNode?.closest(s)||null;}
  get isConnected(){return this===document.body||!!this.parentNode?.isConnected;}getClientRects(){return this.isConnected?[{}]:[];}
  focus(){document.activeElement=this;}scrollIntoView(o){this.scrolled=o;}click(){if(!this.disabled)this.dispatchEvent({type:'click',target:this,preventDefault(){},stopImmediatePropagation(){}});}
 }
 document=events({createElement:t=>new Node(t),createTextNode:t=>{const n=new Node('#text');n.textContent=t;return n;},readyState:'complete',currentScript:{src:'http://local.test/assets/'+file}});
 document.body=new Node('body');document.body.dataset={screenId:'06',tripView:file.includes('places')?'places':'plan'};document.activeElement=document.body;
 document.querySelector=s=>document.body.querySelector(s);document.querySelectorAll=s=>document.body.querySelectorAll(s);document.getElementById=id=>document.querySelector('#'+id);
 for(const id of ['overview','plan','places']){const n=new Node('section');n.id=id;document.body.append(n);}
 const dock=new Node('nav');dock.dataset.v121Dock='';document.body.append(dock);
 const avatar=new Node('button');avatar.dataset.tripProfileAvatar='';avatar.dataset.avatarGeneration='1';const portrait=new Node('span');portrait.dataset.tripProfileAvatarImage='';portrait.style.backgroundImage='url("https://avatar.invalid/a.png")';avatar.append(portrait);document.body.append(avatar);
 let user='A',epoch=1;const trip={id:'T',ownerId:'A',name:'Synthetic trip',city:'Synthetic city',start:'2026-11-10',end:'2026-11-18',days:9,activities:[{id:'a',title:'First activity',date:'2026-11-10',time:'08:00',duration:60,done:true,locationName:'First location',scheduleMode:'fixed'},{id:'b',title:'Second activity',date:'2026-11-10',time:'10:00',duration:90,locationName:'Second location',scheduleMode:'fixed',travelMode:'walk',travelMinutesBefore:15}],savedPlaces:[{id:'p',name:'Saved park',category:'park',description:'Saved description',openingHours:'Saved hours',rating:4.2,source:'Saved source'}]};
 const writes=[],routes=[],overlays=[],timers=new Map();let counter=0;
 const window=events({setInterval:f=>{timers.set(++counter,f);return counter;},clearInterval:i=>timers.delete(i),TravelMateCloud:{currentUserId:()=>user,currentIdentityGeneration:()=>epoch},TravelMateFeatures:{load:async()=>true},TravelMateHistory:{pushOverlay:(k,f)=>overlays.push({k,f}),closeOverlay:()=>{},navigate:v=>{routes.push(v);document.body.dataset.tripView=v;window.dispatchEvent({type:'travelmate:viewchange',detail:{view:v}});},returnToOverview:()=>routes.push('overview')},TravelMateTripStore:{getTrip:()=>trip},TravelMateToday:{localDateKey:()=>trip.start}});
 window.TravelMatePlanner={context:()=>({trip,userId:user,generation:epoch,epoch}),setActivityDone(c,id,done){writes.push({kind:'done',id,done});trip.activities.find(a=>a.id===id).done=done;document.dispatchEvent({type:'travelmate:planner-rendered'});},setActivityNote(c,id,note){writes.push({kind:'note',id,note});},commitActivity(c,id,data){writes.push({kind:'edit',id,data});}};
 window.TravelMateNext25Source={snapshot:()=>({tripId:'T',ownerId:user,userId:user,epoch,title:trip.name,timezone:'UTC',focus:{...trip.activities[1],kind:'activity'},upcoming:trip.activities[1],current:trip.activities[0],endTime:'11:30',model:{today:trip.start,todayItems:trip.activities,phase:'DURING'}})};
 window.TravelMateActivityPresentation={};
 const alternatives=[{activityId:'b',title:'Second activity',kind:'move-activity',oldTime:'10:00',newTime:'10:30',reason:'Saved schedule conflict',provenance:'trip:explicit',advisory:true}];
 window.TravelMateSmartTripDecisions={analyze:()=>({recommendations:[],alternatives})};
 const sandbox={window,document,location:{href:'http://local.test/trip/custom/?id=T',search:'?id=T'},URL,URLSearchParams,Event:class{constructor(type){this.type=type;}},AbortController,queueMicrotask,Intl,Date,console,setTimeout,clearTimeout,getComputedStyle:()=>({getPropertyValue:()=> 'url("/assets/v121-media/japan.jpg")'}),FormData:class{constructor(form){this.form=form;}forEach(fn){for(const n of this.form.querySelectorAll('input'))if(n.name)fn(n.value,n.name);}}};
 vm.runInNewContext(read('trip-context.js'),sandbox);vm.runInNewContext(read(file),sandbox);
 return{window,document,trip,dock,avatar,portrait,writes,routes,overlays,timers,alternatives,emit:k=>document.dispatchEvent({type:k}),switchUser:u=>{user=u;epoch++;window.dispatchEvent({type:'travelmate:account-context-changed'});},find:s=>document.querySelector(s),all:s=>document.querySelectorAll(s)};
}
test('07 completion progress follows the selected day and canonical completion action',async()=>{
 const h=fixture('v121-plan-activity.js');h.emit('travelmate:planner-ready');let p=h.find('.v121-plan-progress');assert.ok(p);assert.equal(p.getAttribute('aria-valuenow'),'1');assert.equal(p.getAttribute('aria-valuemax'),'2');
 h.all('.v121-plan-done')[1].click();await new Promise(queueMicrotask);p=h.find('.v121-plan-progress');assert.equal(p.getAttribute('aria-valuenow'),'2');assert.equal(h.writes.length,1);assert.equal(h.document.activeElement,h.all('.v121-plan-done')[1]);
 const date=h.all('[data-wave-plan-date]')[1];date.click();p=h.find('.v121-plan-progress');assert.equal(p.getAttribute('aria-valuenow'),'0');assert.match(p.getAttribute('aria-valuetext'),/אין פעילויות/);assert.equal(h.document.activeElement.dataset.wavePlanDate,'2026-11-11');assert.ok(h.document.activeElement.scrolled);
});
test('07 row uses canonical routing metadata and the approved RTL expansion arrow',()=>{
 const h=fixture('v121-plan-activity.js');h.emit('travelmate:planner-ready');const rows=h.all('.v121-plan-row');assert.match(rows[1].textContent,/15.*דק/);assert.match(rows[1].textContent,/הליכה/);assert.match(rows[1].textContent,/Second location/);assert.match(rows[0].textContent,/זמן הדרך לא זמין/);assert.equal(rows[1].querySelector('.v121-plan-arrow').textContent,'›');rows[1].querySelector('[data-wave-activity-open]').click();assert.equal(h.find('.v121-activity-page').dataset.waveScreen,'26');assert.equal(h.writes.length,0);
});
test('26 readable facts pair icons with owned values and honest missing data',()=>{
 const h=fixture('v121-plan-activity.js');h.window.TravelMateActivityPresentation.open('b',h.avatar);const facts=h.find('.v121-activity-facts');assert.equal(facts.querySelectorAll('dt').length,8);assert.equal(facts.querySelectorAll('dd').length,8);assert.equal(facts.querySelectorAll('i').length,8);assert.match(facts.textContent,/Second location/);assert.match(facts.textContent,/15.*דק/);assert.doesNotMatch(facts.textContent,/undefined|null/);assert.match(facts.textContent,/לא נשמר מידע מאומת/);assert.equal(h.writes.length,0);
});
test('27 compact field grouping and save still dispatch through the existing Planner',()=>{
 const h=fixture('v121-plan-activity.js');h.window.TravelMateActivityPresentation.edit('b',h.avatar);const f=h.find('.v121-activity-form');assert.equal(f.querySelectorAll('.v121-activity-field').length,5);assert.equal(f.querySelectorAll('i').length,7);assert.equal(f.elements.locationName.value,'Second location');f.dispatchEvent({type:'submit',preventDefault(){}});assert.equal(h.writes.length,1);assert.equal(h.writes[0].id,'b');assert.equal(h.writes[0].data.title,'Second activity');assert.equal(h.writes[0].data.locationName,'Second location');assert.equal(h.find('.v121-activity-page'),null);assert.equal(h.dock.parentNode,h.document.body);
});
test('28 renders engine supplied before/after without applying or inventing alternatives',async()=>{
 const h=fixture('v121-smart-28.js');const before=JSON.stringify(h.trip);await h.window.TravelMateSmart28.open(h.avatar);const preview=h.find('.v121-smart-comparison');assert.ok(preview);assert.match(preview.textContent,/לפני/);assert.match(preview.textContent,/אחרי/);assert.match(preview.textContent,/10:00/);assert.match(preview.textContent,/10:30/);assert.match(preview.textContent,/Second activity/);assert.equal(JSON.stringify(h.trip),before);assert.equal(h.writes.length,0);h.window.TravelMateSmart28.close();h.alternatives.length=0;await h.window.TravelMateSmart28.open(h.avatar);assert.equal(h.find('.v121-smart-comparison'),null);assert.match(h.find('.v121-smart-page').textContent,/לא נמצאה/);h.switchUser('B');h.switchUser('A');assert.equal(h.find('.v121-smart-page'),null);
});
test('25 add control is a separate approved row action; avatar uses the current profile presentation',()=>{
 const h=fixture('v121-screen-25.js');h.window.TravelMateScreen25.open(h.avatar);assert.equal(h.find('.next25-avatar').style.backgroundImage,h.portrait.style.backgroundImage);assert.equal(h.find('.next25-add').parentNode.className,'next25-card');assert.ok(h.find('.next25-add').querySelector('i'));assert.equal(h.find('.next25-bell').disabled,true);assert.doesNotMatch(h.find('.next25-card').textContent,/יום ללא פעילויות/);h.switchUser('B');h.switchUser('A');assert.equal(h.find('.v121-next25'),null);assert.equal(h.timers.size,0);
});
test('08/13 category and radius controls preserve local filtering, with stale input isolation',()=>{
 const h=fixture('v121-places40.js');h.window.TravelMatePlaces40.open('13');const root=h.find('.p40');const slider=root.querySelector('input');const ranges=root.querySelectorAll('input').filter(n=>n.type==='range');assert.equal(ranges.length,1);const range=ranges[0];range.value='1000';range.dispatchEvent({type:'input'});assert.equal(root.querySelector('output').textContent,'1000 מ׳');assert.equal(range.getAttribute('aria-valuetext'),'1000 מטרים');h.window.TravelMatePlaces40.open('12');range.value='5000';range.dispatchEvent({type:'input'});h.window.TravelMatePlaces40.open('13');assert.equal(h.find('output').textContent,'1000 מ׳','detached radius must not mutate current state');assert.match(h.find('.p40').textContent,/אין חיפוש GPS פעיל/);assert.equal(h.writes.length,0);
});
test('08/11/12/13 scoped CSS preserves hero corrections, category legibility and dock clearance (STATIC_ONLY)',()=>{
 const css=read('v121-places40.css');assert.match(css,/\.p40\[data-wave-screen="08"\] \.p40-categories\s*\{[^}]*background:var\(--p40-card\)/);assert.match(css,/\.p40\[data-wave-screen="11"\]\s*\{[^}]*padding-bottom:calc\(112px \+ env\(safe-area-inset-bottom\)/);for(const id of ['12','13'])assert.match(css,new RegExp('\\.p40\\[data-wave-screen="'+id+'"\\] \\.p40-illustration \\{opacity:1\\}'));assert.doesNotMatch(css,/!important/);
});
test('07/26/27/28 compact layout has theme, focus, overflow and reduced motion rules (STATIC_ONLY)',()=>{
 const css=read('v121-plan-activity.css'),smart=read('v121-smart-28.css');assert.match(css,/\.v121-plan-dates button\{[^}]*flex:0 0 43px/);assert.match(css,/\.v121-plan-progress-fill/);assert.match(css,/\.v121-activity-form\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);for(const s of [css,smart]){assert.match(s,/data-theme="dark"/);assert.match(s,/prefers-reduced-motion/);assert.match(s,/safe-area-inset-bottom/);}assert.match(smart,/\.v121-smart-comparison\s*\{[^}]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});
test('13 detached category and radius controls cannot affect a new view or restored account',()=>{
 const h=fixture('v121-places40.js');h.window.TravelMatePlaces40.open('13');const selects=h.all('select'),category=selects[1],range=h.all('input').find(n=>n.type==='range');h.window.TravelMatePlaces40.open('08');category.value='restaurants';category.dispatchEvent({type:'change'});assert.equal(h.all('[data-p40-place-id]').length,1);h.switchUser('B');h.switchUser('A');range.value=5000;range.dispatchEvent({type:'input'});assert.equal(h.find('.p40'),null);assert.equal(h.writes.length,0);
});
test('08 category action and 11 stored facts retain honest provider boundaries',()=>{
 const h=fixture('v121-places40.js');h.all('[data-p40-category]').find(n=>n.dataset.p40Category==='restaurants').click();assert.equal(h.all('[data-p40-place-id]').length,0);h.all('[data-p40-category]').find(n=>n.dataset.p40Category==='parks').click();assert.equal(h.all('[data-p40-place-id]').length,1);h.find('[data-p40-key="place-p"]').click();assert.equal(h.find('.p40').dataset.waveScreen,'11');assert.match(h.find('.p40').textContent,/Saved source/);assert.match(h.find('.p40').textContent,/Saved hours/);assert.match(h.find('.p40').textContent,/4.2/);assert.match(h.find('.p40').textContent,/אין תמונה מקומית זמינה/);h.all('button').find(n=>n.textContent==='ביקורות ומקומות נוספים').click();assert.match(h.find('[data-p40-status]').textContent,/לא נטענו ביקורות/);assert.equal(h.writes.length,0);
});
test('25 plan and add CTA use one History transition and the existing Activity presenter',async()=>{
 const h=fixture('v121-screen-25.js'),calls=[];h.window.TravelMateActivityPresentation={edit:(...args)=>calls.push(['edit',...args]),open:(...args)=>calls.push(['open',...args])};h.window.TravelMateScreen25.open(h.avatar);h.find('.next25-add').click();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(calls.length,1);assert.equal(calls[0][0],'edit');assert.equal(calls[0][1],null);assert.deepEqual(h.routes,['plan']);assert.equal(h.find('.v121-next25'),null);assert.equal(h.timers.size,0);assert.equal(h.writes.length,0);
});
test('28 engine alternatives preserve duration/location and reject stale or missing activity references',async()=>{
 const h=fixture('v121-smart-28.js');h.alternatives.push({activityId:'missing',kind:'move-activity',oldTime:'10:00',newTime:'10:15'});await h.window.TravelMateSmart28.open(h.avatar);assert.equal(h.all('.v121-smart-proposal').length,1);assert.match(h.find('.v121-smart-proposal').textContent,/90 דקות/);assert.match(h.find('.v121-smart-proposal').textContent,/Second location/);h.window.TravelMateSmart28.close();h.trip.activities[1].time='12:00';await h.window.TravelMateSmart28.open(h.avatar);assert.equal(h.all('.v121-smart-proposal').length,0);assert.equal(h.writes.length,0);
});
test('07 dark background follows the plan theme even outside the native content (STATIC_ONLY)',()=>{
 const css=read('v121-plan-activity.css');assert.match(css,/body#v121-trip\[data-trip-view="plan"\]\{background:var\(--v121-plan-surface,#eff7ff\)!important/);assert.match(css,/html\[data-theme="dark"\] body#v121-trip\[data-trip-view="plan"\]\{--v121-plan-surface:#14243a/);
});
test('25 reopening after A to B to A cannot copy an unbound stale profile portrait',()=>{
 const h=fixture('v121-screen-25.js');h.window.TravelMateScreen25.open(h.avatar);h.switchUser('B');h.switchUser('A');h.window.TravelMateScreen25.open(h.avatar);assert.equal(h.find('.next25-avatar').style.backgroundImage||'','');assert.equal(h.find('.next25-avatar').querySelector('i').className,'fa-solid fa-user');assert.equal(h.writes.length,0);
});
