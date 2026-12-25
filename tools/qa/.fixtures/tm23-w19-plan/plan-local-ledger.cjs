'use strict';
// End-to-end local code path, no network, no personal data. No callback approved to contact an API.
// The real projection lock code, two serialized mirrors and write admission execute in a fresh JS realm.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'plan-reopen.test.cjs'),'utf8');
const cut=src.indexOf('function boot(');assert.ok(cut>0);
const {box,flush,plannerFunctions,store,clock,load}=new Function('require','__dirname',src.slice(0,cut)+'\nreturn {box,flush,plannerFunctions,store,clock,load}')(require,__dirname);
const active='travelmate-trips',mirror='travelmate-trips-user:A',day='2026-11-11';
async function open(bytes,settings={}){
 const h=box.launch('v121-plan-activity.js'), w=h.window,s=h.sandbox;
 const seed=structuredClone(h.trip);
 seed.activities.push({id:'third',ownerId:'A',tripId:'T',title:'בדיקה מקומית',date:day,time:'14:30',duration:30,scheduleMode:'fixed',notes:'מקור'});
 const seedBytes=JSON.stringify([seed]);
 const foreign=JSON.stringify([{...seed,ownerId:'B',activities:[{id:'third',title:'Other account'}]}]);
 const other='travelmate-trips-user:B';
 const m=bytes||new Map([[active,seedBytes],[mirror,seedBytes],[other,foreign],['travelmate-active-user','A']]);
 const log=[],controls={},remote=[],locks=[],queue=new Map();
 let ticks=0,timer=0,mutations=0;
 const localStorage={getItem:k=>m.get(k)??null,setItem(k,v){
  if(controls.reject===k){throw Object.assign(Error('buffer full'),{name:'QuotaExceededError'})}
  m.set(k,String(v));log.push(k)
 },removeItem:k=>{m.delete(k)}};
 const now=Date.parse('2026-11-10T09:00:00');const age=Math.floor(now/1000);
 const stamp=class LocalClock extends Date {constructor(...args){super(...(args.length?args:[now+ticks]))}static now(){return now+ticks}};
 const navigator={onLine:false,locks:{async request(name,opt,work){
   locks.push(name); if(controls.wait)await controls.wait();
   return work({name,mode:'exclusive'})
 }}};
 const address=new URL('https://local.test/trip/custom/index.html?id=T&owner=A&view=plan');
 const mock={auth:{async getSession(){return {data:{session:{user:{id:'A'},expires_at:age+1800,access_token:'synthetic.FIXTURE.synthetic'}}}}},
   rpc(){remote.push('rpc');throw Error('NETWORK_DISABLED')},from(){remote.push('from');throw Error('NETWORK_DISABLED')}};
 Object.assign(s,{navigator,location:address,localStorage,sessionStorage:{getItem(){return null},setItem(){},removeItem(){}},Date:stamp,
  setTimeout(f,ms){queue.set(++timer,{f,ms});return timer},clearTimeout(n){queue.delete(n)},CustomEvent:class{constructor(type,opt){this.type=type;this.detail=opt?.detail}}});
 Object.assign(w,{navigator,localStorage,location:address,__travelMateSupabaseClient:mock,
   atob(k){assert.equal(k,'FIXTURE');return JSON.stringify({sub:'A',session_id:'fixture',iat:age-60,exp:age+1800})},
   crypto:{randomUUID(){return '00000000-0000-4000-a000-'+String(++mutations).padStart(12,'0')}}});
 delete w.TravelMateCloud;delete w.TravelMateTripStore;delete w.TravelMatePlanner;
 vm.runInNewContext(load('cloud-sync'),s,{filename:'cloud-sync.js'});vm.runInNewContext(store,s,{filename:'trip-store.js'});vm.runInNewContext(clock,s);
 const service=w.TravelMateCloud;
 await service.getSession();
 const generation=service.currentIdentityGeneration();assert.equal(service.currentSessionLease()?.actor,'A');
 assert.equal(service.currentUserId(),'A');assert.equal(m.get(other),foreign);
 w.TravelMateNext25Source={snapshot:()=>({userId:'A',ownerId:'A',tripId:'T',epoch:3,title:'טיול',model:{today:'2026-11-10',phase:'ACTIVE',todayItems:[]}})};
 const trip=w.TravelMateTripStore.getRouteTrip('T','A');assert.ok(trip);
 Object.assign(s,{planRetired:false,planCloud:service,planStore:w.TravelMateTripStore,planUserId:'A',planGeneration:generation,
   planRouteOwner:'A',id:'T',trip,container:h.find('#plan'),planWritePending:false,planRouteRevision:0,planBaseline:structuredClone(trip),
   noteFlushActive:false,noteFlushRequested:false,render(){h.emit('travelmate:planner-rendered')}});
 vm.runInNewContext(plannerFunctions,s);
 h.emit('travelmate:planner-ready');
 const selected=()=>h.history.state?.travelMatePlanDay?.day,prior=selected();
 if(prior!==day)h.find('[data-wave-plan-date="'+day+'"]').click();assert.equal(selected(),day);
 function row(){return h.find('[data-wave-activity-id="third"]')}
 function done(){return row().querySelector('.v121-plan-done')}
 function note(){row().querySelector('[data-wave-activity-open]').click();return h.find('.v121-activity-page').querySelectorAll('input').find(n=>n.type==='text')}
 const read=(key=active)=>JSON.parse(m.get(key))[0];
 log.length=0;locks.length=0;
 return {h,m,log,locks,controls,service,read,prior,done,note,selected,queue,
   expire(){ticks+=1800001;assert.equal(service.currentSessionLease(),null)},
   storeTrip:()=>w.TravelMateTripStore.getRouteTrip('T','A'),
   stop(){assert.deepEqual(remote,[]);assert.equal(m.get(other),foreign);w.dispatchEvent({type:'pagehide',persisted:false});queue.clear()}
 };
}
module.exports={open,flush,active,mirror,day};
