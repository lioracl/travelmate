'use strict';

const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ORIGIN = 'http://127.0.0.1:47876';
const ROOT = fs.realpathSync.native(path.join(__dirname, '../..'));
const CONFIG_PATH = 'assets/supabase-config.js';
const CONFIG = Buffer.from('window.TRAVELMATE_SUPABASE=Object.freeze({url:"https://travelmate-owner-qa.invalid",publishableKey:"local-qa-fixture",documentBucket:"synthetic-only",receiptFolder:"receipts"});\n');
const paths = Object.freeze(require('./tm98-ci-product-paths.json'));

function gitBlobSHA(bytes) {
  return createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
}

function captureProduct(root = ROOT) {
  if (new Set(paths).size !== 204 || paths.length !== 204) throw Error('TM98_PRODUCT_PATHS');
  const tree = execFileSync('git', ['-C', root, 'ls-tree', '-rz', 'HEAD'], {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }
  });
  const tracked = new Map();
  for (const row of tree.split('\0')) {
    if (!row) continue;
    const columns = /^(100644|100755) blob ([a-f0-9]{40})\t([^\r\n]+)$/.exec(row);
    if (columns) tracked.set(columns[3], columns[2]);
  }
  const snapshot = new Map();
  for (const name of paths) {
    if (!tracked.has(name)) throw Error('TM98_UNTRACKED_ASSET ' + name);
    const file = path.join(root, ...name.split('/'));
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.nlink !== 1 || fs.realpathSync.native(file) !== file) throw Error('TM98_ASSET_PATH ' + name);
    const bytes = fs.readFileSync(file);
    if (gitBlobSHA(bytes) !== tracked.get(name)) throw Error('TM98_ASSET_BYTES ' + name);
    snapshot.set(name, bytes);
  }
  return snapshot;
}

const headers = Object.freeze({
  'Cache-Control':'no-store',
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff',
  'Permissions-Policy':'geolocation=(), microphone=(), camera=()',
  'Content-Security-Policy':"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-src 'none'"
});
const types = {
  '.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css',
  '.json':'application/json','.webmanifest':'application/manifest+json',
  '.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.woff2':'font/woff2'
};

function resolveProduct(raw, snapshot) {
  let url, name;
  try {
    url = new URL(raw);
    name = decodeURIComponent(url.pathname).replace(/^\//,'');
  } catch {
    return null;
  }
  if (url.origin !== ORIGIN || url.username || url.password) return null;
  if (!name || name.endsWith('/')) name += 'index.html';
  if (name.includes('\\') || name.split('/').some(part => part === '.' || part === '..')) return null;
  // The provider configuration is synthetic only, as in the protected VM fixture.
  if (name === CONFIG_PATH) return { name, body: CONFIG };
  if (!snapshot.has(name)) return null;
  return { name, body: snapshot.get(name) };
}

function accountFixtureResponse(body) {
  return { headers, contentType:'text/html; charset=utf-8', body };
}

function makeLocalHandler(snapshot) {
  return async route => {
    const request = route.request();
    const product = resolveProduct(request.url(), snapshot);
    if (request.method() !== 'GET' || !product) return route.abort('blockedbyclient');
    return route.fulfill({
      headers, body:product.body, contentType:types[path.extname(product.name)] || 'application/octet-stream'
    });
  };
}

function safeChromiumCommand(args) {
  return Array.isArray(args) && args.includes('--remote-debugging-pipe') &&
    args.includes('--enable-automation') && !args.some(value =>
      /^--(?:no-sandbox|disable-sandbox|single-process|disable-gpu-sandbox|disable-renderer-sandbox|no-zygote-sandbox|disable-seccomp-filter-sandbox)(?:=|$)/i.test(value));
}

module.exports = { ORIGIN, ROOT, accountFixtureResponse, captureProduct, makeLocalHandler, resolveProduct, safeChromiumCommand };
