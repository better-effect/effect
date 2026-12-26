import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { expandInputs, watches } from './support/nx-input-coverage.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const SPEC_READS: readonly string[] = [
  '.oxlintrc.json',
  'tools/config/hooks/hooks.json',
  'tools/lint-local/local.plugin.ts',
];
const RULE_SOURCES = { input: 'production', projects: ['lint', 'kernel'] };
const LINT_BUILD = { projects: ['lint'], target: 'build' };

function recordAt(value: unknown, key: string): Readonly<Record<string, unknown>> {
  const found = isRecord(value) ? value[key] : undefined;
  return isRecord(found) ? found : {};
}

function listAt(value: Readonly<Record<string, unknown>>, key: string): readonly unknown[] {
  const found = value[key];
  return isArray(found) ? found : [];
}

function readJSON(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, file), 'utf8'));
  if (!isRecord(parsed)) assert.fail(`${file} is not a JSON object`);
  return parsed;
}

const nx = readJSON('nx.json');
const targets = recordAt(readJSON('packages/tools/hooks/project.json'), 'targets');
const testTarget = recordAt(targets, 'test');
const defaultInputs = listAt(recordAt(recordAt(nx, 'targetDefaults'), 'test'), 'inputs');
const testInputs = Object.hasOwn(testTarget, 'inputs')
  ? listAt(testTarget, 'inputs')
  : defaultInputs;

describe('the inputs of the test target of tools-hooks', () => {
  it('[HTI-01] the inputs watch each config file that the spec of the hooks reads (valid)', () => {
    const expanded = expandInputs(testInputs, recordAt(nx, 'namedInputs'));
    expect(SPEC_READS.filter((file) => !watches(expanded, file))).toStrictEqual([]);
  });

  it('[HTI-02] the inputs hold the sources of the lint rules and of the kernel (valid)', () => {
    expect(testInputs).toContainEqual(RULE_SOURCES);
  });

  it('[HTI-03] the lint package is built before the tests start (valid)', () => {
    expect(listAt(testTarget, 'dependsOn')).toContainEqual(LINT_BUILD);
  });

  it('[HTI-04] [regression] the target keeps each default test input and its cache (valid)', () => {
    expect(defaultInputs.length).toBeGreaterThan(0);
    expect(testInputs).toEqual(expect.arrayContaining([...defaultInputs]));
    expect(testTarget['cache']).not.toBe(false);
  });

  it('[HTI-05] [regression] the targets are lint and test, and lint names no inputs (valid)', () => {
    expect(Object.keys(targets).toSorted()).toStrictEqual(['lint', 'test']);
    expect(Object.hasOwn(recordAt(targets, 'lint'), 'inputs')).toBe(false);
  });
});
