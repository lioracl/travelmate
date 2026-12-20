'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const profileContract=read('docs/PERSONAL_TRAVEL_INTELLIGENCE_CONTRACT_20261001.md');
const analyticsContract=read('docs/TRIP_ANALYTICS_CONTRACT_20261001.md');
const profile=read('assets/user-profile.js');
const assistant=read('assets/ai-assistant.js');
const tripContext=read('assets/trip-context.js');
const replay=read('assets/trip-replay.js');
const intelligence=read('assets/trip-intelligence.js');
const cloudSync=read('assets/cloud-sync.js');
const wizard=read('assets/profile-wizard.js');
const vm=require('node:vm');


test('personal intelligence contract separates declared and learned preferences',()=>{
 assert.match(profileContract,/Declared preferences/);
 assert.match(profileContract,/Learned inferences/);
 assert.match(profileContract,/proposed\/confirmed\/rejected\/expired/);
 assert.match(profileContract,/review, correction, deletion/);
 assert.match(profileContract,/Sensitive\/private data/);
});
test('Profile Lite remains the canonical identity source',()=>{
 assert.match(profile,/window\.TravelMateUserProfile/);
 assert.match(profile,/fromUser:fromUser/);
 assert.match(profile,/initials:initials/);
 assert.match(profile,/avatarUrl:avatarUrl/);
 assert.match(profile,/greeting:greetingAt/);
});
test('Profile Center exposes only normalized declared travel preference values',()=>{
 // The later canonical Profile 2.0 contract replaces the legacy style selectors.
 const window={dispatchEvent(){}};
 vm.runInNewContext(profile,{window,URL,CustomEvent:function(){},location:{href:'https://example.invalid/'},Date});
 const p=window.TravelMateUserProfile.normalizePreferences({tripStyle:'culture',pace:'intensive',interests:['nature','nature','invalid'],learningEnabled:'yes',profile2:{transport:['transit','invalid']},secret:'not admitted'});
 assert.equal(p.tripStyle,'culture');
 assert.equal(p.pace,'intensive');
 assert.deepEqual(Array.from(p.interests),['nature']);
 assert.deepEqual(Array.from(p.profile2.transport),['transit']);
 assert.equal(p.learningEnabled,false);
 assert.equal(Object.hasOwn(p,'secret'),false);
 assert.match(cloudSync,/patch\.travelmate_preferences=window\.TravelMateUserProfile\.normalizePreferences\(preferences\)/);
 assert.match(wizard,/updatePreferencesForOwner/);
 assert.match(wizard,/data-traveler-reset/);
});
test('current Mate context keeps a bounded trip allowlist',()=>{
 assert.match(assistant,/expenseSummary: summarizeExpenses\(trip\.expenses\)/);
 assert.match(assistant,/activities: currentContextRows\(trip\.activities,trip\)\.slice\(0, 40\)/);
 assert.match(assistant,/savedPlaces: currentContextRows\(trip\.savedPlaces,trip\)\.slice\(0, 30\)/);
 assert.doesNotMatch(assistant,/expenseSummary:[^\n]*(merchant|receipt|note)/i);
});
test('Trip Analytics contract requires explicit confidence states',()=>{
 assert.match(analyticsContract,/confirmed/);
 assert.match(analyticsContract,/estimated/);
 assert.match(analyticsContract,/unknown/);
 assert.match(analyticsContract,/Never label a geographic estimate as/);
});
test('Trip Context is the authoritative itinerary travel estimator',()=>{
 assert.match(tripContext,/function distanceKm\(/);
 assert.match(tripContext,/function estimateTravelMinutes\(/);
 assert.match(tripContext,/source:'manual'/);
 assert.match(tripContext,/source:'estimate'/);
 assert.match(tripContext,/window\.TravelMateTripContext/);
});
test('Trip Replay remains the source for completed versus saved-only semantics',()=>{
 assert.match(replay,/function completedItems\(/);
 assert.match(replay,/function unscheduledSavedCount\(/);
 assert.match(replay,/savedOnly:unscheduledSavedCount\(current\)/);
 assert.match(replay,/פריט נחשב ביקור רק אם סומן כהושלם/);
});
test('Mate trip intelligence accepts explicit trip preferences without creating a profile store',()=>{
 assert.match(intelligence,/preferences: Array\.isArray\(input\.preferences\)/);
 assert.doesNotMatch(intelligence,/localStorage\.setItem\([^\n]*(preference|profile)/i);
});
