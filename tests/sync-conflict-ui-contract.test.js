'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');

function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

test('custom trip exposes a dedicated accessible sync conflict banner', () => {
  const html = read('trip/custom/index.html');
  assert.match(html, /sync-status\.css\?v=20261015-03/);
  assert.match(html, /data-sync-conflict[^>]*role="status"[^>]*aria-live="polite"/);
  assert.match(html, /data-sync-use-cloud/);
  assert.match(html, /data-sync-keep-local/);
});

test('custom trip conflict actions delegate to Trip Store resolution', () => {
  const source = read('assets/custom-trip.js');
  assert.match(source, /store\.resolveConflict\(trip\.id, strategy, trip\.ownerId\)/);
  assert.match(source, /resolveVisibleConflict\('cloud'\)/);
  assert.match(source, /resolveVisibleConflict\('local'\)/);
  assert.match(source, /syncStatus \|\| ''\) === 'conflict'/);
});

test('sync conflict styling is isolated and does not add important escalation', () => {
  const css = read('assets/sync-status.css');
  assert.match(css, /\.trip-sync-conflict-banner/);
  assert.match(css, /data-sync-conflict-visible="true"/);
  assert.doesNotMatch(css, /!important/);
});

test('viewer write rejection exposes a transient accessible read-only notice', () => {
  const html = read('trip/custom/index.html');
  const source = read('assets/custom-trip.js');
  const css = read('assets/sync-status.css');
  assert.match(html, /data-sync-write-notice[^>]*role="status"[^>]*aria-live="polite"[^>]*hidden/);
  const from=source.indexOf('  function armWriteNotice(');
  const end=source.indexOf('\n})();',from);
  assert.ok(from>=0 && end>from);
  const notice={hidden:true}, delays=[], cancelled=[], listeners=new Map();
  let refreshes=0;
  const context={
    tripEpoch:1,writeForbiddenNoticeTimer:0,cancelNoticeExpiry:null,
    window:{addEventListener:(name,handler)=>listeners.set(name,handler)},
    document:{querySelector:selector=>selector==='[data-sync-write-notice]'?notice:null},
    localTrip:()=>({id:'shared-id',ownerId:'A'}), currentTripContext:()=>true,
    refreshOverviewFromStore:()=>{refreshes++;},
    setTimeout(callback,ms){delays.push({callback,ms});return delays.length;},
    clearTimeout:id=>cancelled.push(id)
  };
  vm.runInNewContext(source.slice(from,end),context);
  const emit=listeners.get('travelmate:trip-write-forbidden');
  assert.equal(typeof emit,'function');
  emit({detail:{id:'some-other-trip',ownerId:'A'}});
  emit({detail:{id:'shared-id',ownerId:'B'}});
  assert.equal(notice.hidden,true);
  assert.equal(refreshes,0);
  assert.equal(delays.length,0);

  emit({detail:{id:'shared-id',ownerId:'A'}});
  assert.equal(notice.hidden,false);
  assert.equal(refreshes,1);
  assert.equal(delays[0].ms,6500);
  delays[0].callback();
  assert.equal(notice.hidden,true);

  emit({detail:{id:'shared-id',ownerId:'A'}});
  context.tripEpoch++;
  emit({detail:{id:'shared-id',ownerId:'A'}});
  assert.equal(notice.hidden,false);
  assert.ok(cancelled.includes(2));
  delays[1].callback();
  assert.equal(notice.hidden,false);
  delays[2].callback();
  assert.equal(notice.hidden,true);
  assert.match(css, /\.trip-sync-write-notice/);
  assert.doesNotMatch(css, /\.trip-sync-write-notice[^}]*!important/);
});