const { test, expect } = require('@playwright/test');
const {openOwned,tripRoute,ownerTrip,budgetField,enterExpense,openConverter}=require('./tm98-v121-fixtures.cjs');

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

    test('Documents loads its vault shell and category filtering without authentication', async ({ page }) => {
      await seed(page);
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(String(error)));

      await page.goto('/trip/custom/index.html?id=qa-core&view=documents', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('body')).toHaveAttribute('data-trip-view', 'documents');
      await expect(page.locator('[data-documents-category-nav]')).toBeVisible();
      await expect(page.locator('[data-document-vault]')).toHaveCount(1);

      const insurance = page.locator('[data-document-filter="insurance"]');
      await insurance.click();
      await expect(insurance).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('[data-document-group="insurance"]')).toBeVisible();
      await expect(page.locator('[data-document-group="flights"]')).toBeHidden();

      expect(await noHorizontalOverflow(page)).toBeTruthy();
      expect(pageErrors, pageErrors.join('\n')).toEqual([]);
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
