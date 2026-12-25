'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const {
  ORIGIN, captureProduct, makeLocalHandler, resolveProduct, safeChromiumCommand
} = require('./e2e/tm98-ci-transport.cjs');

test('TM98 CI serves only allowlisted bytes in the candidate checkout', () => {
  const product = captureProduct();
  assert.equal(product.size, 204);
  assert.equal(resolveProduct(ORIGIN+'/',product).name,'index.html');
  assert.equal(resolveProduct(ORIGIN+'/trip/custom/?id=sample',product).name,'trip/custom/index.html');
  for (const url of [
    'http://127.0.0.1:4173/index.html','http://example.invalid/index.html',
    'http://synthetic@127.0.0.1:47876/index.html',ORIGIN+'/.git/config',
    ORIGIN+'/assets/%5cindex.html',ORIGIN+'/tests/e2e/tm98-ci-fixture.cjs',
    ORIGIN+'/%00',ORIGIN+'/assets/%zz',ORIGIN+'/%2e%2e%2findex.html'
  ]) assert.equal(resolveProduct(url,product),null,url);
});

test('TM98 CI requires GET, returns synthetic configuration, and preserves response restrictions', async () => {
  const product = captureProduct();
  const route = (url,method) => ({
    request:()=>({url:()=>url,method:()=>method}),
    abort:async reason=>({reason}),
    fulfill:async response=>response
  });
  const handler=makeLocalHandler(product);
  assert.deepEqual(await handler(route(ORIGIN+'/index.html','POST')),{reason:'blockedbyclient'});
  assert.deepEqual(await handler(route('https://example.invalid/assets/supabase-config.js','GET')),{reason:'blockedbyclient'});
  const config=await handler(route(ORIGIN+'/assets/supabase-config.js?v=20261015-03','GET'));
  assert.match(config.body.toString(),/travelmate-owner-qa\.invalid/);
  assert.equal(product.has('assets/supabase-config.js'),false);
  assert.match(config.headers['Content-Security-Policy'],/connect-src 'self'/);
  assert.match(config.headers['Content-Security-Policy'],/frame-src 'none'/);
  assert.equal(config.headers['Permissions-Policy'],'geolocation=(), microphone=(), camera=()');
});

test('TM98 CI rejects unprotected or unverifiable Chromium command lines', () => {
  const safe=['chromium','--enable-automation','--remote-debugging-pipe'];
  assert.equal(safeChromiumCommand(safe),true);
  for(const flag of [
    '--no-sandbox','--disable-sandbox','--single-process','--disable-gpu-sandbox',
    '--disable-renderer-sandbox','--no-zygote-sandbox','--disable-seccomp-filter-sandbox'
  ]) assert.equal(safeChromiumCommand([...safe,flag]),false,flag);
  assert.equal(safeChromiumCommand(['chromium','--remote-debugging-pipe']),false);
  assert.equal(safeChromiumCommand(undefined),false);
});
