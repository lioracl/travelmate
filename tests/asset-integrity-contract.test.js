'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '..');
const htmlEntries = [
  'index.html',
  'trip/custom/index.html',
  'trip/italy-2028/index.html',
  'trip/japan-2027/index.html'
];

function localAssetPath(dir, ref) {
  const resolved = fileURLToPath(new URL(ref, pathToFileURL(dir + path.sep)));
  const relative = path.relative(root, resolved);
  assert.ok(relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative),
    'asset reference escapes repository: ' + ref);
  return resolved;
}

function localAssetRefs(source) {
  return [...source.matchAll(/(?:src|href)=["']([^"'#]+)["']/g)]
    .map((match) => match[1])
    .filter((value) => !/^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(value));
}

test('entry points reference existing local assets and one cache version', () => {
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const swVersion = sw.match(/const ASSET_VERSION='([^']+)'/);
  assert.ok(swVersion, 'sw.js must expose ASSET_VERSION');

  for (const entry of htmlEntries) {
    const file = path.join(root, entry);
    const source = fs.readFileSync(file, 'utf8');
    const dir = path.dirname(file);
    const versions = new Set();

    for (const ref of localAssetRefs(source)) {
      const [pathname, query = ''] = ref.split('?');
      assert.ok(fs.existsSync(localAssetPath(dir, pathname)), entry + ' missing asset: ' + ref);
      const version = new URLSearchParams(query).get('v');
      if (version) versions.add(version);
    }

    assert.deepEqual([...versions], [swVersion[1]], entry + ' asset version drifted from sw.js');
  }
});

test('service-worker core paths all exist', () => {
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const paths = [...sw.matchAll(/'\.\/([^']+)'/g)].map((match) => match[1]);
  assert.ok(paths.length > 0, 'service worker core path list is empty');
  for (const item of paths) {
    assert.ok(fs.existsSync(localAssetPath(root, item)), 'service worker missing core path: ' + item);
  }
});

test('dynamic feature-loader assets all exist', () => {
  const app = fs.readFileSync(path.join(root, 'assets/app.js'), 'utf8');
  const names = new Set(
    [...app.matchAll(/['"]([a-z0-9][a-z0-9._-]+\.(?:js|css))['"]/gi)].map((match) => match[1])
  );
  assert.ok(names.size > 0, 'app.js dynamic feature list is empty');
  for (const name of names) {
    const file = name === 'sw.js' ? path.join(root, name) : path.join(root, 'assets', name);
    assert.ok(fs.existsSync(file), 'dynamic feature asset missing: ' + name);
  }
});

test('retired duplicate style layers stay removed', () => {
  for (const file of ['contrast-core.css', 'contrast-detail.css', 'contrast-final.css', 'contrast-view.css', 'place-auto-fill-v2.css']) {
    assert.equal(fs.existsSync(path.join(root, 'assets', file)), false, file + ' must not return');
  }
  const app = fs.readFileSync(path.join(root, 'assets/app.js'), 'utf8');
  assert.doesNotMatch(app, /place-auto-fill-v2\.css/);
});


test('every entry point exposes PWA metadata without waiting for lazy features', () => {
  for (const entry of htmlEntries) {
    const source = fs.readFileSync(path.join(root, entry), 'utf8');
    assert.match(source, /<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">/);
    assert.match(source, /<meta name="theme-color" content="#12383F">/);
    assert.match(source, /<link rel="manifest" href="(?:\.\.\/\.\.\/)?manifest\.webmanifest">/);
  }
});

test('URL-encoded local paths resolve to their real filename without accepting absent assets or escape paths', () => {
  const encoded = 'assets/vendor/rubik/2.300-8b0a1d0f5983/Rubik%5Bwght%5D.ttf';
  const decoded = localAssetPath(root, encoded);
  assert.equal(path.basename(decoded), 'Rubik[wght].ttf');
  assert.ok(fs.existsSync(decoded));
  assert.equal(fs.existsSync(localAssetPath(root, encoded.replace('wght', 'missing'))), false);
  assert.throws(() => localAssetPath(root, '../outside.txt'), /escapes repository/);
});
