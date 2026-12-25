const {test,expect}=require('@playwright/test');
const {seedOwnedTrip}=require('./tm98-ci-legacy-sdk.cjs');
const {ownerTrip,budgetField}=require('./tm98-v121-fixtures.cjs');
async function seed(page,view){
 await page.route('**/*',r=>new URL(r.request().url()).hostname==='127.0.0.1'?r.continue():r.abort());
 await page.addInitScript(()=>{localStorage.setItem('travelmate-active-user','ownership-owner');localStorage.setItem('travelmate-trips',JSON.stringify([{id:'ownership',ownerId:'ownership-owner',city:'Rome QA',country:'Italy',start:'2026-10-14',end:'2026-10-15',days:2,budget:1000,planInitialized:true,activities:[{id:'a',title:'OLD',date:'2026-10-14',time:'10:00',duration:60,scheduleMode:'planned'}],savedPlaces:[],expenses:[],memories:[],dayNotes:{}}]));});
 await page.goto('/trip/custom/index.html?id=ownership&view='+view);
}
const date='2026-10-14';
const owned={id:'owned-regression-qa',ownerId:'ownership-QA-A',city:'Rome QA',country:'Italy',
 start:date,end:'2026-10-15',days:2,budget:1000,budgetCurrency:'EUR',budgetSpecified:true,planInitialized:true,
 activities:[{id:'a',title:'OLD',date,time:'10:00',duration:60,scheduleMode:'planned'}],savedPlaces:[],expenses:[],memories:[],dayNotes:{}};
const viewFor=view=>'/trip/custom/index.html?'+new URLSearchParams({id:owned.id,owner:owned.ownerId,view});
const atOwner=page=>ownerTrip(page,owned);
async function seedOwner(page,baseURL,view,change){
 await page.route('**/*',r=>new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
 await seedOwnedTrip(page,{origin:baseURL,trip:owned,foreign:{...owned,ownerId:'ownership-QA-B',activities:[],budget:911},
  instant:'2026-10-14T09:00:00Z',canonicalChange:change});
 await page.goto(viewFor(view),{waitUntil:'domcontentloaded'});
 await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentUserId())).toBe(owned.ownerId);
 await expect(page.locator('body')).toHaveAttribute('data-trip-view',view);
}
async function canonicalTransition(page){
 await page.evaluate(async()=>{tm98AdvanceCanonical();await TravelMateCloud.syncLocalTrips();});
 await expect.poll(async()=>(await atOwner(page)).activities[0].title).toMatch(/NEW/);
 await expect.poll(async()=>(await atOwner(page)).cloudRevision).toBe(5);
}
async function saveBudget(page,value){
 await page.getByRole('button',{name:'אפשרויות תקציב',exact:true}).click();
 const form=page.locator('.b40 form').filter({has:page.locator('[data-b40-field="budgetMode"]')});
 await expect(form).toBeVisible();
 await budgetField(form,'budgetMode').selectOption('amount');
 await budgetField(form,'budgetAmount').fill(String(value));
 await form.getByRole('button',{name:'שמירת התקציב',exact:true}).click();
 await expect(form).toBeHidden();
 await expect.poll(async()=>(await atOwner(page)).budget).toBe(value);
}
const newActivity=title=>[{...owned.activities[0],title}];
test('retained Budget save preserves Plan replacement and newer Memories across repeated saves',async({page,baseURL})=>{
 await seedOwner(page,baseURL,'budget',{set:{activities:newActivity('NEW'),memories:[{id:'m',note:'remote'}]}});
 await expect(page.getByRole('button',{name:'אפשרויות תקציב',exact:true})).toBeVisible();
 await canonicalTransition(page);
 for(const value of [500,600]){
  await saveBudget(page,value);
  const t=await atOwner(page);
  expect(t.activities[0].title).toBe('NEW');
  expect(t.memories[0].note).toBe('remote');
  expect(t.budget).toBe(value);
 }
 expect((await ownerTrip(page,{...owned,ownerId:'ownership-QA-B'})).budget).toBe(911);
});
test('retained Memories save preserves newer Budget and Plan and restores submit control',async({page,baseURL})=>{
 await seedOwner(page,baseURL,'memories',{set:{budget:700,activities:newActivity('NEW')}});
 const form=page.locator('[data-memory-form]');
 await expect(form).toBeVisible();
 await canonicalTransition(page);
 for(const [i,note] of ['first memory','second memory'].entries()){
  await form.locator('textarea').fill(note);
  await form.locator('button[type=submit]').click();
  await expect.poll(async()=>(await atOwner(page)).memories?.length).toBe(i+1);
  await expect(form.locator('button[type=submit]')).toBeEnabled();
 }
 const t=await atOwner(page);
 expect(t.budget).toBe(700);
 expect(t.activities[0].title).toBe('NEW');
 expect(t.memories.map(m=>m.note)).toEqual(['first memory','second memory']);
});
test('canonical replacement refreshes Plan and later edit preserves Budget',async({page,baseURL})=>{
 await seedOwner(page,baseURL,'plan',{set:{activities:newActivity('REALTIME NEW'),budget:800}});
 const row=page.locator('#plan .v121-plan-native [data-wave-activity-id="a"]');
 await expect(row).toContainText('OLD');
 await canonicalTransition(page);
 await expect(row).toContainText('REALTIME NEW');
 await row.locator('.v121-plan-done').click();
 await expect.poll(async()=>(await atOwner(page)).activities[0].done).toBe(true);
 const t=await atOwner(page);
 expect(t.activities[0].title).toBe('REALTIME NEW');
 expect(t.budget).toBe(800);
});
test('Calendar async dialog is invalidated on account switch',async({page})=>{
 await seed(page,'plan');await page.waitForFunction(()=>Boolean(window.TravelMateCalendarExportUI));
 await page.evaluate(async()=>{await TravelMateCalendarExportUI.open(TravelMateTripStore.getTrip('ownership'),TravelMateTripStore.getTrip('ownership').activities[0]);});
 await expect(page.locator('dialog.tm-calendar-export')).toBeVisible();
 // Invoke only the exporter listener: full account navigation is exercised by the existing lifecycle suite.
 await page.evaluate(()=>{localStorage.setItem('travelmate-active-user','other');window.dispatchEvent(new CustomEvent('travelmate:account-context-changed',{detail:{trips:[]}}));});
 await expect(page.locator('dialog.tm-calendar-export')).not.toBeVisible();
});

