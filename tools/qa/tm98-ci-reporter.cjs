'use strict';
const fs = require('node:fs');
const path = require('node:path');

class EvidenceReporter {
  constructor() {
    this.events = process.env.TM98_EVENT_FILE;
  }

  write(event) {
    fs.appendFileSync(this.events, JSON.stringify(event) + '\n');
  }

  onBegin(_config, suite) {
    this.write({
      type: 'plan',
      sha: process.env.TM98_CI_SHA,
      tests: suite.allTests().map(test => ({
        id: test.id,
        file: path.basename(test.location.file),
        title: test.title
      }))
    });
  }

  onTestBegin(test, result) {
    this.write({type: 'start', id: test.id, retry: result.retry});
  }

  onTestEnd(test, result) {
    this.write({type: 'result', id: test.id, status: result.status, retry: result.retry, duration: result.duration});
  }

  onError(error) {
    this.write({type: 'runner-error', file: error.location && path.basename(error.location.file), line: error.location?.line});
  }

  onEnd(result) {
    this.write({type: 'end', status: result.status});
  }

  printsToStdio() {
    return false;
  }
}

module.exports = EvidenceReporter;
