/*
@cli @EA-03 @Q18
Feature: packages/cli/src has no duplicated block
  As a maintainer of the CLI
  I want every piece of its logic written once
  So that a fix has one place to go

  jscpd scans only the `.ts` files below `cli/src`, with the settings of the repository file `.jscpd.json`. Its report is read as JSON, and it names files relative to `packages/`.
  The scan depends on no git ref: it runs with a temporary copy of the settings without the baseline fields `baselineFromRef` and `failOnNewClones` (#907).
  A run that does not start, exits with a failure, writes no report or a malformed one, or analyses no file is an error that shows the exit status and the output of jscpd. It is never an empty list of clones.
  The number of analysed sources must be a whole number of at least one: zero means no file was analysed, and any other value makes the report malformed.
  No `@B-` tag applies, because no ledger row covers a refactor of the repository.

  Scenario: [CL-01] no clone pair lies inside packages/cli/src
    Given the sources of this repository
    When jscpd scans the CLI sources as described above
    Then the report lists no clone pair

  Scenario: [CL-02] [regression] the scan depends on no git ref
    Given a folder outside any git repository that holds a copy of `.jscpd.json` with a baseline ref and two equal source files below `packages/cli/src`
    When the same scan runs on that folder
    Then it succeeds and reports exactly one clone pair, between those two files

Unit tests are generated from this BDD description.
*/

import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');
const JSCPD_BIN = join(REPO_ROOT, 'node_modules/.bin/jscpd');
const CONFIG_FILE = '.jscpd.json';
const CLI_PATTERN = 'cli/src/**/*.ts';
/** The settings that make jscpd read a git ref (#907). */
const BASELINE_FIELDS: readonly string[] = ['baselineFromRef', 'failOnNewClones'];
const REPORT_FILE = 'jscpd-report.json';
/** Enough statements for a clone well above the configured token and line minima. */
const CLONE_STATEMENTS = 12;

type Json = Readonly<Record<string, unknown>>;

const tempDirs: string[] = [];

function temporaryDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readConfig(root: string): Json {
  const parsed: unknown = JSON.parse(readFileSync(join(root, CONFIG_FILE), 'utf8'));
  if (!isRecord(parsed)) throw new Error(`${CONFIG_FILE} holds no object`);
  return parsed;
}

/** The settings of `root` without the baseline fields, with absolute scan paths, so a copy elsewhere scans `root`. */
function baselineFreeConfig(root: string): Json {
  const config = readConfig(root);
  const paths: unknown = config['path'];
  if (!Array.isArray(paths)) throw new Error(`${CONFIG_FILE} names no scan path`);
  const kept = Object.entries(config).filter(([key]) => !BASELINE_FIELDS.includes(key));
  return { ...Object.fromEntries(kept), path: paths.map((path) => resolve(root, String(path))) };
}

function failure(cause: string, run: SpawnSyncReturns<string>): Error {
  const output = [`jscpd exit ${String(run.status)}`, run.stdout, run.stderr];
  return new Error([cause, ...output].join('\n'));
}

function parsedReport(file: string, run: SpawnSyncReturns<string>): unknown {
  if (!existsSync(file)) throw failure('jscpd wrote no report', run);
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw failure('jscpd wrote a malformed report', run);
  }
}

/** A count of files: a whole number that is not negative. */
function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function side(value: unknown): string {
  if (!isRecord(value)) return 'unknown';
  return `${String(value['name'])}:${String(value['start'])}-${String(value['end'])}`;
}

/** The clone pairs of a finished run; every way a run can prove nothing is an error with its output. */
function pairsOf(run: SpawnSyncReturns<string>, reportFile: string): readonly string[] {
  if (run.error !== undefined) throw failure(`jscpd did not start: ${run.error.message}`, run);
  if (run.status !== 0) throw failure('jscpd failed', run);
  const report = parsedReport(reportFile, run);
  const statistics = isRecord(report) ? report['statistics'] : undefined;
  const total = isRecord(statistics) ? statistics['total'] : undefined;
  const sources = isRecord(total) ? total['sources'] : undefined;
  const duplicates: unknown = isRecord(report) ? report['duplicates'] : undefined;
  if (!isCount(sources) || !Array.isArray(duplicates)) {
    throw failure('jscpd wrote a malformed report', run);
  }
  if (sources === 0) throw failure(`jscpd analysed no file for ${CLI_PATTERN}`, run);
  return duplicates.map((duplicate: unknown) => {
    const pair = isRecord(duplicate) ? duplicate : {};
    return `${side(pair['firstFile'])} ↔ ${side(pair['secondFile'])}`;
  });
}

/** The clone pairs among the CLI sources below `root`, scanned without any git ref. */
function clonePairs(root: string): readonly string[] {
  const out = temporaryDir('cl-scan-');
  const config = join(out, 'jscpd.json');
  writeFileSync(config, JSON.stringify(baselineFreeConfig(root)));
  const args = ['--config', config, '--pattern', CLI_PATTERN, '--reporters', 'json'];
  const run = spawnSync(JSCPD_BIN, [...args, '--output', out], { cwd: root, encoding: 'utf8' });
  return pairsOf(run, join(out, REPORT_FILE));
}

/** A tree outside git whose two CLI sources are equal and whose settings name a baseline ref. */
function treeWithOneClone(): string {
  const root = temporaryDir('cl-tree-');
  const config = { ...readConfig(REPO_ROOT), baselineFromRef: 'origin/main', failOnNewClones: 0 };
  writeFileSync(join(root, CONFIG_FILE), JSON.stringify(config));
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
  const folder = join(root, 'packages/cli/src');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'one.ts'), source);
  writeFileSync(join(folder, 'two.ts'), source);
  return root;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('no clones in the CLI sources', () => {
  it('[CL-01] no clone pair lies inside packages/cli/src', () => {
    expect(clonePairs(REPO_ROOT)).toEqual([]);
  });

  it('[CL-02] [regression] the scan depends on no git ref', () => {
    const pairs = clonePairs(treeWithOneClone());
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toContain('cli/src/one.ts:');
    expect(pairs[0]).toContain('cli/src/two.ts:');
  });
});
