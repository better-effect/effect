import { existsSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { checkApiReport, main } from '../api-report.ts';
import { messageOf } from '@better-effect/tools-test-support/results';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import {
  CHECK_TIMEOUT_MS,
  DECLARATIONS,
  MANIFEST,
  ONE,
  REPORT,
  command,
  fixture,
  read,
  reportOf,
  reported,
  staleByAnExport,
  useApiReportSandbox,
} from './support/api-report-fixtures.ts';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';

const OUT_OF_DATE =
  'packages/demo/etc/demo.api.md is out of date for @better-effect/demo: run pnpm nx run demo:api-report-write and commit the report';

const NO_REPORT =
  '@better-effect/demo has no API report at packages/demo/etc/demo.api.md: run pnpm nx run demo:api-report-write and commit it';

const USAGE = 'usage: node tools/scripts/api-report.ts <project> [--write]';

const UNTYPED_MANIFEST = JSON.stringify({
  name: '@better-effect/demo',
  publishConfig: { exports: { '.': {} } },
});

useApiReportSandbox();
const capture = useConsoleCapture();

describe('api-report: check and write', { timeout: CHECK_TIMEOUT_MS }, () => {
  it('[AR-01] an up-to-date report passes (valid)', async () => {
    const root = await reported();
    expect((await reportOf(root, 'demo', 'check')).status).toBe('unchanged');
    expect(command(root).status).toBe(0);
  });

  it('[AR-02] a new export without a new report fails with the diff (invalid)', async () => {
    const root = await staleByAnExport();
    const before = read(root, REPORT);
    const result = await reportOf(root, 'demo', 'check');
    expect(result.status).toBe('changed');
    expect(result.diff).toContain('+export const added: string;');
    const run = command(root);
    expect(run.output).toContain(OUT_OF_DATE);
    expect(run.output.split(OUT_OF_DATE)[1]).toContain('+export const added: string;');
    expect(run.status).toBe(1);
    expect(read(root, REPORT)).toBe(before);
  });

  it('[AR-03] a missing report fails, naming the package (invalid)', async () => {
    const root = fixture();
    expect((await reportOf(root, 'demo', 'check')).status).toBe('missing');
    const run = command(root);
    expect(run.output).toContain(NO_REPORT);
    expect(run.status).toBe(1);
    expect(existsSync(path.join(root, 'packages/demo/etc'))).toBe(false);
  });

  it('[AR-04] write mode creates a report that is stable and machine-free (valid)', async () => {
    const root = fixture();
    expect((await reportOf(root, 'demo', 'write')).status).toBe('written');
    expect((await reportOf(root, 'demo', 'write')).status).toBe('unchanged');
    const report = read(root, REPORT);
    expect(report.startsWith('## API Report File for "@better-effect/demo"')).toBe(true);
    expect(report).toContain('export function one(): number;');
    expect(report).not.toContain('\r');
    expect(report).not.toContain(root);
    expect(report).not.toContain(realpathSync(root));
  });

  it('[AR-04] write mode replaces a stale report and creates a missing folder (valid)', async () => {
    const root = await staleByAnExport();
    expect((await reportOf(root, 'demo', 'write')).status).toBe('written');
    expect(read(root, REPORT)).toContain('export const added: string;');
    writeTree(root, { [DECLARATIONS]: ONE });
    expect(command(root, ['demo', '--write']).status).toBe(0);
    expect(read(root, REPORT)).not.toContain('export const added: string;');
    expect((await reportOf(root, 'demo', 'check')).status).toBe('unchanged');
    const fresh = fixture();
    expect(command(fresh, ['demo', '--write']).status).toBe(0);
    expect(existsSync(path.join(fresh, REPORT))).toBe(true);
  });

  it('[AR-15] an unexpected crash prints one line without a stack and exits 1 (exceptional)', () => {
    const root = fixture();
    writeTree(root, { 'packages/demo/etc': 'a file where the report folder should be\n' });
    const run = command(root, ['demo', '--write']);
    expect(run.output).toContain('EEXIST');
    expect(run.output).not.toMatch(/^\s+at /m);
    expect(run.status).toBe(1);
  });

  it('[ACL-36] main prints the first line of a defect and exits failed, not as a usage error', async () => {
    const root = fixture();
    writeTree(root, { 'packages/demo/etc': 'a file where the report folder should be\n' });
    const code = await main(['demo', '--write'], root);
    expect(code).toBe(1);
    expect(capture.errors).toHaveLength(1);
    expect(capture.errors[0]).toContain('EEXIST');
    expect(capture.errors[0]).not.toContain('\n');
    expect(capture.errors[0]).not.toContain(USAGE);
  });

  it('[AR-16] an unknown project is a failure result that names its manifest (invalid)', async () => {
    const root = fixture();
    const result = await checkApiReport(root, 'nope', 'check');
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error.name : '').toBe('ApiReportUsageError');
    expect(messageOf(result)).toContain('packages/nope/package.json');
  });

  const unusable: readonly (readonly [
    string,
    (root: string) => void,
    readonly string[],
    readonly string[],
  ])[] = [
    [
      'no declarations',
      (root) => {
        rmSync(path.join(root, DECLARATIONS));
      },
      ['demo'],
      [DECLARATIONS, 'run the build first'],
    ],
    [
      'no types in the published exports',
      (root) => {
        writeTree(root, { [MANIFEST]: UNTYPED_MANIFEST });
      },
      ['demo'],
      [MANIFEST, 'types'],
    ],
    ['an unknown project', () => undefined, ['nope'], ['nope', 'packages/nope/package.json']],
    ['no project name', () => undefined, [], [USAGE]],
  ];

  it.each(unusable)(
    '[AR-05] what cannot be checked stops with exit 2: %s (exceptional)',
    (_what, arrange, args, messages) => {
      const root = fixture();
      arrange(root);
      const run = command(root, args);
      for (const message of messages) {
        expect(run.output).toContain(message);
      }
      expect(run.status).toBe(2);
    },
  );
});
