'use strict';
const {expect}=require('@playwright/test');
const {openOwned,ownerTrip}=require('./tm98-v121-fixtures.cjs');
const trip={id:'smart-owner-qa',ownerId:'smart-qa-A',city:'Rome QA',country:'Italy',type:'סולו',isActive:true,
 start:'2026-10-13',end:'2026-10-15',days:3,planInitialized:true,budget:1000,savedPlaces:[],expenses:[],activities:[
  {id:'flex',title:'פעילות גמישה',date:'2026-10-13',time:'15:00',duration:30,scheduleMode:'flexible'},
  {id:'fixed',title:'הזמנה',date:'2026-10-13',time:'18:00',duration:60,scheduleMode:'fixed'}
 ]};
async function openSmart(page,baseURL,theme){
 let requests=0;
 page.on('request',request=>{if(/overpass|nominatim/.test(new URL(request.url()).hostname))requests++;});
 await page.addInitScript(()=>{
  window.qaSmartGps=0;
  Object.defineProperty(navigator,'geolocation',{value:{
   getCurrentPosition(){qaSmartGps++;throw Error('Automatic GPS');},
   watchPosition(){qaSmartGps++;throw Error('Background GPS');}
  }});
 });
 await openOwned(page,baseURL,{trip,view:'plan',theme});
 const open=async()=>{
  const menu=page.locator('#plan .v121-plan-menu');
  if(!(await menu.evaluate(node=>node.open)))await menu.locator('summary').click();
  const opener=page.locator('#plan [data-wave-plan-smart]');
  await expect(opener).toBeVisible();
  await opener.press('Enter');
  const panel=page.getByRole('dialog',{name:'טיול חכם — הצעה לפני ואחרי',exact:true});
  await expect(panel).toBeVisible();
  return {panel,opener};
 };
 const preview=async(panel)=>{
  const review=panel.locator('[data-v121-open-review30]').first();
  await expect(review).toBeVisible();
  await review.press('Enter');
  const details=page.locator('[data-wave-screen="30"][data-activity-id="flex"]');
  await expect(details).toBeVisible();
  const next=await details.locator('[data-m30-new-time]').innerText();
  expect(next).toMatch(/^\d\d:\d\d$/);
  expect(next).not.toBe('15:00');
  const click=name=>details.locator('[data-m30-command="'+name+'"]');
  return {details,next,click};
 };
 return {trip,open,preview,read:()=>ownerTrip(page,trip),requests:()=>requests};
}
module.exports={openSmart};
