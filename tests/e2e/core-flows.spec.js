const { test, expect } = require('@playwright/test');
const {openOwned,tripRoute,ownerTrip,budgetField,enterExpense,openConverter}=require('./tm98-v121-fixtures.cjs');
const {seedOwnedTrip}=require('./tm98-ci-legacy-sdk.cjs');

function localDateKey(offset) {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-');
}

const trip = {
  id: 'qa-core',
  country: 'Italy',
  city: 'Rome QA',
  start: localDateKey(-1),
  end: localDateKey(3),
  days: 5,
  type: 'סולו',
  budget: 1000,
  budgetUnlimited: false,
  planInitialized: true,
  dayNotes: {},
  savedPlaces: [],
  activities: [],
  expenses: []
};

async function seed(page) {
  await page.addInitScript(value => {
    localStorage.setItem('travelmate-trips', JSON.stringify([value.trip]));
    localStorage.removeItem('travelmate-active-user');
    localStorage.setItem('travelmate-theme', 'light');
    localStorage.setItem('travelmate-accent', 'ocean');
    localStorage.setItem('travelmate-eur-rates:EUR', JSON.stringify({
      rate: 3.72,
      rates: { ILS: 3.72, USD: 1.17, GBP: 0.87, EUR: 1 },
      ilsRates: { ILS: 1, EUR: 3.72, USD: 3.1794871795, GBP: 4.275862069 },
      source: 'QA cache',
      sourceUrl: 'https://example.invalid/',
      date: value.rateDate,
      savedAt: Date.now()
    }));
  }, { trip, rateDate: localDateKey(0) });
}

async function noHorizontalOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2);
}

