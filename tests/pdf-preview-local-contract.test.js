const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const vault = fs.readFileSync(path.join(root, 'assets', 'document-vault.js'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

test('PDF preview admits both pinned same-origin assets and rejects redirects or changed bytes', async () => {
  const vm = require('node:vm');
  const {webcrypto} = require('node:crypto');
  const origin = 'http://127.0.0.1:4173';
  const script = origin + '/assets/document-vault.js?v=fixture';
  const end = vault.indexOf('  async function loadPdfJs(');
  assert.ok(end > 0, 'loadPdfJs follows the asset verifier');
  const loader = vault.slice(end, vault.indexOf('  async function verifyPdfWorker', end));
  const files = [
    ['vendor/pdfjs/pdf.min.js', 'PDF_LIBRARY_SHA256'],
    ['vendor/pdfjs/pdf.worker.min.js', 'PDF_WORKER_SHA256']
  ];
  for (const [file, constant] of files) {
    assert.ok(loader.includes("verifiedPdfAsset('" + file + "', " + constant + ", signal)"));
    const bytes = fs.readFileSync(path.join(root, 'assets', file));
    let fault;
    let calls = 0;
    const source = vault.slice(0, end) + 'return {verify:verifiedPdfAsset,pin:' + constant + '};})();';
    const {verify, pin} = vm.runInNewContext(source, {
      URL, crypto:webcrypto, location:{origin}, document:{baseURI:script, scripts:[{src:script}]},
      async fetch(url, options) {
        calls++;
        assert.equal(url, origin + '/assets/' + file + '?v=fixture');
        assert.equal(options.mode, 'same-origin');
        assert.equal(options.credentials, 'omit');
        assert.equal(options.redirect, 'error');
        const received = Uint8Array.from(bytes);
        if (fault === 'tamper') received[received.length - 1] ^= 1;
        return {ok:true, url, redirected:fault === 'redirect', arrayBuffer:async () => received.buffer};
      }
    });
    const {signal} = new AbortController();
    assert.deepEqual(Buffer.from(await verify(file, pin, signal)), bytes);
    fault = 'tamper';
    await assert.rejects(verify(file, pin, signal), {message:'PDF_ASSET_INTEGRITY'});
    fault = 'redirect';
    await assert.rejects(verify(file, pin, signal), {message:'PDF_ASSET_UNAVAILABLE'});
    await assert.rejects(verify('https://fixture.invalid/pdf.js', pin, signal), {message:'PDF_ASSET_ORIGIN'});
    assert.equal(calls, 3, 'no fallback or cross-origin request is made');
  }
});

test('vendored PDF.js files exist and are non-trivial', () => {
  const lib = path.join(root, 'assets', 'vendor', 'pdfjs', 'pdf.min.js');
  const worker = path.join(root, 'assets', 'vendor', 'pdfjs', 'pdf.worker.min.js');
  assert.ok(fs.statSync(lib).size > 100000);
  assert.ok(fs.statSync(worker).size > 500000);
});

test('PDF.js stays local but is cached on demand instead of bloating the install shell', () => {
  const core = sw.match(/const CORE_PATHS=\[[\s\S]*?\];/);
  assert.ok(core);
  assert.doesNotMatch(core[0], /vendor\/pdfjs/);
  assert.match(sw, /const versionedAsset=freshAsset&&url\.searchParams\.has\('v'\)/);
  assert.match(sw, /cacheFirstVersioned\(event\.request,event\)/);
});

test('packaged PDF.js bytes match the same-origin integrity pins', () => {
  const files = [
    ['PDF_LIBRARY_SHA256', 'pdf.min.js'],
    ['PDF_WORKER_SHA256', 'pdf.worker.min.js']
  ];
  for (const [constant, file] of files) {
    const pin = vault.match(new RegExp(`\\b${constant} = '([a-f0-9]{64})'`))?.[1];
    assert.match(pin ?? '', /^[a-f0-9]{64}$/, constant);
    const bytes = fs.readFileSync(path.join(root, 'assets', 'vendor', 'pdfjs', file));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), pin, file);
  }
});