test('Mate opens with blocked auth SDK and preserves usable local controls without page errors',async({page})=>{
 const errors=[];page.on('pageerror',e=>errors.push(e.message));await seed(page,'overview');await page.locator('.ai-orb').click();await expect(page.locator('.ai-panel')).toBeVisible();await expect(page.locator('.ai-composer textarea')).toBeEnabled();await page.locator('.ai-composer textarea').fill('local draft');await page.waitForTimeout(300);expect(errors).toEqual([]);await expect(page.locator('.ai-composer textarea')).toHaveValue('local draft');
});

for(const width of [360,390,430])for(const theme of ['light','dark'])test('Mate mobile solid surface '+width+' '+theme,async({page})=>{
 await page.setViewportSize({width,height:844});
 await seed(page,'overview');
 await page.evaluate(theme=>{document.documentElement.dataset.theme=theme;localStorage.setItem('travelmate-theme',theme);},theme);
 await page.locator('.ai-orb').click();
 const mate=page.locator('#travelmate-ai-panel.v121-mate[data-wave-screen="14"]');
 await expect(mate).toBeVisible();
 const paint=await mate.evaluate(el=>{
  const style=getComputedStyle(el);
  const composer=getComputedStyle(el.querySelector('.ai-composer textarea'));
  return {background:style.backgroundColor,image:style.backgroundImage,opacity:style.opacity,
   width:el.getBoundingClientRect().width, text:style.color, composerText:composer.color, composerSurface:composer.backgroundColor};
 });
 expect(paint.width).toBe(width);
 expect(paint.opacity).toBe('1');
 const surfaces=theme==='dark'?['rgb(16, 30, 49)']:['rgb(239, 250, 255)','rgb(228, 242, 255)'];
 if(theme==='dark'){
  expect(paint.background).toBe(surfaces[0]);
  expect(paint.image).toBe('none');
 }else expect(paint.image).toBe('linear-gradient('+surfaces.join(', ')+')');
 function luminance(rgb){
  const channels=rgb.match(/\d+/g).map(n=>Number(n)/255).map(n=>n<=0.04045?n/12.92:((n+0.055)/1.055)**2.4);
  return channels[0]*0.2126+channels[1]*0.7152+channels[2]*0.0722;
 }
 function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);}
 for(const surface of surfaces)expect(contrast(paint.text,surface)).toBeGreaterThanOrEqual(4.5);
 expect(contrast(paint.composerText,paint.composerSurface)).toBeGreaterThanOrEqual(4.5);
 const clip={x:2,y:220,width:4,height:4};
 await mate.evaluate(panel=>{
  const layer=document.createElement('div');layer.dataset.qaMateUnderlay='';
  Object.assign(layer.style,{position:'fixed',inset:'0',background:'red',pointerEvents:'none',
   zIndex:String(Number(getComputedStyle(panel).zIndex)-1)});
  panel.before(layer);
 });
 const first=await page.screenshot({clip,animations:'disabled'});
 await page.locator('[data-qa-mate-underlay]').evaluate(layer=>{layer.style.background='lime';});
 expect(await page.screenshot({clip,animations:'disabled'})).toEqual(first);
 await page.locator('[data-qa-mate-underlay]').evaluate(layer=>layer.remove());
 await expect(mate.locator('.ai-composer textarea')).toBeEnabled();
});

