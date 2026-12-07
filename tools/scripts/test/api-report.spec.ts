import { existsSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { checkApiReport } from '../api-report.ts';
import {
  CHECK_TIMEOUT_MS,
  DECLARATIONS,
  MANIFEST,
  ONE,
  REPORT,
  command,
  fixture,
  read,
  reported,
  staleByAnExport,
  useApiReportSandbox,
  write,
} from './support/api-report-fixtures.ts';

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

describe('api-report: check and write', { timeout: CHECK_TIMEOUT_MS }, () => {
  it('[AR-01] an up-to-date report passes (valid)', () => {
    const root = reported();
    expect(checkApiReport(root, 'demo', 'check').status).toBe('unchanged');
    expect(command(root).status).toBe(0);
  });

  it('[AR-02] a new export without a new report fails with the diff (invalid)', () => {
    const root = staleByAnExport();
    const before = read(root, REPORT);
    const result = checkApiReport(root, 'demo', 'check');
    expect(result.status).toBe('changed');
    expect(result.diff).toContain('+export const added: string;');
    const run = command(root);
    expect(run.output).toContain(OUT_OF_DATE);
    expect(run.output.split(OUT_OF_DATE)[1]).toContain('+export const added: string;');
    expect(run.status).toBe(1);
    expect(read(root, REPORT)).toBe(before);
  });

  it('[AR-03] a missing report fails, naming the package (invalid)', () => {
    const root = fixture();
    expect(checkApiReport(root, 'demo', 'check').status).toBe('missing');
    const run = command(root);
    expect(run.output).toContain(NO_REPORT);
    expect(run.status).toBe(1);
    expect(existsSync(path.join(root, 'packages/demo/etc'))).toBe(false);
  });

  it('[AR-04] write mode creates a report that is stable and machine-free (valid)', () => {
    const root = fixture();
    expect(checkApiReport(root, 'demo', 'write').status).toBe('written');
    expect(checkApiReport(root, 'demo', 'write').status).toBe('unchanged');
    const report = read(root, REPORT);
    expect(report.startsWith('## API Report File for "@better-effect/demo"')).toBe(true);
    expect(report).toContain('export function one(): number;');
    expect(report).not.toContain('\r');
    expect(report).not.toContain(root);
    expect(report).not.toContain(realpathSync(root));
  });

  it('[AR-04] write mode replaces a stale report and creates a missing folder (valid)', () => {
    const root = staleByAnExport();
    expect(checkApiReport(root, 'demo', 'write').status).toBe('written');
    expect(read(root, REPORT)).toContain('export const added: string;');
    write(root, { [DECLARATIONS]: ONE });
    expect(command(root, ['demo', '--write']).status).toBe(0);
    expect(read(root, REPORT)).not.toContain('export const added: string;');
    expect(checkApiReport(root, 'demo', 'check').status).toBe('unchanged');
    const fresh = fixture();
    expect(command(fresh, ['demo', '--write']).status).toBe(0);
    expect(existsSync(path.join(fresh, REPORT))).toBe(true);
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
        write(root, { [MANIFEST]: UNTYPED_MANIFEST });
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
