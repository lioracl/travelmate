const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('Preview only carries forward the existing signed OTA on an exact manual deployment', () => {
  const pin = JSON.parse(fs.readFileSync('ota-overlay.json', 'utf8'));
  assert.equal(pin.sha, 'd80d9909e78ffdca831251b514d1a54f11e9118a');
  assert.equal(pin.nativeApiLevel, 2);

  const workflow = fs.readFileSync('.github/workflows/deploy-pages.yml', 'utf8').replace(/\r\n/g, '\n');
  const deployStart = workflow.indexOf('\n  deploy:\n');
  assert(deployStart > 0, 'a separate Preview deploy job is required');
  const verification = workflow.slice(0, deployStart);
  const deployment = workflow.slice(deployStart);
  assert.doesNotMatch(verification, /pages:\s*write|id-token:\s*write|actions\/(?:upload-pages-artifact|deploy-pages)@/);
  assert.doesNotMatch(workflow, /publish-ota\.mjs|stage-native-web\.mjs|TRAVELMATE_OTA_PRIVATE_KEY/);
  assert.match(deployment, /\n    if: github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/preview' && github\.sha == inputs\.preview_sha && github\.run_attempt == 1\n/);
  assert.match(deployment, /\n    needs: verify\n/);

  const carryForward = deployment.indexOf('await stageExistingPreviewOTA');
  const upload = deployment.indexOf('actions/upload-pages-artifact@');
  assert(carryForward >= 0 && carryForward < upload, 'the OTA must be verified before Pages upload');
  const expectedArtifacts = [
    "['ota/latest.json', 2095, '6bd0e4f2ded671520f3e0a900ef764dc23f7ee241d27e69c070dfa1d8b5dd4f9']",
    "[`ota/${priorSha}/manifest.json`, 2095, '6bd0e4f2ded671520f3e0a900ef764dc23f7ee241d27e69c070dfa1d8b5dd4f9']",
    "[`ota/${priorSha}/bundle.zip`, 2758973, '0f2a696b92ae669527ac3fde1a35682d6ee0f8b881f19ba80b2007c5d4081519']",
  ];
  assert.match(deployment, /const priorSha = 'e8513167165b0363a497199e83e176c868173923';/);
  const artifactList = deployment.match(/const existingOTA = \[([\s\S]*?)\n\s*\];/);
  assert(artifactList, 'the existing OTA artifact list is required');
  assert.deepEqual(artifactList[1].trim().split('\n').map(line => line.trim().replace(/,$/, '')), expectedArtifacts);
  assert.match(deployment, /length !== expectedLength \|\| createHash\('sha256'\)\.update\(bytes\)\.digest\('hex'\) !== sha/);
  assert.match(deployment, /writeFileSync\(dest, bytes, \{ flag: 'wx' \}\)/);
});
test('clean publisher does not import native project or execute overlay scripts in PWA',()=>{for(const file of ['android','ios','capacitor.config.json'])assert(!fs.existsSync(file));for(const file of ['index.html','trip/custom/index.html'])assert.doesNotMatch(fs.readFileSync(file,'utf8'),/src=["'][^"']*(?:native-live-update|native-widget-snapshot|budget-widget-actions)\.js/);});
