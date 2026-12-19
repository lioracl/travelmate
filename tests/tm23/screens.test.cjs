'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {mount} = require('./runtime.cjs');

const later = () => new Promise(resolve => setImmediate(resolve));
const action = (f,name) => f.doc.body.querySelectorAll('button').find(b => b.dataset.homeAction === name);
function home21(preset, hooks) {
  const f = mount('01',preset);
  Object.assign(f.win.TravelMateHomeOwner,hooks);
  f.onRoute({screen:'21',tripId:'T'});
  return f;
}
test('21-04 | demo requests confirmation and never sends a deletion', async () => {
  let calls = 0;
  const f = home21({}, {isDemonstration:()=>true,remove:()=>assert.fail('no mutation in demo')});
  f.win.confirm = () => {calls++;return true;};
  action(f,'מחיקת טיול').click();
  await later();
  assert.equal(calls,1);
  assert.equal(f.routes.length,0);
});
test('21 | cached view offers no destructive action without a session', () => {
  const f = home21({user:null,tripList:{phase:'offline',showTrips:true}}, {remove:()=>assert.fail()});
  assert.equal(action(f,'מחיקת טיול').disabled,true);
});
test('21 | one delete per visible owner and trip, account transition retires navigation', async () => {
  const pending = Promise.withResolvers(), calls = [];
  const f = home21({}, {remove:(id,scope)=>{calls.push({id,scope});return pending.promise;}});
  const btn = action(f,'מחיקת טיול');
  btn.click();btn.click();
  assert.equal(calls.length,1);
  assert.equal(calls[0].id,'T');
  assert.equal(calls[0].scope.userId,'A');
  assert.equal(calls[0].scope.generation,7);
  assert.equal(calls[0].scope.isCurrent(),true);
  f.refresh();
  assert.equal(action(f,'מחיקת טיול').disabled,true);
  f.x.generation++;
  assert.equal(calls[0].scope.isCurrent(),false);
  pending.resolve(true);await later();
  assert.equal(f.routes.length,0);
});
test('21 | missing lock provides local feedback and a fresh authorized action can finish', async () => {
  let requests = 0;
  const f = home21({}, {remove:async()=>{
    if (++requests===1) throw Object.assign(new Error('internal'),{code:'LOCK_UNAVAILABLE'});
    return true;
  }});
  const control=action(f,'מחיקת טיול');
  control.click();await later();
  assert.ok(f.doc.body.querySelectorAll('p').some(p=>p.textContent.includes('נשמר ללא שינוי')));
  assert.equal(control.disabled,false);
  assert.equal(f.routes.length,0);
  control.click();await later();
  assert.equal(requests,2);
  assert.equal(f.routes[0][0],'01');
});

test('21 | return to the same trip while waiting releases only its new control on rejection', async () => {
  const gate = Promise.withResolvers();
  const f = home21({}, {remove:()=>gate.promise});
  action(f,'מחיקת טיול').click();
  f.onRoute({screen:'21',tripId:'U'});
  assert.equal(action(f,'מחיקת טיול').disabled,false);
  f.onRoute({screen:'21',tripId:'T'});
  const current = action(f,'מחיקת טיול');
  assert.equal(current.disabled,true);
  gate.reject(new Error('TRIP_OWNER_CHANGED'));
  await later();
  assert.equal(current.disabled,false);
  assert.equal(f.routes.length,0);
  assert.equal(f.doc.body.querySelectorAll('p').some(p=>p.textContent.includes('המחיקה לא אושרה')),false);
});
