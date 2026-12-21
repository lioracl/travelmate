'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root,p),'utf8');

test('Prague keeps an optimized card image and a sharper hero image under one owner',()=>{
  const images=read('assets/destination-images.js');
  const redesign=read('assets/trip-redesign.js');
  assert.match(images,/PRAGUE_IMAGE = '[^']*1280px-Prague_castle_panorama\.jpg'/);
  assert.match(images,/PRAGUE_HERO_IMAGE = '[^']*Prague%20castle%20panorama\.jpg'/);
  assert.match(images,/function pragueHeroImage\(\)[\s\S]*max-width: 760px[\s\S]*\? 1200 : 2200/);
  assert.match(images,/element\.classList\.contains\('custom-hero'\)[\s\S]*pragueHeroImage\(\)/);
  assert.doesNotMatch(redesign,/Prague%20castle%20panorama\.jpg|1280px-Prague_castle_panorama/);
  assert.match(images,/travelmate-destination-images-v7/);
});

test('custom trip renders local state before idle cloud hydration',()=>{
  const custom=read('assets/custom-trip.js');
  assert.match(custom,/if \(immediateTrip && !inviteToken\)/);
  assert.match(custom,/window\.travelMateTripReady = Promise\.resolve\(immediateTrip\)/);
  assert.match(custom,/scheduleCloudRefresh\(immediateTrip\)/);
  assert.match(custom,/requestIdleCallback\(run, \{ timeout: 2000 \}\)/);
  assert.match(custom,/resolveCloudTrip\(immediateTrip, inviteToken\)/);
});

test('Overview critical materials and stable dynamic slots exist before first paint',()=>{
  const html=read('trip/custom/index.html');
  for(const css of ['weather-widget.css','trip-intelligence.css','readable-glass.css']){
    assert.match(html,new RegExp('data-travelmate-style="'+css.replace('.','\\.')+'"'));
  }
  assert.match(html,/data-weather-top-widget/);
  const launchers = html.match(/<button\b[^>]*\bdata-ai-shell\b[^>]*>/g) || [];
  assert.equal(launchers.length,1);
  assert.match(launchers[0],/\btype="button"/);
  assert.match(launchers[0],/\baria-labelledby="screen06-mate-label"/);
  assert.match(launchers[0],/\baria-haspopup="dialog"/);
  assert.match(launchers[0],/\baria-expanded="false"/);
  assert.match(html,/<div data-v121-orb-host>[\s\S]*?<\/button><span id="screen06-mate-label">MATE<\/span><\/div>/);
  assert.match(html,/<body\b(?=[^>]*\bclass="tm-new-design")(?=[^>]*\bdata-trip-kind="custom")(?=[^>]*\bdata-screen-id="06")[^>]*>/);
  assert.match(html,/document\.body\.dataset\.tripView=v/);
  assert.doesNotMatch(html,/security-center\.css[^\n]*admin-center\.css/);
  assert.doesNotMatch(html,/security-center\.js[^\n]*admin-center\.js/);
});

test('Weather hydrates its reserved slot and is excluded from generic control height',()=>{
  const weather=read('assets/weather-widget.js');
  const glass=read('assets/readable-glass.css');
  const weatherCss=read('assets/weather-widget.css');
  assert.match(weather,/hero\.querySelector\('\[data-weather-top-widget\]'\)/);
  assert.match(glass,/:is\(button:not\(\.weather-top-widget\),a\[href\]\)\{/);
  assert.match(weatherCss,/white-space:nowrap;overflow:hidden;text-overflow:ellipsis/);
  assert.match(weather,/function scheduleInitialLoad\(ui\)/);
  assert.match(weather,/requestIdleCallback\(run, \{ timeout: 1000 \}\)/);
  assert.match(weather,/scheduleInitialLoad\(ui\)/);
});

test('Mate keeps a lightweight launcher and loads assistant runtime only on intent',()=>{
  const intelligence=read('assets/trip-intelligence.js');
  const app=read('assets/app.js');
  const assistant=read('assets/ai-assistant.js');
  assert.match(intelligence,/document\.querySelector\('\[data-navo-trip-banner\]'\) \|\| document\.createElement\('aside'\)/);
  const launch = intelligence.match(/banner\.querySelector\('\[data-navo-open\]'\)\.addEventListener\('click', async function \(\) \{[\s\S]*?\n      \}\);/);
  assert.ok(launch);
  assert.match(launch[0], /if \(!overviewCurrent\(\) \|\| !currentTrip\(\)\) return;[\s\S]*?await window\.TravelMateFeatures\?\.ensureAssistant\?\.\(\)/);
  assert.match(launch[0], /request !== openRequest[\s\S]*?route !== legacyIdentity[\s\S]*?openSheet/);
  assert.match(app,/function createAssistantShell\(\)/);
  assert.match(app,/loadFeature\('assistant'\)/);
  assert.doesNotMatch(app,/scheduleIdleFeature\('assistant'/);
  assert.match(assistant,/document\.querySelector\('\.ai-orb'\) \|\| document\.createElement\('button'\)/);
});

test('navigation boot uses query-state navigation without legacy hash shield or initial scroll',()=>{
  const navigation=read('assets/navigation-memory.js');
  assert.match(navigation,/history\.scrollRestoration = 'manual'/);
  assert.match(navigation,/searchParams\.set\('view', view \|\| 'overview'\)/);
  assert.match(navigation,/history\.replaceState\(rootState\(\), '', overviewUrl\(\)\)/);
  assert.match(navigation,/armOverviewGuard\(\)/);
  assert.doesNotMatch(navigation,/guardDepth|travelMateTripGuard|armTripShield|restoreProtectedOverview/);
  assert.doesNotMatch(navigation,/scrollIntoView\(\{ behavior: 'smooth'/);
  assert.doesNotMatch(navigation,/location\.hash\.replace/);
});


test('All Trips resolves cloud destination images near the viewport instead of eagerly',()=>{
  const home=read('assets/home.js');
  assert.match(home,/new IntersectionObserver\(function \(entries\)/);
  assert.match(home,/rootMargin: '240px 0px'/);
  assert.match(home,/destinationImageObserver\.observe\(card\)/);
  assert.match(home,/queueDestinationCardImage\(shell, trip\)/);
  assert.match(home,/destinationImageObserver\.unobserve\(card\)/);
});