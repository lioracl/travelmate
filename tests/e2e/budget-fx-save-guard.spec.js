'use strict';
const {test,expect}=require('@playwright/test');
const {seedOwnedTrip}=require('./tm98-ci-legacy-sdk.cjs');

const id='qa-budget-fx', ownerId='budget-fx-QA-A';
const initialFx={enteredAmount:500,enteredCurrency:'EUR',storedCurrency:'EUR',source:'identity',stale:false};
const instant='2026-10-13T09:00:00Z';
const quote={currency:'CZK',base:'EUR',rates:{EUR:1,CZK:25,ILS:3.7},
  source:'Controlled FX mock',sourceUrl:'https://example.invalid/fx',date:'2026-10-11'};

async function seed(page,baseURL,theme,currency,quoted){
  const trip={id,ownerId,country:currency==='EUR'?'Italy':'Czechia',city:'Controlled Budget QA',start:'2026-10-11',
    end:'2026-10-15',days:5,type:'solo',budget:500,budgetSpecified:false,budgetUnlimited:true,budgetFx:initialFx,
    budgetCurrency:currency,activities:[],expenses:[],savedPlaces:[],planInitialized:true};
  await page.route('**/*',request=>new URL(request.request().url()).origin===baseURL?request.continue():request.abort());
  await seedOwnedTrip(page,{origin:baseURL,trip,foreign:{...trip,ownerId:'budget-fx-QA-B'},quote:quoted?quote:undefined,instant});
  await page.addInitScript(theme=>localStorage.setItem('travelmate-theme',theme),theme);
  await page.goto('/trip/custom/index.html?'+new URLSearchParams({id,owner:ownerId,view:'budget'}),{waitUntil:'domcontentloaded'});
  await expect.poll(()=>page.evaluate(()=>TravelMateCloud.currentUserId())).toBe(ownerId);
  const settings=page.getByRole('button',{name:'אפשרויות תקציב',exact:true});
  await expect(settings).toBeVisible();
  if(quoted)await expect.poll(()=>page.evaluate(()=>TravelMateBudgetRead.snapshot()?.fxQuoteStatus)).toBe('current');
  await settings.click();
  const form=page.locator('.b40 form').filter({has:page.locator('[data-b40-field="budgetMode"]')});
  await expect(form).toBeVisible();
  await form.locator('[data-b40-field="budgetMode"]').selectOption('amount');
  return form;
}

function canonical(page){
  return page.evaluate(({ownerId,id})=>JSON.parse(localStorage.getItem('travelmate-trips-user:'+ownerId)||'[]')
    .find(row=>row.id===id),{ownerId,id});
}

for(const width of [360,390,430])for(const theme of ['light','dark']){
  test.describe(width+' RTL '+theme,()=>{
    test.use({viewport:{width,height:844}});

    test('missing foreign quote preserves canonical data; unlimited works offline',async({page,baseURL,context})=>{
      const errors=[];page.on('pageerror',error=>errors.push(String(error)));
      const form=await seed(page,baseURL,theme,'CZK',false);
      const input=form.locator('[data-b40-field="budgetAmount"]');
      const submit=form.getByRole('button',{name:'שמירת התקציב',exact:true});
      await input.fill('250');
      await submit.click();
      await expect(page.locator('#b40-status')).toContainText('דורשת שער המרה מאומת');
      const before=await canonical(page);
      expect(before).toMatchObject({budget:500,budgetUnlimited:true,budgetFx:initialFx});
      await context.setOffline(true);
      await form.locator('[data-b40-field="budgetMode"]').selectOption('unlimited');
      await submit.click();
      await expect(form).toHaveCount(0);
      expect(await canonical(page)).toMatchObject({budget:500,budgetUnlimited:true,budgetFx:initialFx});
      expect(errors).toEqual([]);
    });

    test('cached quote saves EUR with source/date and survives canonical reload',async({page,baseURL})=>{
      const errors=[];page.on('pageerror',error=>errors.push(String(error)));
      const form=await seed(page,baseURL,theme,'CZK',true);
      const input=form.locator('[data-b40-field="budgetAmount"]');
      const submit=form.getByRole('button',{name:'שמירת התקציב',exact:true});
      const date='2026-10-01';
      await page.evaluate(date=>{
        const key='travelmate-eur-rates:CZK';
        const cache=JSON.parse(localStorage.getItem(key));
        localStorage.setItem(key,JSON.stringify({...cache,date}));
      },date);
      await expect.poll(()=>page.evaluate(()=>TravelMateBudgetRead.snapshot()?.fxQuoteStatus)).toBe('stale');
      await input.fill('250');
      await submit.click();
      await expect(page.locator('#b40-status')).toContainText('דורשת שער המרה מאומת');
      expect(await canonical(page)).toMatchObject({budget:500,budgetUnlimited:true,budgetFx:initialFx});
      await page.evaluate(date=>{
        const key='travelmate-eur-rates:CZK';
        localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)),date}));
      },quote.date);
      await expect.poll(()=>page.evaluate(()=>TravelMateBudgetRead.snapshot()?.fxQuoteStatus)).toBe('current');
      await submit.click();
      await expect.poll(()=>canonical(page)).toMatchObject({budget:10,budgetUnlimited:false,budgetFx:{
        enteredAmount:250,enteredCurrency:'CZK',storedCurrency:'EUR',eurToEnteredCurrencyRate:25,
        source:quote.source,rateDate:quote.date,stale:false
      }});
      const saved=await canonical(page);
      await page.reload({waitUntil:'domcontentloaded'});
      await expect.poll(()=>canonical(page)).toMatchObject({budget:10,budgetFx:saved.budgetFx});
      expect(errors).toEqual([]);
    });

    test('EUR identity offline uses keyboard submit and preserves RTL geometry',async({page,baseURL,context})=>{
      const form=await seed(page,baseURL,theme,'EUR',false);
      const input=form.locator('[data-b40-field="budgetAmount"]');
      await expect(page.locator('html')).toHaveAttribute('dir','rtl');
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2)).toBe(true);
      expect(await input.ariaSnapshot()).toContain('spinbutton');
      await input.focus();await page.keyboard.press('Tab');
      await expect(form.getByRole('button',{name:'שמירת התקציב',exact:true})).toBeFocused();
      await context.setOffline(true);
      await input.fill('125');await input.focus();await page.keyboard.press('Enter');
      await expect.poll(()=>canonical(page)).toMatchObject({budget:125,budgetFx:{source:'identity',stale:false}});
    });
  });
}
