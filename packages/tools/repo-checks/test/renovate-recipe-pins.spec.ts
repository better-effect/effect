import { readdirSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { readRepoFile } from './support/ci-workflow-test-support.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');

const POLICY = {
  $schema: 'https://docs.renovatebot.com/renovate-schema.json',
  enabledManagers: ['npm'],
  timezone: 'Etc/UTC',
  schedule: ['* 0-5 * * 1'],
  updateNotScheduled: false,
  automerge: false,
  packageRules: [
    { matchPackageNames: ['*'], enabled: false },
    {
      matchFileNames: ['packages/recipes/package.json'],
      matchDepTypes: ['devDependencies'],
      matchDatasources: ['npm'],
      matchCurrentValue: '/^[0-9]+[.][0-9]+[.][0-9]+(-[0-9A-Za-z.-]+)?$/',
      enabled: true,
      rangeStrategy: 'pin',
      groupName: null,
    },
  ],
};

const EXACT_PINS = ['1.2.3', '10.20.30', '1.2.3-rc.1'];

const OTHER_VALUES = ['', '1.2', '^1.2.3', '~1.2.3', 'latest', 'workspace:*', '1.2.3x'];

it('[RNPIN-01] weekly individual recipe pin PRs require manual merge @DL-53', () => {
  assert.ok(
    readdirSync(REPO_ROOT).includes('renovate.json'),
    'the repository root listing should include renovate.json',
  );
  const config: unknown = JSON.parse(readRepoFile('renovate.json'));
  expect(config).toStrictEqual(POLICY);
  assert.ok(isRecord(config));
  const rules: unknown = config['packageRules'];
  assert.ok(Array.isArray(rules));
  const pinRule: unknown = rules[1];
  assert.ok(isRecord(pinRule));
  const currentValue: unknown = pinRule['matchCurrentValue'];
  assert.ok(typeof currentValue === 'string');
  const pattern = new RegExp(currentValue.slice(1, -1));
  expect([...EXACT_PINS, ...OTHER_VALUES].filter((value) => pattern.test(value))).toStrictEqual(
    EXACT_PINS,
  );
});
