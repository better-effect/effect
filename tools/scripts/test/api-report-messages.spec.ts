import { mkdirSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { failsCheck } from '../api-report.ts';
import {
  CHECK_TIMEOUT_MS,
  DECLARATIONS,
  REPORT,
  command,
  fixture,
  read,
  reportOf,
  reported,
  useApiReportSandbox,
} from './support/api-report-fixtures.ts';

const FORGOTTEN =
  '// Warning: (ae-forgotten-export) The symbol "Hidden" needs to be exported by the entry point index.d.ts';

useApiReportSandbox();

describe('api-report: messages', { timeout: CHECK_TIMEOUT_MS }, () => {
  it('[AR-06] a forgotten export is written into the report and does not fail (valid)', async () => {
    const root = await reported(
      'interface Hidden { readonly id: string }\n/** Load. */\nexport declare function load(): Hidden;\nexport {};\n',
    );
    expect((await reportOf(root, 'demo', 'check')).status).toBe('unchanged');
    expect(read(root, REPORT).split('\n')).toContain(FORGOTTEN);
  });

  it('[AR-06] a declaration API Extractor stops on fails (invalid)', async () => {
    const root = fixture('/** Broken. */\nexport declare const broken: Missing;\n');
    expect((await reportOf(root, 'demo', 'check')).status).toBe('failed');
    const run = command(root);
    const stopped = run.output
      .split('\n')
      .find((line) => line.includes(`api-extractor stopped on ${DECLARATIONS}: `));
    expect(stopped).toContain('Missing');
    expect(run.status).toBe(1);
  });

  it('[AR-06] [regression] the bookkeeping messages do not fail and other warnings do (valid and invalid)', () => {
    for (const messageId of [
      'console-api-report-not-copied',
      'console-api-report-created',
      'console-api-report-copied',
    ]) {
      expect(failsCheck({ messageId, logLevel: 'warning' })).toBe(false);
    }
    expect(failsCheck({ messageId: 'console-api-report-folder-missing', logLevel: 'error' })).toBe(
      false,
    );
    expect(failsCheck({ messageId: 'ae-unresolved-link', logLevel: 'warning' })).toBe(true);
  });

  it('[AR-07] another package is an external import read from its published declarations (valid)', async () => {
    const root = fixture(
      "import type { Base } from '@better-effect/base';\n/** Base. */\nexport declare function base(): Base;\n",
      {
        'packages/base/package.json': JSON.stringify({
          name: '@better-effect/base',
          exports: { '.': { types: './src/index.ts' } },
        }),
        'packages/base/src/index.ts': 'export interface Base { readonly id: string }\n',
        'packages/base/dist/index.d.ts':
          'export interface Base { readonly id: string; readonly fromDist: true }\n',
      },
    );
    const scope = path.join(root, 'packages/demo/node_modules/@better-effect');
    mkdirSync(scope, { recursive: true });
    symlinkSync('../../../base', path.join(scope, 'base'), 'dir');
    const result = await reportOf(root, 'demo', 'write');
    expect(result.status).toBe('written');
    for (const id of ['TS5097', 'ae-wrong-input-file-type', 'ae-forgotten-export']) {
      expect(result.messages.join('\n')).not.toContain(id);
    }
    const lines = read(root, REPORT).split('\n');
    expect(lines).toContain("import type { Base } from '@better-effect/base';");
    expect(lines).toContain('export function base(): Base;');
  });

  it("[AR-08] a dependency's non-declaration type file does not fail the check (valid)", async () => {
    const root = fixture(
      "import type { Host } from 'fake-host';\n/** Host. */\nexport declare function host(): Host;\n",
      {
        'packages/demo/node_modules/fake-host/package.json': JSON.stringify({
          name: 'fake-host',
          types: './types.cts',
        }),
        'packages/demo/node_modules/fake-host/types.cts':
          'export interface Host { readonly name: string }\n',
      },
    );
    await reportOf(root, 'demo', 'write');
    expect((await reportOf(root, 'demo', 'check')).status).toBe('unchanged');
    const wrongType = { messageId: 'ae-wrong-input-file-type', logLevel: 'warning' };
    expect(failsCheck({ ...wrongType, sourceFilePath: '/r/packages/demo/src/x.ts' })).toBe(true);
    expect(
      failsCheck({ ...wrongType, sourceFilePath: '/r/node_modules/fake-host/types.cts' }),
    ).toBe(false);
  });
});
