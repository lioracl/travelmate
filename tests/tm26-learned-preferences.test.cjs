'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

function api() {
  const window = { dispatchEvent() {} };
  const source = fs.readFileSync('assets/learned-preferences.js', 'utf8');
  vm.runInNewContext(source, { window, CustomEvent: class {} });
  return window.TravelMateLearnedPreferences;
}
const row = (id, category = 'museum', ownerId = 'owner') => ({
  id, ownerId, activities: [{ id: 'activity-' + id, category, done: true }]
});
const culture = (trips) => api().buildCrossTripSuggestions(trips, 'owner').find(r => r.value === 'culture');

test('duplicate owned trip changes neither confidence nor amount of evidence', () => {
  const a = row('A'), b = row('B'), c = row('C', 'restaurant');
  const ordinary = culture([a, b, c]);
  const repeated = culture([a, b, c, structuredClone(a)]);
  assert.equal(repeated.confidence, ordinary.confidence);
  assert.equal(repeated.evidence.length, 2);
});

test('missing, nonstring and too-long identifiers cannot supply evidence or affect confidence', () => {
  const a = row('A'), b = row('B'), c = row('C', 'restaurant');
  const expected = culture([a, b, c]);
  const repeated = culture([a, b, c, row(undefined), row('  '), row({}), row('L'.repeat(121))]);
  assert.equal(repeated.confidence, expected.confidence);
  assert.equal(repeated.evidence.length, 2);
  assert.equal(culture([a, row(undefined)]), undefined);
});

test('conflicting versions are excluded regardless of input order', () => {
  const a = row('A'), alternate = row('A', 'restaurant'), b = row('B');
  assert.equal(culture([a, alternate, b]), undefined);
  assert.equal(culture([alternate, a, b]), undefined);
});

test('a same-owner tombstone prevents a stale live copy contributing evidence', () => {
  const a = row('A'), retired = { ...a, deletePending: true };
  assert.equal(culture([a, retired, row('B')]), undefined);
  assert.equal(culture([retired, a, row('B')]), undefined);
});

test('foreign duplicate cannot inject or invalidate owner evidence', () => {
  const a = row('A'), b = row('B'), foreign = { ...row('A', 'restaurant', 'other'), deletedAt: '2026-12-20' };
  const result = culture([foreign, a, b]);
  assert.equal(result.confidence, 0.9);
  assert.equal(result.evidence.length, 2);
  assert.deepEqual(Array.from(result.evidence, x => x.sourceTripId).sort(), ['A', 'B']);
  assert.ok(result.evidence.every(x => !Object.hasOwn(x, 'sourceOwnerId')));
});


test('missing stable activity reference never contributes preference evidence', () => {
  const a = row('A'), b = row('B');
  for (const bad of ['  ', {}, 'x'.repeat(161)]) {
    a.activities[0].id = bad;
    assert.equal(culture([a, b]), undefined);
  }
});

test('legacy safe integer trip and place identifiers remain stable references', () => {
  const a = { id: 42, ownerId: 'owner', savedPlaces: [{ id: 7, category: 'museum', done: true }] };
  const suggestion = culture([a, { ...a, id: '42' }, row('B')]);
  assert.equal(suggestion.confidence, 0.9);
  const legacy = suggestion.evidence.find(evidence => evidence.sourceTripId === '42');
  assert.ok(legacy);
  assert.equal(legacy.eventRef, '7');
});
