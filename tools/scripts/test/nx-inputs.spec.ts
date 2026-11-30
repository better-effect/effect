/*
Feature: Nx cache inputs of tools:test (tools/project.json, nx.json)
  As a maintainer who gates on `pnpm nx run-many -t test`
  I want tools:test to be re-run whenever a file its specs read changes
  So that a stale cache entry never hides a failing spec (T-1260: lint-parity stayed "green" from cache after
  migrate-gen changed in packages/lint, because tools has no Nx project dependencies and only hashed tools/**)

  The tools specs read other projects and repo files by path, not through imports Nx can see: packages/<name>/src and
  packages/lint/presets (lint-parity, migration-guide, behaviour-coverage), docs (migration guide, ledgers) and the
  host CLIs installed from pnpm-lock.yaml.

  Scenario: the effective tools:test inputs cover every path the tools specs read
    Given the tools test target inputs (project override, else nx.json targetDefaults.test)
    Then they keep "default" and include the all-files globs of {workspaceRoot}/packages and {workspaceRoot}/docs, and {workspaceRoot}/pnpm-lock.yaml
  Scenario: the nx.json targetDefaults.test inputs alone miss those paths (invalid: the T-1260 gap)
    Given only nx.json targetDefaults.test inputs
    Then packages, docs and the lockfile are reported missing
  Scenario: tools:test stays cacheable with a well-formed inputs list (exceptional: an override must not disable the cache)
    Given tools/project.json
    Then the test target does not set cache to false and every input is a string or an object

Unit tests are generated from this BDD description.
*/

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const REQUIRED: readonly string[] = [
  'default',
  '{workspaceRoot}/packages/**/*',
  '{workspaceRoot}/docs/**/*',
  '{workspaceRoot}/pnpm-lock.yaml',
];

type Json = Readonly<Record<string, unknown>>;

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readJson(relative: string): Json {
  const parsed: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, relative), 'utf8'));
  if (!isRecord(parsed)) throw new Error(`${relative} is not a JSON object`);
  return parsed;
}

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function inputsOf(target: unknown): readonly unknown[] | undefined {
  const inputs = field(target, 'inputs');
  return Array.isArray(inputs) ? (inputs as readonly unknown[]) : undefined;
}

function missing(inputs: readonly unknown[]): readonly string[] {
  return REQUIRED.filter((entry) => !inputs.includes(entry));
}

const toolsTest = field(field(readJson('tools/project.json'), 'targets'), 'test');
const defaultTest = field(field(readJson('nx.json'), 'targetDefaults'), 'test');

describe('[nx-inputs] tools:test cache inputs', () => {
  it('[nx-inputs] the effective tools:test inputs cover every path the tools specs read', () => {
    const effective = inputsOf(toolsTest) ?? inputsOf(defaultTest) ?? [];
    expect(missing(effective)).toEqual([]);
  });

  it('[nx-inputs] the nx.json targetDefaults.test inputs alone miss those paths', () => {
    expect(missing(inputsOf(defaultTest) ?? [])).toEqual([
      '{workspaceRoot}/packages/**/*',
      '{workspaceRoot}/docs/**/*',
      '{workspaceRoot}/pnpm-lock.yaml',
    ]);
  });

  it('[nx-inputs] tools:test stays cacheable with a well-formed inputs list', () => {
    expect(field(toolsTest, 'cache')).not.toBe(false);
    const inputs = inputsOf(toolsTest) ?? [];
    expect(inputs.every((entry) => typeof entry === 'string' || isRecord(entry))).toBe(true);
  });
});