test('canonical field removal clears mirrors and survives later Budget save and reload',async({page,baseURL})=>{
 await seedOwner(page,baseURL,'budget',{set:{activities:newActivity('NEW')},remove:['memories','expenses']});
 await expect(page.getByRole('button',{name:'אפשרויות תקציב',exact:true})).toBeVisible();
 const keys=['memories','expenses'].map(field=>'travelmate-experience:'+owned.ownerId+':'+owned.id+':'+field);
 await page.evaluate(keys=>{
  localStorage.setItem(keys[0],JSON.stringify([{id:'removed',note:'old'}]));
  localStorage.setItem(keys[1],JSON.stringify([{id:'removed-e',amount:5}]));
 },keys);
 await expect.poll(()=>page.evaluate(()=>TravelMateFeatures.load('memories'))).toBe(true);
 await canonicalTransition(page);
 // Mirror the accepted canonical replacement notification from the realtime owner.
 // The payload comes from the actual admitted sync above, not a second fixture write.
 await page.evaluate(({id,ownerId})=>{
  const trip=TravelMateTripStore.getTrip(id,ownerId);
  window.dispatchEvent(new CustomEvent('travelmate:canonical-trip-replaced',{detail:{
   userId:ownerId,tripId:id,trip,generation:TravelMateCloud.currentIdentityGeneration(),source:'realtime'
  }}));
 },owned);
 await expect.poll(()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)||'[]'),keys[0])).toEqual([]);
 await expect(page.getByRole('button',{name:'אפשרויות תקציב',exact:true})).toHaveCount(0);
 await page.goto(viewFor('budget'),{waitUntil:'domcontentloaded'});
 await expect(page.getByRole('button',{name:'אפשרויות תקציב',exact:true})).toBeVisible();
 await saveBudget(page,400);
 const saved=await atOwner(page);
 expect(saved.memories||[]).toEqual([]);
 expect(saved.expenses||[]).toEqual([]);
 expect(saved.activities[0].title).toBe('NEW');
 await page.reload({waitUntil:'domcontentloaded'});
 await expect(page.getByRole('button',{name:'אפשרויות תקציב',exact:true})).toBeVisible();
 const persisted=await atOwner(page);
 expect(persisted.memories||[]).toEqual([]);
 expect(persisted.expenses||[]).toEqual([]);
 expect(persisted.budget).toBe(400);
});
