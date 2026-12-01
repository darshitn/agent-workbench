'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { planRelease } = require('../scripts/site-release.cjs');

test('public landing builds require a version and every platform package', () => {
  const version = '0.2.100';
  const env = { WORKBENCH_SITE_MODE: 'public', WORKBENCH_SITE_VERSION: version };
  const { builds } = planRelease({}, { WORKBENCH_SITE_VERSION: version });
  const files = Object.fromEntries(builds.map(({ file }) => [file, 1024]));
  assert.throws(() => planRelease(files, { WORKBENCH_SITE_MODE: 'public' }), /explicit version/);
  assert.equal(planRelease(files, env).builds.length, 3);
  files[builds[0].file] = 0;
  assert.throws(() => planRelease(files, env), /nonempty desktop packages/);
});

test('local and restricted landing builds report their actual package availability', () => {
  const newer = 'Agent-Workbench-Setup-0.2.10-x64.exe';
  const files = { 'Agent-Workbench-Setup-0.2.9-x64.exe': 512, [newer]: 1024 };
  const local = planRelease(files, {});
  assert.equal(local.version, '0.2.10');
  assert.deepEqual(local.builds.map(({ size }) => size), [1024, 0, 0]);
  const restricted = planRelease(files, { WORKBENCH_GITHUB_REPOSITORY: 'owner/repo' });
  assert.equal(restricted.mode, 'restricted');
  assert.equal(restricted.repository, 'owner/repo');
  assert.ok(restricted.builds.every(({ size }) => size === 0));
});
