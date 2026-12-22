'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {chromium} = require('playwright');

const launchOptions = {channel: 'chrome', chromiumSandbox: true};
const forbidden = /^--(?:no-sandbox|disable-.*sandbox(?:-for-testing)?|single-process|no-zygote|disable-web-security)(?:=|$)/;

async function run(output, expectedPath) {
  const receipt = {
    sha: process.env.TM98_CI_SHA,
    image: process.env.ImageOS,
    imageVersion: process.env.ImageVersion,
    playwright: require('@playwright/test/package.json').version,
    status: 'FAIL'
  };
  try {
    assert.equal(process.platform, 'linux');
    assert.match(receipt.sha, /^[0-9a-f]{40}$/);
    assert.ok(receipt.image && receipt.imageVersion, 'Missing GitHub runner image identity');
    assert.equal(receipt.playwright, '1.55.0');
    const browser = await chromium.launch({...launchOptions, timeout: 20000});
    try {
      receipt.chrome = browser.version();
      const session = await browser.newBrowserCDPSession();
      try {
        const {arguments: args} = await session.send('Browser.getBrowserCommandLine');
        assert.equal(fs.realpathSync(args[0]), '/opt/google/chrome/chrome');
        assert.ok(!args.some(arg => forbidden.test(arg)), 'Unsafe browser command flags');
        receipt.command = 'vendor Chrome, protected flags';
      } finally {
        await session.detach();
      }
      const context = await browser.newContext({locale: 'en-US'});
      try {
        const sandbox = await context.newPage();
        await sandbox.goto('chrome://sandbox/', {timeout: 10000});
        const rows = await sandbox.locator('tr').allTextContents();
        receipt.seccomp = rows.some(row => /^\s*Seccomp-BPF sandbox\s*Yes\s*$/i.test(row));
        receipt.pidNamespace = rows.some(row => /^\s*PID namespaces\s*Yes\s*$/i.test(row));
        assert.ok(receipt.seccomp && receipt.pidNamespace, 'Renderer sandbox evidence missing');
        const page = await context.newPage();
        await page.route('**/*', route => route.request().url() === 'http://127.0.0.1:4173/tm98-smoke'
          ? route.fulfill({contentType: 'text/html', body: '<p id="probe">protected</p>'})
          : route.abort());
        await page.goto('http://127.0.0.1:4173/tm98-smoke', {timeout: 10000});
        assert.equal(await page.locator('#probe').textContent({timeout: 5000}), 'protected');
      } finally {
        await context.close();
      }
    } finally {
      await browser.close();
    }
    receipt.closed = true;
    if (expectedPath) {
      const expected = JSON.parse(fs.readFileSync(expectedPath, 'utf8'));
      assert.equal(expected.status, 'PASS');
      for (const key of ['sha', 'image', 'imageVersion', 'chrome', 'playwright']) {
        assert.equal(receipt[key], expected[key], `Runner differs from central smoke: ${key}`);
      }
    }
    receipt.status = 'PASS';
  } finally {
    fs.writeFileSync(output, JSON.stringify(receipt, null, 2) + '\n');
  }
}

run(process.argv[2], process.argv[3]).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
