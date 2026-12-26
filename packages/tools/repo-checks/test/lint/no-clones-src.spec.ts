import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { REPO_ROOT, SCAN_TIMEOUT_MS, clonePairs, pairsAmong } from '../support/clone-pairs.ts';
import type { ClonePair } from '../support/clone-pairs.ts';

const RULES = 'lint/src/rules';
const pair = (first: string, second: string): ClonePair => ({
  first: `${RULES}/${first}`,
  second: `${RULES}/${second}`,
});

const SLICE_PAIRS: readonly ClonePair[] = [
  pair('explicit-return-type/core-calls.ts', 'no-unlisted-secret.ts'),
  pair('no-ambient-deps.ts', 'no-shared-op-state.ts'),
  pair('no-escaping-lease-value.ts', 'no-manual-release.ts'),
  pair('no-platform-duplicate.ts', 'no-use-in-stream-callback.ts'),
  pair('no-unbounded-repeat.ts', 'no-unfiltered-retry.ts'),
];

type JSONRecord = Readonly<Record<string, unknown>>;

const isJSON = (value: unknown): value is JSONRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);

function jsonAt(value: unknown, field: string): JSONRecord {
  assert(isJSON(value), `${field} is no object`);
  return value;
}

function listAt(value: unknown, field: string): readonly unknown[] {
  assert(isList(value), `${field} is no list`);
  return value;
}

function textAt(value: unknown, field: string): string {
  assert(!(typeof value !== 'string'), `${field} is no string`);
  return value;
}

function readSettings(file: string): JSONRecord {
  const parsed: unknown = JSON.parse(readFileSync(join(REPO_ROOT, file), 'utf8'));
  return jsonAt(parsed, file);
}

function scannedInputs(): readonly string[] {
  const settings = readSettings('.jscpd.json');
  const pattern = textAt(settings['pattern'], '.jscpd.json pattern');
  return listAt(settings['path'], '.jscpd.json path').map(
    (path) => `{workspaceRoot}/${textAt(path, '.jscpd.json path entry')}/${pattern}`,
  );
}

function testInputs(): readonly unknown[] {
  const project = readSettings('packages/lint/project.json');
  const targets = jsonAt(project['targets'], 'targets');
  return listAt(jsonAt(targets['test'], 'targets.test')['inputs'], 'targets.test.inputs');
}

describe('no clones in the package sources', () => {
  it(
    '[LC-01] the 7 clones of the last slice are gone',
    () => {
      expect(pairsAmong(clonePairs(), SLICE_PAIRS)).toEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );

  it(
    '[LC-02] the whole report is empty',
    () => {
      expect(clonePairs()).toEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );

  it('[LC-03] the lint tests run again when a scanned source changes', () => {
    const inputs = testInputs();
    expect(inputs).toContain('{workspaceRoot}/.jscpd.json');
    const wanted = scannedInputs();
    expect(wanted.length).toBeGreaterThan(0);
    for (const input of wanted) expect(inputs).toContain(input);
  });
});
