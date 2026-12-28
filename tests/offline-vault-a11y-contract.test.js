'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

const sw = read('sw.js');
const vault = read('assets/document-vault.js');
const brief = read('assets/today-brief.js');

test('offline core includes release-critical Overview lazy assets', () => {
  ['trip-intelligence.css', 'today-activities.css', 'today-activities.js', 'weather-widget.js'].forEach(asset => {
    assert.match(sw, new RegExp("'\\./assets/" + asset.replace('.', '\\.') + "'"));
  });
});

test('Trip Health Check verifies local trip and cache instead of service-worker control alone', async () => {
  // The controlling worker names its cache. A hit in another build cannot prove readiness.
  const offline = brief.slice(brief.indexOf('async function offline('), brief.indexOf('function weather()'));
  const sha = '20261015-03', cacheRevision = 'travelmate-smart-v266-' + sha;
  for (const state of ['absent trip', 'different build only', 'current']) {
    const calls = [];
    const w = {
      location: {href: 'https://synthetic.invalid/trip/custom/index.html?id=T&owner=A'},
      TravelMateTripStore: {getTrip(id, owner) {
        calls.push([id, owner]);
        return state === 'absent trip' ? null : {id, ownerId: owner};
      }},
      navigator: {serviceWorker: {controller: {postMessage(request, [port]) {
        calls.push(request.type);
        port.reply({data:{sha, cacheRevision}});
      }}}},
      MessageChannel: class {
        port1 = {close() {}};
        port2 = {reply: event => this.port1.onmessage(event), close() {}};
      },
      caches: {async match(entry, options) {
        calls.push([entry, options.cacheName, options.ignoreSearch]);
        return options.cacheName !== cacheRevision || state === 'current' ? {ok:true} : undefined;
      }}
    };
    const run = require('node:vm').runInNewContext(offline + '\noffline', {w, URL, setTimeout, clearTimeout});
    const result = await run({id:'T',ownerId:'A'});
    assert.equal(result.ready, state === 'current', state);
    const expected = [['T', 'A']];
    if (state !== 'absent trip') expected.push('GET_BUILD',
      ['https://synthetic.invalid/trip/custom/index.html', cacheRevision, true]);
    assert.deepEqual(calls, expected, state);
  }
});

test('Document health comes from the authenticated vault metadata result only', () => {
  assert.match(vault, /delete window\.TravelMateDocumentHealth/);
  assert.match(vault, /TravelMateDocumentHealth = Object\.freeze\(\{ tripId: String\(tripId\), count: documents\.length, loaded: true \}\)/);
  assert.match(brief, /w\.TravelMateDocumentHealth/);
  assert.doesNotMatch(brief, /\['documents','vault','files'\]/);
});

test('vault preview is a labelled modal with keyboard containment and focus restoration', () => {
  assert.match(vault, /setAttribute\('role', 'dialog'\)/);
  assert.match(vault, /setAttribute\('aria-modal', 'true'\)/);
  assert.match(vault, /setAttribute\('aria-labelledby', 'vault-preview-title'\)/);
  assert.match(vault, /event\.key === 'Escape'/);
  assert.match(vault, /event\.key !== 'Tab'/);
  assert.match(vault, /event\.shiftKey && document\.activeElement === first/);
  assert.match(vault, /document\.activeElement === last/);
  assert.match(vault, /document\.body\.appendChild\(preview\);\s*closeButton\.focus\(\)/);
  assert.match(vault, /previouslyFocused\.focus\(\)/);
});
