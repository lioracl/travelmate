const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

test('skip links target focusable main content on every entry point', () => {
  ['index.html','trip/custom/index.html','trip/italy-2028/index.html','trip/japan-2027/index.html'].forEach(file => {
    const html = read(file);
    assert.match(html, /class="tm-skip-link" href="#main-content"/);
    assert.match(html, /<main[^>]*tabindex="-1"[^>]*id="main-content"|<main[^>]*id="main-content"[^>]*tabindex="-1"/);
  });
});

test('Mate restores eligible launcher focus after history-backed close', () => {
  const source = read('assets/ai-assistant.js');
  assert.match(source, /history\.back\(\);/);
  assert.match(source, /popstate[\s\S]*?if \(state\.open && !\(history\.state && history\.state\.travelMateOverlay === 'ai'\)\) \{ setOpen\(false, true\); \}/);
  assert.match(source, /else \{ unlockPageScroll\(\); if \(document\.contains\(ui\.orb\)\) restoreNativeFocus\(\); \}/);
  assert.match(source, /token!==mateOpenToken[\s\S]*state\.open\|\|!ui\.panel\.hidden/);
  assert.match(source, /if\(eligible\(ui\.orb\)\)ui\.orb\.focus\(\)/);
});


test('skip-link activation explicitly transfers focus to main content', () => {
  const source = read('assets/app.js');
  assert.match(source, /closest\('\.tm-skip-link\[href="#main-content"\]'\)/);
  assert.match(source, /main\.focus\(\{preventScroll:true\}\)/);
});


test('settings dialog traps focus and restores the launcher', () => {
  const source = read('assets/security-center.js');
  assert.match(source, /dialogReturnFocus = document\.activeElement/);
  assert.match(source, /closeButton\.focus\(\)/);
  assert.match(source, /function trapDialogFocus\(event\)/);
  assert.match(source, /node\?\.isConnected/);
  assert.match(source, /candidates\.find\(available\)\?\.focus\(/);
  assert.match(source, /node\.getBoundingClientRect\(\)/);
  assert.match(source, /querySelector\('\[data-mobile-menu\]'\)/);
  assert.match(source, /matchMedia\('\(max-width: 900px\)'\)\.matches/);
});

test('Weather dialog traps focus and restores the Weather launcher', () => {
  const source = read('assets/weather-widget.js');
  const app = read('assets/app.js');
  assert.match(source, /function weatherFocusable\(ui\)/);
  assert.match(source, /if \(event\.key !== 'Tab'\) return/);
  assert.match(source, /event\.shiftKey[\s\S]*last\.focus\(\)/);
  assert.match(source, /active === last[\s\S]*first\.focus\(\)/);
  assert.match(source, /function close\(ui, restoreFocus\)[\s\S]*ui\.button\.focus\(\)/);
  assert.match(source, /event\.key === 'Escape'[\s\S]*close\(ui\)/);
  assert.match(app, /weatherModal=document\.getElementById\('modal-weather-live'\);if\(!\(weatherModal&&weatherModal\.classList\.contains\('open'\)\)\)closeModal\(\)/);
});

test('generic modal dialogs trap Tab focus without competing with Weather', () => {
  const source = read('assets/app.js');
  assert.match(source, /function modalFocusable\(modal\)/);
  assert.match(source, /function trapGenericModalFocus\(event\)/);
  assert.match(source, /\.modal-backdrop\.open:not\(#modal-weather-live\)/);
  assert.match(source, /event\.shiftKey[\s\S]*last\.focus\(\)/);
  assert.match(source, /active===last[\s\S]*first\.focus\(\)/);
  assert.match(source, /trapGenericModalFocus\(event\);if\(event\.key==='Escape'\)/);
});
