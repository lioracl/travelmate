const { test, expect } = require('@playwright/test');
const {seedOwnedTrip}=require('./tm98-ci-legacy-sdk.cjs');

const id='task2-jpy';
const ownerId='task2-owner-A';
const foreignId='task2-owner-B';
const date='2026-10-14';
const source='Deterministic QA cache';
const quote={currency:'JPY',base:'EUR',rates:{EUR:1,ILS:4,JPY:200},source,date};
const ownedTrip={id,ownerId,city:'Tokyo QA',country:'Japan',start:date,end:'2026-10-18',days:5,
  budget:1000,budgetCurrency:'JPY',budgetSpecified:true,budgetUnlimited:false,planInitialized:true,
  activities:[],savedPlaces:[],expenses:[]};
const foreignTrip={...ownedTrip,ownerId:foreignId,budget:3100};
const route=owner=>'/trip/custom/index.html?'+new URLSearchParams({id,owner,view:'budget'});

async function stored(page,owner){
  return page.evaluate(({owner,id})=>JSON.parse(localStorage.getItem('travelmate-trips-user:'+owner)||'[]').find(trip=>trip.id===id),{owner,id});
}

async function openForm(page){
  await page.getByRole('button',{name:'אפשרויות תקציב',exact:true}).click();
  const form=page.locator('.b40 form').filter({has:page.locator('[data-b40-field="budgetMode"]')});
  await expect(form).toBeVisible();
  return form;
}

