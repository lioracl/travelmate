'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { mount } = require('../assets/smart-trip-actions.js');

function node() {
  const attributes = new Map();
  const children = new Map();
  const events = new Map();
  return {
    dataset: {},
    hidden: false,
    innerHTML: '',
    attributes,
    addEventListener(name, fn) { events.set(name, fn); },
    dispatch(name, data = {}) { events.get(name)?.(data); },
    querySelector(selector) { return children.get(selector) ?? null; },
    appendChild(child) {
      const selector = child.dataset.smartDecisions === undefined ? '[data-smart-check]' : '[data-smart-decisions]';
      children.set(selector, child);
      child.remove = () => children.delete(selector);
    },
    setAttribute(key, value) { attributes.set(key, value); },
    removeAttribute(key) { attributes.delete(key); }
  };
}

function harness() {
  let actor = 'A';
  let generation = 1;
  let saves = 0;
  const plan = node();
  const card = node();
  const window = node();
  const document = node();
  document.createElement = node;
  document.querySelector = selector => selector === '#plan' ? plan : selector === '[data-smart-trip-mode]' ? card : null;
  plan.prepend = plan.appendChild;
  plan.insertBefore = () => {};
  window.document = document;
  window.navigator = { onLine: false };
  window.location = { pathname: '/trip/custom/', search: '?id=synthetic' };
  window.TravelMateCloud = { currentUserId: () => actor, currentIdentityGeneration: () => generation };
  window.TravelMateTripStore = {
    getRouteTrip: (id, ownerId) => ({ id, ownerId, activities:[], savedPlaces:[] }),
    saveTripFields() { saves++; }
  };
  window.TravelMateSmartTripDecisions = {
    analyze({trip}) {
      return { recommendations:[{
        title: 'synthetic private ' + trip.ownerId, reason: 'review in plan',
        provenance: 'local fixture', confidence: 'high', action: {href:'#plan'}
      }] };
    }
  };
  mount(window);
  return {window,card,check:plan.querySelector('[data-smart-check]'),saves:()=>saves,
    switchActor(newActor) { actor=newActor; generation++; }};
}

test('Smart Trip retires private recommendations when a trip context is invalidated', () => {
  for (const event of ['travelmate:account-context-changed', 'travelmate:home-auth', 'travelmate:trip-write-forbidden']) {
    const h = harness();
    h.check.dispatch('click');
    assert.match(h.card.querySelector('[data-smart-decisions]').innerHTML,/synthetic private A/);
    h.switchActor(event==='travelmate:home-auth' ? '' : 'B');
    h.window.dispatch(event);
    assert.equal(h.card.hidden,true,event);
    assert.equal(h.card.querySelector('[data-smart-decisions]'),null,event+' removes old DOM');
    assert.equal(h.check.attributes.has('aria-controls'),false,event+' removes the retired target');
    assert.equal(h.check.attributes.get('aria-expanded'),'false');
    assert.equal(h.saves(),0);
    h.switchActor('B');
    h.check.dispatch('click');
    const current=h.card.querySelector('[data-smart-decisions]').innerHTML;
    assert.match(current,/synthetic private B/);
    assert.doesNotMatch(current,/synthetic private A/);
    assert.equal(h.saves(),0);
  }
});
