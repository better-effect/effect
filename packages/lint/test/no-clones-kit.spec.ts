/*
@lint @EA-03 @Q18
Feature: the kit of packages/lint/src shares its logic with the rules
  As a maintainer of the lint package
  I want each helper of the kit written once
  So that a fix has one place to go
  jscpd scans the package sources with the settings of the repository file `.jscpd.json`, from a temporary
  copy without the baseline fields `baselineFromRef` and `failOnNewClones` (#907), so the scan depends on no
  git ref. Its report is read as JSON and names files relative to `packages/`. A run that does not start,
  fails, writes no report or a malformed one, or analyses no file is an error that shows the exit status
  and the output. It is never an empty list of clones. The number of analysed sources must be a whole
  number of at least one.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [KC-01] the 8 clone pairs of the kit slice are gone
    Given the sources of this repository
    When the scan runs and its clones are filtered to the 8 file pairs of the kit slice
    Then none is left

  Scenario: [KC-02] [regression] the scan depends on no git ref
    Given a folder outside any git repository whose settings name a baseline ref, with two equal source files below `packages/lint/src`
    When the scan runs on that folder
    Then it reports exactly one clone pair, between those two files

  Scenario: [KC-03] [regression] a tree with no source file is an error
    Given a folder that holds the settings and no source file
    When the scan runs on it
    Then it throws, naming the exit status 1 of jscpd

  Scenario: [KC-04] [regression] a tree without .jscpd.json is an error that names the file
    Given an empty folder
    When the scan runs on it
    Then it throws an error that names `.jscpd.json`

  Scenario: [KC-05] [regression] a jscpd that cannot start is an error that says it did not start
    Given a jscpd program path that does not exist
    When the scan runs with it
    Then it throws an error that says jscpd did not start

  Scenario: [KC-06] [regression] a failed run or a malformed report is an error, never an empty list
    Given stand-ins for jscpd that exit with 3, exit with 0 without a report, write text that is not JSON,
    write a count of sources that is not a whole number, leave out the list of duplicates, name a side
    of a clone without a file name, or count no source
    When the scan runs with each of them
    Then each run throws an error that says what went wrong

  Scenario: [KC-07] [regression] pairsAmong matches a pair of file names in either order
    Given clone pairs between several files, one of them a file with itself
    When they are filtered by wanted pairs
    Then a wanted pair matches in either order of its two names
    And a pair that shares only one file with a wanted pair does not match
    And no wanted pair matches nothing

Unit tests are generated from this BDD description.
*/

import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { REPO_ROOT, SCAN_TIMEOUT_MS, clonePairs, pairsAmong } from './support/clone-pairs.ts';
import type { ClonePair } from './support/clone-pairs.ts';

const KIT = 'lint/src/kit';
const RULES = 'lint/src/rules';
const SLICE_PAIRS: readonly ClonePair[] = [
  { first: `${KIT}/ast.ts`, second: `${RULES}/no-effect-import.ts` },
  { first: `${KIT}/better-effect-imports.ts`, second: `${KIT}/better-effect-imports.ts` },
  { first: `${KIT}/effect-bindings.ts`, second: `${KIT}/imports.ts` },
  { first: `${KIT}/imports.ts`, second: `${RULES}/no-throw-in-op.ts` },
  { first: `${KIT}/options.ts`, second: `${KIT}/options.ts` },
  { first: `${KIT}/options.ts`, second: `${RULES}/no-unmapped-failure/recipe.ts` },
  { first: `${KIT}/ownership.ts`, second: `${RULES}/migrate-time/clock.ts` },
  { first: `${KIT}/scan.ts`, second: `${RULES}/no-leaked-secret/sinks.ts` },
];
const CONFIG_FILE = '.jscpd.json';
/** Enough statements for a clone well above the configured token and line minima. */
const CLONE_STATEMENTS = 12;
const FAILED_EXIT = 3;

const tempDirs: string[] = [];

function temporaryDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'lint-clone-tree-'));
  tempDirs.push(dir);
  return dir;
}

/** A tree outside git with the repository settings, a baseline ref added, and no source file yet. */
function emptyTree(): string {
  const root = temporaryDir();
  const settings: unknown = JSON.parse(readFileSync(join(REPO_ROOT, CONFIG_FILE), 'utf8'));
  const withBaseline = Object.assign({}, settings, {
    baselineFromRef: 'origin/main',
    failOnNewClones: 0,
  });
  writeFileSync(join(root, CONFIG_FILE), JSON.stringify(withBaseline));
  mkdirSync(join(root, 'packages'));
  return root;
}

