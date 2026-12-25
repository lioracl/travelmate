'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const inventory = require('./tm98-ci-inventory.json');

const count = 4;
const fileCounts = new Map();
assert.equal(inventory.length, 305);
assert.equal(new Set(inventory.map(test => test.id)).size, 305);
for (const {file} of inventory) {
  assert.match(file, /^[a-z0-9-]+\.spec\.js$/);
  fileCounts.set(file, (fileCounts.get(file) || 0) + 1);
}

const weights = require('./tm98-ci-run296-weights.json').specMs;
assert.deepEqual(Object.keys(weights).sort(), [...fileCounts.keys()].sort());
assert.ok(Object.values(weights).every(ms => Number.isSafeInteger(ms) && ms > 0));

const historicalSpec = 'pwa-update-lifecycle.spec.js';
const shards = Array.from({length: count}, () => ({files: new Set(), tests: 0, estimatedMs: 0}));
function assign(shard, file) {
  shard.files.add(file);
  shard.tests += fileCounts.get(file);
  shard.estimatedMs += weights[file];
}
// Only shard 1 checks out the full history required by the pinned Preview case.
assign(shards[0], historicalSpec);
const order = [...fileCounts.keys()].filter(file => file !== historicalSpec)
  .sort((a, b) => weights[b] - weights[a] || (a < b ? -1 : 1));
for (const file of order) {
  const shard = shards.reduce((least, next) => next.estimatedMs < least.estimatedMs ? next : least);
  assign(shard, file);
}
assert.ok(shards.every(shard => shard.estimatedMs < 1020000), 'Measured browser plan exceeds the suite budget');

function events(file) {
  return fs.readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line));
}

function verifyPlan(rows, shard, sha) {
  const plan = rows.filter(row => row.type === 'plan');
  assert.equal(plan.length, 1, 'Expected one Playwright discovery plan');
  assert.equal(plan[0].sha, sha);
  const expected = inventory.filter(test => shard.files.has(test.file));
  const index = new Map(expected.map(test => [test.id, test]));
  assert.equal(plan[0].tests.length, index.size, 'Unexpected discovered test count');
  for (const test of plan[0].tests) {
    assert.deepEqual(test, index.get(test.id), `Unexpected or duplicate test: ${test.id}`);
    index.delete(test.id);
  }
  assert.equal(index.size, 0);
}

function reconcile(root, sha) {
  const reports = [];
  for (const [index, shard] of shards.entries()) {
    const directory = path.join(root, `tm98-browser-${index + 1}`);
    const expected = inventory.filter(test => shard.files.has(test.file));
    const report = {shard: index + 1, errors: [], tests: []};
    reports.push(report);
    const starts = new Set();
    const results = new Map();
    const allowed = new Set(expected.map(test => test.id));
    try {
      verifyPlan(events(path.join(directory, 'plan.ndjson')), shard, sha);
      const rows = events(path.join(directory, 'browser.ndjson'));
      verifyPlan(rows, shard, sha);
      const ends = rows.filter(row => row.type === 'end');
      for (const row of rows) {
        if (row.type === 'start' || row.type === 'result') {
          assert.ok(allowed.has(row.id), 'Unexpected result ID');
          assert.equal(row.retry, 0, 'Unexpected retry');
        }
        if (row.type === 'start') {
          assert.ok(!starts.has(row.id), 'Duplicate start');
          starts.add(row.id);
        }
        if (row.type === 'result') {
          assert.ok(!results.has(row.id), 'Duplicate result');
          assert.ok(['passed', 'failed', 'timedOut', 'skipped', 'interrupted'].includes(row.status));
          results.set(row.id, row.status);
        }
        if (row.type === 'runner-error') report.errors.push('Playwright runner error');
      }
      const exit = fs.readFileSync(path.join(directory, 'browser-exit.txt'), 'utf8').trim();
      report.browserExit = Number(exit);
      report.completion = ends[0]?.status || 'no-terminal-event';
      if (exit === '124' || (exit === '137' && ends.length === 0)) report.completion = 'outer-timeout-or-kill';
      if (ends.length !== 1 || ends[0].status !== 'passed' || exit !== '0') {
        report.errors.push(`Unsuccessful browser completion (exit ${exit})`);
      }
      const smoke = JSON.parse(fs.readFileSync(path.join(directory, 'smoke.json'), 'utf8'));
      assert.ok(smoke.sha === sha && smoke.status === 'PASS' && smoke.seccomp && smoke.pidNamespace && smoke.closed);
    } catch (error) {
      report.errors.push(error.message);
    }
    report.tests = expected.map(test => ({
      ...test,
      status: starts.has(test.id) ? (results.get(test.id) || 'interrupted') : 'not-run'
    }));
  }
  const passed = reports.reduce((sum, report) => sum + report.tests.filter(test => test.status === 'passed').length, 0);
  return {sha, total: inventory.length, passed, success: passed === inventory.length && reports.every(report => !report.errors.length), reports};
}

if (require.main === module) {
  const [action, arg, file] = process.argv.slice(2);
  if (action === 'summary') {
    console.log(JSON.stringify(shards.map(({files, tests, estimatedMs}) => ({files: [...files], tests, estimatedMs}))));
  } else if (action === 'aggregate') {
    const result = reconcile(arg, process.env.TM98_CI_SHA);
    fs.writeFileSync(file, JSON.stringify(result, null, 2) + '\n');
    console.log(`${result.passed}/${result.total} verified browser PASS`);
    if (!result.success) process.exitCode = 1;
  } else {
    const shard = shards[Number(arg) - 1];
    assert.ok(shard, 'Invalid shard');
    if (action === 'files') {
      console.log([...shard.files].map(name => `${name.replaceAll('.', '[.]')}$`).join('\n'));
    } else {
      assert.equal(action, 'verify');
      verifyPlan(events(file), shard, process.env.TM98_CI_SHA);
    }
  }
}
