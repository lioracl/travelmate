'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function createMapRuntime() {
  const source = fs.readFileSync(path.resolve(__dirname, '../assets/nearby.js'), 'utf8');
  const start = source.indexOf('  async function mountResultMap(');
  const end = source.indexOf('  window.TravelMateNearby =', start);
  assert.ok(start >= 0 && end > start);
  const signals = new Map();
  const deadlines = new Map();
  let serial = 0;
  let removed = 0;
  class MapStub {
    on(event, handler) { signals.set(event, handler); }
    off(event) { signals.delete(event); }
    addControl() {}
    remove() { removed++; signals.clear(); }
  }
  const cssMap = { Map: MapStub, NavigationControl: class {}, AttributionControl: class {} };
  const ctx = {
    navigator: { onLine: true }, document: { createElement: () => ({addEventListener(){},remove(){}}) }, loadMapLibrary: async () => cssMap,
    setTimeout(callback) { deadlines.set(++serial, callback); return serial; },
    clearTimeout(handle) { deadlines.delete(handle); }
  };
  vm.runInNewContext(source.slice(start, end) + ';this.mount=mountResultMap;', ctx);
  const controller = new AbortController();
  const container = { isConnected: true, append() {} };
  const point = { lat: 0, lon: 0 };
  const promise = ctx.mount(container, [], controller.signal, () => true, null, { point, choose() {} });
  return { promise, signals, deadlines, controller, removals: () => removed };
}

test('Nearby keeps the result list available until the map paints', async () => {
  const ui = createMapRuntime();
  let settled = false;
  ui.promise.then(() => { settled = true; }, () => {});
  await new Promise(setImmediate);
  assert.equal(settled, false);
  assert.equal(typeof ui.signals.get('load'), 'function');
  ui.signals.get('load')();
  assert.equal(await ui.promise, true);
  assert.equal(ui.deadlines.size, 0);
});

test('Nearby releases an unpainted map on timeout or cancellation', async () => {
  for (const reason of ['timeout', 'aborted']) {
    const ui = createMapRuntime();
    ui.promise.catch(() => {});
    await new Promise(setImmediate);
    assert.equal(ui.deadlines.size, 1);
    if (reason === 'timeout') ui.deadlines.values().next().value();
    else ui.controller.abort();
    assert.equal(await ui.promise, false);
    assert.equal(ui.removals(), 1);
    assert.equal(ui.deadlines.size, 0);
    ui.controller.abort();
    assert.equal(ui.removals(), 1);
  }
});
