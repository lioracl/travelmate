'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Frozen asset ceilings from candidate 3167433b866aa995edd2c2db0ffd6cd83e272f0d.
// Assets without a recorded budget, including new assets, have a ceiling of zero.
// Reductions in one asset cannot offset increases in another.
const budgets = Object.freeze({
  "admin-center.css": 4,
  "ai-assistant.css": 14,
  "chat-place-sharing.css": 1,
  "cloud-sync.css": 1,
  "collaboration.css": 6,
  "document-vault.css": 5,
  "home-organizer.css": 2,
  "nearby.css": 5,
  "network-usage.css": 2,
  "place-auto-fill.css": 2,
  "place-planner.css": 3,
  "place-sharing.css": 2,
  "readable-glass.css": 94,
  "security-center.css": 3,
  "theme.css": 14,
  "transport-planner.css": 14,
  "travel-services.css": 2,
  "trip-experience.css": 8,
  "trip-redesign.css": 30,
  "v121-home-account.css": 18,
  "v121-mate-14.css": 1,
  "v121-overview-06.css": 63,
  "v121-plan-activity.css": 20,
  "v121-wave60.css": 2,
  "wizard-destination-02b.css": 3
});

function assertWithinBudget(root) {
  const dir = path.join(root, 'assets');
  const violations = [];
  for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.css')).sort()) {
    const css = fs.readFileSync(path.join(dir, file), 'utf8');
    const count = (css.match(/!important\b/g) || []).length;
    const limit = Object.hasOwn(budgets, file) ? budgets[file] : 0;
    if (count > limit) violations.push(file + ': ' + count + ' > ' + limit);
  }
  assert.deepEqual(violations, [], 'CSS !important surface budgets exceeded');
}

module.exports = {assertWithinBudget};