function treeWithOneClone(): string {
  const root = emptyTree();
  const statements = Array.from(
    { length: CLONE_STATEMENTS },
    (_, index) =>
      `  const value${String(index)} = input + ${String(index)} * 2;\n  total += value${String(index)};`,
  );
  const source = [
    'export function sum(input: number): number {',
    '  let total = 0;',
    ...statements,
    '  return total;',
    '}',
    '',
  ].join('\n');
  const folder = join(root, 'packages/lint/src');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'one.ts'), source);
  writeFileSync(join(folder, 'two.ts'), source);
  return root;
}

/** An executable that stands in for jscpd and runs `body`; `report` is the path jscpd would write. */
function standIn(body: string): string {
  const file = join(temporaryDir(), 'jscpd-stand-in');
  const script = [
    '#!/usr/bin/env node',
    "const report = require('node:path').join(process.argv.at(-1), 'jscpd-report.json');",
    "const write = (text) => require('node:fs').writeFileSync(report, text);",
    body,
    '',
  ].join('\n');
  writeFileSync(file, script);
  chmodSync(file, 0o755);
  return file;
}

const reporting = (report: unknown): string => `write(${JSON.stringify(JSON.stringify(report))});`;

const counted = (sources: number): unknown => ({ total: { sources } });

const BROKEN_RUNS: ReadonlyArray<readonly [string, RegExp]> = [
  [`process.exit(${String(FAILED_EXIT)});`, /jscpd failed\njscpd exit 3/],
  ['', /jscpd wrote no report/],
  ["write('{ not json');", /malformed report/],
  [reporting({ statistics: counted(1.5), duplicates: [] }), /malformed report/],
  [reporting({ statistics: counted(2) }), /malformed report/],
  [reporting({ statistics: counted(2), duplicates: [{ firstFile: {} }] }), /malformed report/],
  [reporting({ statistics: counted(0), duplicates: [] }), /analysed no file/],
];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('no clones between the lint kit and the rules', () => {
  it(
    '[KC-01] the 8 clone pairs of the kit slice are gone',
    () => {
      expect(pairsAmong(clonePairs(), SLICE_PAIRS)).toEqual([]);
    },
    SCAN_TIMEOUT_MS,
  );

  it(
    '[KC-02] [regression] the scan depends on no git ref',
    () => {
      const pairs = clonePairs({ root: treeWithOneClone() });
      expect(pairs).toHaveLength(1);
      expect(
        pairsAmong(pairs, [{ first: 'lint/src/two.ts', second: 'lint/src/one.ts' }]),
      ).toHaveLength(1);
    },
    SCAN_TIMEOUT_MS,
  );

  it(
    '[KC-03] [regression] a tree with no source file is an error',
    () => {
      const root = emptyTree();
      expect(() => clonePairs({ root })).toThrow(/jscpd exit 1/);
    },
    SCAN_TIMEOUT_MS,
  );

  it('[KC-04] [regression] a tree without .jscpd.json is an error that names the file', () => {
    const root = temporaryDir();
    expect(() => clonePairs({ root })).toThrow(CONFIG_FILE);
  });

  it(
    '[KC-05] [regression] a jscpd that cannot start is an error that says it did not start',
    () => {
      const root = emptyTree();
      expect(() => clonePairs({ root, bin: join(root, 'no-such-jscpd') })).toThrow(/did not start/);
    },
    SCAN_TIMEOUT_MS,
  );

  it(
    '[KC-06] [regression] a failed run or a malformed report is an error, never an empty list',
    () => {
      const root = emptyTree();
      for (const [body, message] of BROKEN_RUNS) {
        expect(() => clonePairs({ root, bin: standIn(body) }), body).toThrow(message);
      }
    },
    SCAN_TIMEOUT_MS,
  );

  it('[KC-07] [regression] pairsAmong matches a pair of file names in either order', () => {
    const across: ClonePair = { first: 'a.ts', second: 'b.ts' };
    const within: ClonePair = { first: 'c.ts', second: 'c.ts' };
    const pairs = [across, within];
    expect(pairsAmong(pairs, [{ first: 'b.ts', second: 'a.ts' }])).toEqual([across]);
    expect(pairsAmong(pairs, [{ first: 'c.ts', second: 'c.ts' }])).toEqual([within]);
    expect(pairsAmong(pairs, [{ first: 'a.ts', second: 'c.ts' }])).toEqual([]);
    expect(pairsAmong(pairs, [])).toEqual([]);
  });
});
