'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
function read(relative) { return fs.readFileSync(path.join(root, relative), 'utf8'); }

const html = read('trip/custom/index.html');
const custom = read('assets/custom-trip.js');
const native = read('assets/v121-overview-06.js');
const css = read('assets/trip-redesign.css');

test('Overview V2 exposes exactly four control-center status cards', () => {
  const section = html.match(/<section class="trip-overview-summary overview-control-center"[^>]*>[\s\S]*?<\/section>/);
  assert.ok(section, 'Overview control center must exist');
  const cards = Array.from(section[0].matchAll(/data-overview-(next|budget|lodging|attention)(?:>|\s)/g), m => m[1]);
  assert.deepEqual(cards, ['budget', 'next', 'attention', 'lodging']);
});

test('Overview V2 uses lightweight trip data instead of eager-loading heavy features', () => {
  assert.match(custom, /function renderOverviewControlCenter\(trip\)/);
  assert.match(custom, /function nextOverviewItem\(trip, now\)/);
  assert.match(custom, /function overviewLodging\(trip\)/);
  assert.match(custom, /function renderOverviewBudget\(root,trip\)/);
  assert.doesNotMatch(custom, /TravelMateFeatures\.load\('budget'\)/);
  assert.doesNotMatch(custom, /TravelMateFeatures\.load\('plan'\)/);
});

test('Overview budget summary supports limited and unlimited modes', () => {
  assert.match(custom, /model\.mode==='unlimited'/);
  assert.match(custom, /model\.mode==='unset'/);
  assert.match(custom, /Number\.isFinite\(model\.limit\)/);
  assert.match(custom, /ownerBudgetCurrent\(\) && reader\?\.snapshot\(\)/);
  assert.match(custom, /model\.ownerId!==trip\.ownerId \|\| model\.tripId!==String\(trip\.id\)/);
});

test('Overview does not recycle a past item as the next activity', () => {
  assert.match(custom, /return items\.find\(function \(item\) \{[\s\S]*?\}\) \|\| null;/);
});

test('Overview attention state prioritizes missing plan, lodging, then budget setup', () => {
  const plan = custom.indexOf("attentionTitle.textContent = 'התוכנית עדיין ריקה'");
  const lodging = custom.indexOf("attentionTitle.textContent = 'לא הוגדר מקום לינה'");
  const budget = custom.indexOf("attentionTitle.textContent = 'לא הוגדר מצב תקציב'");
  assert.ok(plan > 0 && lodging > plan && budget > lodging);
});

test('Overview refreshes from canonical trip-store updates', () => {
  assert.match(custom, /function refreshOverviewFromStore\(\)/);
  assert.match(custom, /travelmate:local-trips-updated/);
  assert.match(custom, /travelmate:trip-synced/);
  assert.match(custom, /travelmate:activities-updated/);
  assert.match(custom, /travelmate:places-updated/);
});

test('Native Overview exposes admitted destinations instead of obsolete quick-action duplicates', () => {
  assert.match(html, /data-v121-view="plan"/);
  assert.match(html, /data-v121-view="places"/);
  assert.match(html, /data-v121-view="budget"/);
  assert.match(html, /data-view="documents"/);
  assert.match(html, /data-v121-more-launch/);
  assert.match(custom, /dataset\.overviewConverterOpen/);
  assert.match(custom, /prepareOverviewConverter\(shortcut\)/);
  assert.match(native, /data-a63-open="46"/);
});

test('Overview V2 control center is responsive and feature scoped', () => {
  assert.match(css, /Overview V2 control center/);
  assert.match(css, /body\[data-trip-view="overview"\] \.overview-control-center/);
  assert.match(css, /grid-template-columns:repeat\(2/);
  assert.match(css, /@media\(max-width:760px\)/);
});

test('Overview Trip Mode keeps an in-progress timed item ahead of the next future item', () => {
  assert.match(custom, /duration: Math\.max\(0, Number\(activity\.duration \|\| 0\)\)/);
  assert.match(custom, /startMinutes <= currentMinutes && currentMinutes < startMinutes \+ item\.duration/);
  assert.match(custom, /isNow: true, endTime: overviewClockValue/);
  assert.match(html, /data-overview-next-label/);
  assert.match(custom, /nextLabel\.textContent = next\.isNow \? 'עכשיו' : 'הבא בתוכנית'/);
  assert.match(custom, /next\.isNow \? 'עד ' \+ next\.endTime/);
});
