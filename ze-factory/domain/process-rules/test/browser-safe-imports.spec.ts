import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';

const SRC = fileURLToPath(new URL('../src', import.meta.url));
const PICK_ROOT = /from '@better-effect\/tools-pick'/;
const PICK_PACKAGE = fileURLToPath(new URL('../../../support/pick/package.json', import.meta.url));

function sources(): readonly string[] {
  return readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((name) =>
    name.endsWith('.ts'),
  );
}

function matching(pattern: RegExp): readonly string[] {
  return sources().filter((name) => pattern.test(readFileSync(path.join(SRC, name), 'utf8')));
}

describe('Feature: the process rules stay safe for the browser bundle of the factory board. Scenario: Given the board view imports the process rules, When a source file imports the root of the pick package, Then the browser build of the board fails, so no source file may do that. These tests are generated from this BDD description.', () => {
  it('[PRBS-01] valid: the package has source files to check', () => {
    expect(sources().length).toBeGreaterThan(0);
  });

  it('[PRBS-02] invalid: no source file imports the root of the pick package', () => {
    expect(matching(PICK_ROOT)).toEqual([]);
  });

  it('[PRBS-03] exceptional: the pick package declares the model entry that the stage copy imports', () => {
    expect(readFileSync(PICK_PACKAGE, 'utf8')).toContain('"./model": "./src/model.ts"');
  });

  it('[PRBS-05] valid: the marker rules take the end of a claim lease from the pure lease entry of the pick', () => {
    const text = readFileSync(path.join(SRC, 'markers.ts'), 'utf8');
    expect([
      text.includes("from '@better-effect/tools-pick/lease'"),
      text.includes('LEASE_CAP_FACTOR'),
      readFileSync(PICK_PACKAGE, 'utf8').includes('"./lease": "./src/lease.ts"'),
    ]).toStrictEqual([true, false, true]);
  });

  it('[PRBS-04] valid: the stage copy reads the closing line from the pure model entry of the pick', () => {
    const text = readFileSync(path.join(SRC, 'stage-copy.ts'), 'utf8');
    expect(text).toContain("from '@better-effect/tools-pick/model'");
  });
});
