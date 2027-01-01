import { spawnSync } from 'node:child_process';
import type { SpawnSyncReturns } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { settleSync, unreachable } from '@better-effect/core';
import { isNonNegativeInteger, isRecord } from '@better-effect/kernel/guards';
import { afterEach, describe, expect, it } from '@rstest/core';
import { SLICE_SCAN, STRICT_ONLY_FIELDS } from '../support/clone-pairs.ts';
import { PIPELINE_TEST_TIMEOUT_MS } from '../../../../cli/test/support/project.ts';

const REPO_ROOT = resolve(import.meta.dirname, '../../../../..');
const JSCPD_BIN = join(REPO_ROOT, 'node_modules/.bin/jscpd');
const CONFIG_FILE = '.jscpd.json';
const CLI_PATTERN = 'cli/src/**/*.ts';
const BASELINE_FIELDS: readonly string[] = ['baselineFromRef', 'failOnNewClones'];
const REPORT_FILE = 'jscpd-report.json';
const CLONE_STATEMENTS = 12;

type JSONObject = Readonly<Record<string, unknown>>;

const tempDirs: string[] = [];

function temporaryDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function readConfig(root: string): JSONObject {
  const parsed: unknown = JSON.parse(readFileSync(join(root, CONFIG_FILE), 'utf8'));
  if (!isRecord(parsed)) return unreachable(`${CONFIG_FILE} holds no object`);
  return parsed;
}

function baselineFreeConfig(root: string): JSONObject {
  const config = readConfig(root);
  const kept = Object.entries(config).filter(
    ([key]) => !BASELINE_FIELDS.includes(key) && !STRICT_ONLY_FIELDS.includes(key),
  );
  return {
    ...Object.fromEntries(kept),
    path: SLICE_SCAN.path.map((path) => resolve(root, path)),
    pattern: SLICE_SCAN.pattern,
    minTokens: SLICE_SCAN.minTokens,
    minLines: SLICE_SCAN.minLines,
  };
}

function failure(cause: string, run: SpawnSyncReturns<string>): never {
  const output = [`jscpd exit ${String(run.status)}`, run.stdout, run.stderr];
  return unreachable([cause, ...output].join('\n'));
}

function parsedReport(file: string, run: SpawnSyncReturns<string>): unknown {
  if (!existsSync(file)) return failure('jscpd wrote no report', run);
  const text = readFileSync(file, 'utf8');
  const parsed = settleSync((): unknown => JSON.parse(text));
  if (parsed.kind !== 'ok') return failure('jscpd wrote a malformed report', run);
  return parsed.value;
}

function side(value: unknown): string {
  if (!isRecord(value)) return 'unknown';
  return `${String(value['name'])}:${String(value['start'])}-${String(value['end'])}`;
}

function pairsOf(run: SpawnSyncReturns<string>, reportFile: string): readonly string[] {
  if (run.error !== undefined) return failure(`jscpd did not start: ${run.error.message}`, run);
  if (run.status !== 0) return failure('jscpd failed', run);
  const report = parsedReport(reportFile, run);
  const statistics = isRecord(report) ? report['statistics'] : undefined;
  const total = isRecord(statistics) ? statistics['total'] : undefined;
  const sources = isRecord(total) ? total['sources'] : undefined;
  const duplicates: unknown = isRecord(report) ? report['duplicates'] : undefined;
  if (!isNonNegativeInteger(sources) || !Array.isArray(duplicates)) {
    return failure('jscpd wrote a malformed report', run);
  }
  if (sources === 0) return failure(`jscpd analysed no file for ${CLI_PATTERN}`, run);
  return duplicates.map((duplicate: unknown) => {
    const pair = isRecord(duplicate) ? duplicate : {};
    return `${side(pair['firstFile'])} ↔ ${side(pair['secondFile'])}`;
  });
}

function clonePairs(root: string): readonly string[] {
  const out = temporaryDir('cl-scan-');
  const config = join(out, 'jscpd.json');
  writeFileSync(config, JSON.stringify(baselineFreeConfig(root)));
  const args = ['--config', config, '--pattern', CLI_PATTERN, '--reporters', 'json'];
  const run = spawnSync(JSCPD_BIN, [...args, '--output', out], { cwd: root, encoding: 'utf8' });
  return pairsOf(run, join(out, REPORT_FILE));
}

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
  mkdirSync(join(root, 'ze-factory'));
  writeFileSync(join(folder, 'one.ts'), source);
  writeFileSync(join(folder, 'two.ts'), source);
  return root;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('no clones in the CLI sources', () => {
  it(
    '[CL-01] no clone pair lies inside packages/cli/src',
    () => {
      expect(clonePairs(REPO_ROOT)).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[JCRD-01] malformed jscpd JSON keeps the process output in its failure', () => {
    const dir = temporaryDir('cl-invalid-');
    const report = join(dir, REPORT_FILE);
    writeFileSync(report, '{');
    const run = {
      pid: 1,
      output: [],
      stdout: 'scan output',
      stderr: 'scan warning',
      status: 0,
      signal: null,
    } satisfies SpawnSyncReturns<string>;
    expect(() => pairsOf(run, report)).toThrow(
      'jscpd wrote a malformed report\njscpd exit 0\nscan output\nscan warning',
    );
  });

  it('[CL-02] [regression] the scan depends on no git ref', () => {
    const pairs = clonePairs(treeWithOneClone());
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toContain('cli/src/one.ts:');
    expect(pairs[0]).toContain('cli/src/two.ts:');
  });
});