for (const width of [360, 390, 430]) for (const theme of ['light', 'dark']) {
  test.describe(width + ' RTL ' + theme, () => {
    test.use({ viewport: { width, height: 844 } });
    test('All Trips date editing opens, restores focus and persists dates',async({page,baseURL})=>{
      const booking={id:'task2-date-qa',ownerId:'task2-date-A',name:'Date editing QA',city:'Rome QA',country:'Italy',
        start:'2026-10-14',end:'2026-10-18',days:5,isActive:true,planInitialized:true,budget:1000,
        activities:[],savedPlaces:[],expenses:[],dayNotes:{},description:''};
      const other={...booking,ownerId:'task2-date-B',end:'2026-10-16',days:3};
      const after={start:booking.start,end:'2026-10-19',days:6};
      const errors=[];page.on('pageerror',error=>errors.push(String(error)));
      await page.route('**/*',request=>new URL(request.request().url()).origin===baseURL?request.continue():request.abort());
      await seedOwnedTrip(page,{origin:baseURL,trip:booking,foreign:other,instant:'2026-10-14T09:00:00Z',dateWriteExpected:after});
      await page.addInitScript(theme=>localStorage.setItem('travelmate-theme',theme),theme);
      const home=page.locator('main.v121-home');
      const menu=home.locator('[data-home-action="menu:'+booking.id+'"][data-home-trip-owner="'+booking.ownerId+'"]');
      const edit=home.locator('[data-home-edit-trip="'+booking.id+'"]');
      const form=home.locator('[data-scope-trip="'+booking.id+'"]');
      const read=ownerId=>page.evaluate(({id,ownerId})=>JSON.parse(localStorage.getItem('travelmate-trips-user:'+ownerId)||'[]').find(t=>t.id===id),
        {id:booking.id,ownerId});
      async function openEdit(){
        await page.goto('/?screen=01',{waitUntil:'domcontentloaded'});
        await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentUserId())).toBe(booking.ownerId);
        await expect(menu).toBeVisible();
        await expect(home.locator('[data-home-trip-owner="'+other.ownerId+'"]')).toHaveCount(0);
        await menu.click();
        await edit.click();
        await expect(form).toBeVisible();
      }
      await openEdit();
      const start=form.locator('[name=start]');
      await expect(start).toBeFocused();
      const initial=await read(booking.ownerId),foreign=await read(other.ownerId);
      await form.locator('[name=end]').fill(after.end);
      await page.keyboard.press('Escape');
      await expect(form).toHaveCount(0);
      await expect(edit).toBeFocused();
      expect(await read(booking.ownerId)).toEqual(initial);
      expect(await page.evaluate(()=>tm98DateWriteCount())).toBe(0);
      await edit.click();
      await expect(form.locator('[name=end]')).toHaveValue(booking.end);
      await form.locator('[name=end]').fill(after.end);
      await form.getByRole('button',{name:'שמירת שינויים',exact:true}).click();
      await expect(form).toHaveCount(0);
      await expect.poll(()=>read(booking.ownerId)).toMatchObject({...after,ownerId:booking.ownerId,cloudRevision:5});
      expect(await read(other.ownerId)).toEqual(foreign);
      expect(await page.evaluate(()=>tm98DateWriteCount())).toBe(1);
      await openEdit();
      await expect(form.locator('[name=end]')).toHaveValue(after.end);
      expect(await page.evaluate(()=>tm98DateWriteCount())).toBe(1);
      expect(errors).toEqual([]);
    });
    for (const cachedRate of [false, true]) test('JPY budget save ' + (cachedRate ? 'uses dated cached rate' : 'preserves budget without a rate'), async ({page,baseURL,context}) => {
      const errors=[];page.on('pageerror',error=>errors.push(String(error)));
      await page.route('**/*',request=>new URL(request.request().url()).origin===baseURL?request.continue():request.abort());
      await seedOwnedTrip(page,{origin:baseURL,trip:ownedTrip,foreign:foreignTrip,
        quote:cachedRate?quote:undefined,allowForeignRoute:true,instant:'2026-10-14T09:00:00Z'});
      await page.addInitScript(theme=>localStorage.setItem('travelmate-theme',theme),theme);
      await page.goto(route(ownerId),{waitUntil:'domcontentloaded'});
      await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentUserId())).toBe(ownerId);
      await expect.poll(()=>page.evaluate(()=>TravelMateBudgetRead.snapshot()?.currency)).toBe('JPY');
      const foreignBefore=await stored(page,foreignId);
      const form=await openForm(page);
      const mode=form.locator('[data-b40-field="budgetMode"]');
      const input=form.locator('[data-b40-field="budgetAmount"]');
      const save=form.getByRole('button',{name:'שמירת התקציב',exact:true});
      const original=await stored(page,ownerId);
      await mode.selectOption('amount');
      await input.fill(cachedRate?'10001':'10000');
      if(cachedRate){
        await page.evaluate(()=>{
          const key='travelmate-eur-rates:JPY';
          localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)),date:'2026-10-01'}));
        });
        await expect.poll(()=>page.evaluate(()=>TravelMateBudgetRead.snapshot()?.fxQuoteStatus)).toBe('stale');
      }
      await save.click();
      await expect(page.locator('#b40-status')).toContainText('דורשת שער המרה מאומת');
      await expect(input).toHaveValue(cachedRate?'10001':'10000');
      expect(await stored(page,ownerId)).toEqual(original);
      await context.setOffline(true);
      if(cachedRate){
        await page.evaluate(date=>{
          const key='travelmate-eur-rates:JPY';
          localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)),date}));
        },date);
        await expect.poll(()=>page.evaluate(()=>TravelMateBudgetRead.snapshot()?.fxQuoteStatus)).toBe('estimated');
        await save.click();
        await expect(input).toHaveValue('10001');
        expect(await stored(page,ownerId)).toEqual(original);
        await context.setOffline(false);
        await expect.poll(()=>page.evaluate(()=>TravelMateBudgetRead.snapshot()?.fxQuoteStatus)).toBe('current');
        await expect(input).toHaveValue('10001');
      }else{
        await mode.selectOption('unlimited');
      }
      await save.click();
      await expect(form).toHaveCount(0);
      const expected=cachedRate?{budget:50.005,budgetUnlimited:false,budgetFx:{
        enteredAmount:10001,enteredCurrency:'JPY',storedCurrency:'EUR',eurToEnteredCurrencyRate:200,
        rateDate:date,source,stale:false}}:{budget:1000,budgetUnlimited:true};
      await expect.poll(()=>stored(page,ownerId)).toMatchObject(expected);
      expect(await stored(page,foreignId)).toEqual(foreignBefore);
      await context.setOffline(false);
      await page.reload({waitUntil:'domcontentloaded'});
      await expect.poll(()=>page.evaluate(()=>TravelMateBudgetRead.snapshot()?.currency)).toBe('JPY');
      expect(await stored(page,ownerId)).toMatchObject(expected);
      if(cachedRate){
        const reopened=await openForm(page);
        await expect(reopened.locator('[data-b40-field="budgetAmount"]')).toHaveValue('10001');
      }
      const leftOwnerPage=page.waitForURL(url=>url.pathname!=='/trip/custom/index.html');
      await page.evaluate(()=>tm98OwnedTripAuth.switchToForeign());
      await leftOwnerPage;
      await expect(page.getByRole('button',{name:'אפשרויות תקציב',exact:true})).toBeHidden();
      await page.goto(route(foreignId),{waitUntil:'domcontentloaded'});
      await expect.poll(()=>page.evaluate(()=>TravelMateBudgetRead.snapshot()?.currency)).toBe('JPY');
      await expect.poll(()=>page.evaluate(()=>TravelMateBudgetRead.snapshot()?.ownerId)).toBe(foreignId);
      await expect(page.getByRole('button',{name:'אפשרויות תקציב',exact:true})).toBeVisible();
      expect(await stored(page,foreignId)).toMatchObject({budget:3100});
      expect(await stored(page,ownerId)).toMatchObject(expected);
      expect(errors).toEqual([]);
    });
  });
}