for (const viewport of [
  { name: 'phone-390', width: 390, height: 844 },
  { name: 'desktop-1440', width: 1440, height: 1000 }
]) {
  test.describe(viewport.name, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('Budget supports unlimited mode and a local expense lifecycle',async({page,context,baseURL})=>{
      const owned={...trip,id:'qa-core-budget',ownerId:'core-budget-A',start:'2026-10-12',end:'2026-10-16',
        budgetCurrency:'EUR',budgetSpecified:true};
      const errors=[];page.on('pageerror',error=>errors.push(String(error)));
      await openOwned(page,baseURL,{trip:owned,view:'budget'});
      await expect(page.locator('[data-b15-spent]')).toBeVisible();
      const converter=await openConverter(page);
      await expect(converter.locator('output')).toBeVisible();
      await page.goto(tripRoute(owned,'budget'),{waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:'אפשרויות תקציב',exact:true}).click();
      const form=page.locator('.b40 form').filter({has:page.locator('[data-b40-field="budgetMode"]')});
      await expect(form).toBeVisible();
      await budgetField(form,'budgetMode').selectOption('unlimited');
      await expect(budgetField(form,'budgetAmount')).toBeDisabled();
      await context.setOffline(true);
      await form.getByRole('button',{name:'שמירת התקציב',exact:true}).click();
      await expect.poll(async()=>(await ownerTrip(page,owned)).budgetUnlimited).toBe(true);
      await enterExpense(page,{amount:42,currency:'EUR',note:'QA Coffee'});
      await expect.poll(async()=>(await ownerTrip(page,owned)).expenses).toEqual([
        expect.objectContaining({note:'QA Coffee',amount:42,currency:'EUR'})]);
      expect((await ownerTrip(page,owned)).budget).toBe(1000);
      await context.setOffline(false);
      await page.reload({waitUntil:'domcontentloaded'});
      await page.locator('[data-b15-action="list"]').click();
      await expect(page.getByRole('region',{name:'רשימת הוצאות'})).toContainText('QA Coffee');
      expect(await noHorizontalOverflow(page)).toBeTruthy();
      expect(errors).toEqual([]);
    });

    test('Documents loads its vault shell and category filtering without authentication', async ({page:templatePage,browser,baseURL}) => {
      const isolation=await browser.newContext({baseURL,viewport:templatePage.viewportSize(),
        locale:'he-IL',timezoneId:'Asia/Jerusalem',serviceWorkers:'block'});
      const page=await isolation.newPage();
      try{
        const pageErrors=[];
        page.on('pageerror',error=>pageErrors.push(String(error)));
        await page.route('**/*',route=>{
          const request=new URL(route.request().url());
          if(request.origin!==baseURL)return route.abort();
          if(request.pathname==='/assets/supabase-config.js')return route.fulfill({contentType:'application/javascript',
            body:'window.TRAVELMATE_SUPABASE=Object.freeze('+JSON.stringify({url:baseURL,publishableKey:'synthetic-local-fixture'})+');'});
          return route.continue();
        });
        const owned={...trip,id:'qa-core-vault',ownerId:'vault-A',city:'QA',country:'Italy',
          start:'2026-10-12',end:'2026-10-15',days:4,activities:[],savedPlaces:[],expenses:[]};
        const foreign={...owned,ownerId:'vault-B'};
        await page.goto('/trip/custom/index.html?id='+owned.id+'&view=documents',{waitUntil:'domcontentloaded'});
        await expect(page.locator('[data-v40-admission]')).toContainText('הכספת אינה זמינה');
        await expect(page.locator('[data-v40-document-mode="product"]')).toHaveCount(0);
        await expect(page.locator('.v40-search-categories')).toHaveCount(0);
        await expect(page.getByText('A QA Insurance',{exact:true})).toHaveCount(0);
        await expect(page.getByText('A QA Flight',{exact:true})).toHaveCount(0);
        await seedOwnedTrip(page,{origin:baseURL,trip:owned,foreign,allowForeignRoute:true,instant:'2026-10-13T08:00:00Z',
          vaultIndex:{'vault-A':[{name:'A QA Insurance',category:'ביטוח'},{name:'A QA Flight',category:'טיסות'}],
            'vault-B':[{name:'B QA Hotel',category:'מלונות'}]}});
        const vault=page.locator('[data-v40-document-mode="product"]');
        async function unlock(owner){
          await page.goto(tripRoute(owner,'documents'),{waitUntil:'domcontentloaded'});
          await expect.poll(()=>page.evaluate(()=>window.TravelMateVaultSearch?.isAvailable())).toBe(true);
          await expect(vault).toHaveAttribute('data-wave-screen','16');
          await vault.getByRole('button',{name:'חיפוש וקטגוריות',exact:true}).click();
          await expect(vault).toHaveAttribute('data-wave-screen','35');
          const secret=owner.ownerId==='vault-A'?'Vault synthetic A fixture only':'Vault synthetic B fixture only';
          await vault.locator('[name="indexPassword"]').fill(secret);
          await vault.locator('[name="indexConfirmation"]').fill(secret);
          await vault.getByRole('button',{name:'אתחול אינדקס ריק',exact:true}).click();
          await expect(vault.getByRole('button',{name:'פתיחת החיפוש',exact:true})).toBeVisible();
          await vault.locator('[name="indexPassword"]').fill(secret);
          await vault.getByRole('button',{name:'פתיחת החיפוש',exact:true}).click();
          await expect(vault).toHaveAttribute('data-wave-screen','69');
        }
        await unlock(owned);
        const insurance=vault.getByRole('button',{name:'ביטוח',exact:true});
        await expect(vault.locator('[data-v40-index-result]')).toHaveCount(2);
        await insurance.click();
        await expect(insurance).toHaveAttribute('aria-pressed','true');
        await expect(vault.locator('[data-v40-index-result]')).toHaveCount(1);
        await expect(vault.getByText('A QA Insurance',{exact:true})).toBeVisible();
        await expect(vault.getByText('A QA Flight',{exact:true})).toBeHidden();
        await expect(page.getByText('B QA Hotel',{exact:true})).toHaveCount(0);
        const retired=page.waitForURL(url=>url.pathname!=='/trip/custom/index.html');
        await page.evaluate(()=>tm98OwnedTripAuth.switchToForeign());
        await retired;
        await expect(page.getByText('A QA Insurance',{exact:true})).toHaveCount(0);
        await unlock(foreign);
        await expect(vault.getByText('B QA Hotel',{exact:true})).toBeVisible();
        await expect(vault.getByRole('button',{name:'ביטוח',exact:true})).toHaveCount(0);
        await expect(page.getByText('A QA Flight',{exact:true})).toHaveCount(0);
        expect(await noHorizontalOverflow(page)).toBeTruthy();
        expect(pageErrors).toEqual([]);
      }finally{await isolation.close();}
    });

    test('Settings persists display mode and accent choice', async ({ page }) => {
      await seed(page);
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(String(error)));

      await page.goto('/trip/custom/index.html?id=qa-core&view=overview', { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => Boolean(window.TravelMateFeatures && window.TravelMateFeatures.load));
      await page.evaluate(() => window.TravelMateFeatures.load('account'));
      await page.waitForFunction(() => Boolean(window.TravelMateSettings && window.TravelMateSettings.open));
      await page.evaluate(() => window.TravelMateSettings.open());
      const dialog = page.locator('[data-security-dialog]');
      await expect(dialog).toBeVisible();

      await dialog.locator('[data-theme-choice="dark"]').click();
      await dialog.locator('[data-accent-choice="pink"]').click();
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      await expect(page.locator('html')).toHaveAttribute('data-accent', 'pink');

      const stored = await page.evaluate(() => ({
        theme: localStorage.getItem('travelmate-theme'),
        accent: localStorage.getItem('travelmate-accent')
      }));
      expect(stored).toEqual({ theme: 'dark', accent: 'pink' });

      await dialog.locator('[data-security-close]').click();
      await expect(dialog).toBeHidden();
      expect(await noHorizontalOverflow(page)).toBeTruthy();
      expect(pageErrors, pageErrors.join('\n')).toEqual([]);
    });
  });
}
