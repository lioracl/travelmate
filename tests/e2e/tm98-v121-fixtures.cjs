'use strict';
const {expect}=require('@playwright/test');
const {seedOwnedTrip}=require('./tm98-ci-legacy-sdk.cjs');

async function openOwned(page,baseURL,{trip,view,theme='light',quote,instant='2026-10-13T09:00:00Z',foreign,canonicalRead=false,nearbyWriteExpected,allowForeignRoute=false}){
 await page.route('**/*',request=>new URL(request.request().url()).origin===baseURL?request.continue():request.abort());
 await seedOwnedTrip(page,{origin:baseURL,trip,foreign:foreign||{...trip,ownerId:trip.ownerId+'-B',activities:[],savedPlaces:[],expenses:[]},instant,quote,canonicalRead,nearbyWriteExpected,allowForeignRoute});
 await page.addInitScript(theme=>localStorage.setItem('travelmate-theme',theme),theme);
 await page.goto(tripRoute(trip,view),{waitUntil:'domcontentloaded'});
 await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentUserId())).toBe(trip.ownerId);
 await expect(page.locator('body')).toHaveAttribute('data-trip-view',view);
}
function tripRoute({id,ownerId},view){return '/trip/custom/index.html?'+new URLSearchParams({id,owner:ownerId,view});}
function ownerTrip(page,{id,ownerId}){
 return page.evaluate(({id,ownerId})=>JSON.parse(localStorage.getItem('travelmate-trips-user:'+ownerId)||'[]').find(row=>row.id===id),{id,ownerId});
}
function budgetField(form,field){return form.locator('[data-b40-field="'+field+'"]');}
async function enterExpense(page,{amount,currency,note}){
 await page.locator('[data-b15-add]').click();
 const form=page.locator('.b40 form').filter({has:page.locator('[data-b40-field="amount"]')});
 await expect(form).toBeVisible();
 const input=budgetField(form,'amount');
 await expect(input).toHaveAttribute('inputmode','decimal');
 await input.fill(String(amount));
 await budgetField(form,'currency').selectOption(currency);
 await budgetField(form,'category').selectOption('אוכל');
 await budgetField(form,'note').fill(note);
 await form.getByRole('button',{name:'שמירת הוצאה',exact:true}).click();
 await expect(form).toHaveCount(0);
}
async function openConverter(page){
 await page.locator('[data-b15-action="convert"]').click();
 const surface=page.locator('.b40[data-wave-screen="32"]');
 await expect(surface).toBeVisible();
 return surface;
}
function changeConversion(scope,from,to){
 return budgetField(scope,'fxFrom').selectOption(from)
  .then(()=>budgetField(scope,'direction').selectOption(from+':'+to));
}
module.exports={openOwned,tripRoute,ownerTrip,budgetField,enterExpense,openConverter,changeConversion};
