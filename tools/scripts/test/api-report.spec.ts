import { existsSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { checkApiReport, main } from '../api-report.ts';
import { messageOf } from '@better-effect/tools-test-support/results';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import {
  ADDED,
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
  tempDir,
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

const CLI_ROOTLESS_MANIFEST = JSON.stringify({
  name: '@better-effect/cli',
  exports: { './package.json': './package.json' },
  publishConfig: { exports: { './package.json': './package.json' } },
  bin: { 'better-effect': './dist/main.js' },
});

const CLI_MANIFEST = 'packages/cli/package.json';

const CLI_BIN = 'packages/cli/dist/main.js';

const CLI_REPORT = 'packages/cli/etc/cli.api.md';

const CLI_STALE_REPORT = '## API Report File for "@better-effect/cli"\n';

const rootlessCli = (): string => {
  const root = fixture(ONE, {
    [CLI_MANIFEST]: CLI_ROOTLESS_MANIFEST,
    [CLI_BIN]: 'export {};\n',
  });
  return root;
};

const KIT_MANIFEST = 'packages/kit/package.json';

const KIT_REPORT = 'packages/kit/etc/kit.api.md';

const SECOND = '/** The second value. */\nexport declare const second: string;\n';

const BROKEN_SECOND = '/** The second value. */\nexport declare const second: Missing;\n';

const SENTINEL = '## API Report File for "@better-effect/kit"\n';

const FENCE_OPEN = '\n```ts\n';

const FENCE_CLOSE = '\n```\n';

const kitEntry = (stem: string): { readonly types: string; readonly import: string } => ({
  types: `./dist/${stem}.d.ts`,
  import: `./dist/${stem}.js`,
});

const KIT_EXPORTS = {
  './sql-pg': kitEntry('sql-pg'),
  './package.json': './package.json',
  './core': kitEntry('core'),
};

const kitManifest = (published?: unknown, extra: object = {}): string =>
  JSON.stringify({
    name: '@better-effect/kit',
    ...(published === undefined ? {} : { publishConfig: { exports: published } }),
    ...extra,
  });

const kitFixture = (files: Readonly<Record<string, string>> = {}): string => {
  const root = tempDir('kit');
  writeTree(root, {
    [KIT_MANIFEST]: kitManifest(KIT_EXPORTS),
    'packages/kit/dist/core.d.ts': ONE,
    'packages/kit/dist/sql-pg.d.ts': SECOND,
    ...files,
  });
  return root;
};

const kitStatus = async (root: string, mode: 'check' | 'write'): Promise<string> => {
  const result = await checkApiReport(root, 'kit', mode);
  return result.kind === 'ok' ? result.value.status : messageOf(result);
};

const blockOf = (report: string): string =>
  report.slice(report.indexOf(FENCE_OPEN) + FENCE_OPEN.length, report.lastIndexOf(FENCE_CLOSE));

const headerOf = (report: string): string => report.slice(0, report.indexOf(FENCE_OPEN));

const sectionsOf = (report: string): readonly (readonly [string, string])[] =>
  blockOf(report)
    .split(/^(?=\/\/ @better-effect\/kit\/)/m)
    .filter((section) => section.trim() !== '')
    .map((section) => {
      const [label = '', ...body] = section.split('\n');
      return [label, body.join('\n').trim()] as const;
    });

const rootReport = async (declarations: string): Promise<string> =>
  read(await reported(declarations), REPORT);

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

  it('[AR-1538-1] [regression] check passes for a manifest with a bin and only ./package.json exported (valid)', async () => {
    const root = rootlessCli();
    expect((await reportOf(root, 'cli', 'check')).status).toBe('unchanged');
    expect(command(root, ['cli']).status).toBe(0);
    expect(existsSync(path.join(root, CLI_REPORT))).toBe(false);
  });

  it('[AR-1538-2] [regression] write mode deletes a stale report of a manifest without a root export (valid)', () => {
    const root = rootlessCli();
    writeTree(root, { [CLI_REPORT]: CLI_STALE_REPORT });
    expect(command(root, ['cli', '--write']).status).toBe(0);
    expect(existsSync(path.join(root, CLI_REPORT))).toBe(false);
  });

  it('[AR-1538-3] [regression] check fails on a stale report of a manifest without a root export (invalid)', () => {
    const root = rootlessCli();
    writeTree(root, { [CLI_REPORT]: CLI_STALE_REPORT });
    expect(command(root, ['cli']).status).toBe(1);
    expect(existsSync(path.join(root, CLI_REPORT))).toBe(true);
  });

  const missingTypes = ['demo', 'cli'].map(
    (project) =>
      `packages/${project}/package.json needs a name and a "types" entry in publishConfig.exports["."] or exports["."]`,
  );

  const otherManifest = JSON.stringify({
    name: '@better-effect/other',
    exports: { './package.json': './package.json' },
  });

  const otherLikeCli = CLI_ROOTLESS_MANIFEST.replaceAll(
    '@better-effect/cli',
    '@better-effect/other',
  );

  const otherReport = async (
    mode: 'check' | 'write',
    manifestBody: string,
  ): Promise<readonly string[]> => {
    const messages: string[] = [];
    for (const project of ['demo', 'cli']) {
      const manifest = `packages/${project}/package.json`;
      const report = `packages/${project}/etc/other.api.md`;
      const contents = '## API Report File for "@better-effect/other"\n';
      const root = fixture(ONE, {
        [manifest]: manifestBody,
        [report]: contents,
      });
      const result = await checkApiReport(root, project, mode);
      expect(existsSync(path.join(root, report))).toBe(true);
      expect(read(root, report)).toBe(contents);
      expect(result.kind === 'failure' ? result.error.name : result.kind).toBe(
        'ApiReportUsageError',
      );
      messages.push(messageOf(result));
    }
    return messages;
  };

  it('[AR-1538-6] check keeps another package report and requires types @DL-268', async () => {
    expect(await otherReport('check', otherManifest)).toStrictEqual(missingTypes);
    expect(await otherReport('check', otherLikeCli)).toStrictEqual(missingTypes);
  });

  it('[AR-1538-7] write keeps another package report and requires types @DL-268', async () => {
    expect(await otherReport('write', otherManifest)).toStrictEqual(missingTypes);
    expect(await otherReport('write', otherLikeCli)).toStrictEqual(missingTypes);
  });

  it('[AR-1538-8] check validates a rootless CLI name in another project [regression]', async () => {
    const root = fixture(ONE, {
      'packages/demo/package.json': CLI_ROOTLESS_MANIFEST,
      'packages/demo/etc/cli.api.md': CLI_STALE_REPORT,
    });
    const result = await checkApiReport(root, 'demo', 'check');
    expect(existsSync(path.join(root, 'packages/demo/etc/cli.api.md'))).toBe(true);
    expect(read(root, 'packages/demo/etc/cli.api.md')).toBe(CLI_STALE_REPORT);
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error.name : result.kind).toBe('ApiReportUsageError');
    expect(messageOf(result)).toBe(missingTypes[0]);
  });

  it('[AR-1538-9] write validates a rootless CLI name in another project [regression]', async () => {
    const root = fixture(ONE, {
      'packages/demo/package.json': CLI_ROOTLESS_MANIFEST,
      'packages/demo/etc/cli.api.md': CLI_STALE_REPORT,
    });
    const result = await checkApiReport(root, 'demo', 'write');
    expect(existsSync(path.join(root, 'packages/demo/etc/cli.api.md'))).toBe(true);
    expect(read(root, 'packages/demo/etc/cli.api.md')).toBe(CLI_STALE_REPORT);
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error.name : result.kind).toBe('ApiReportUsageError');
    expect(messageOf(result)).toBe(missingTypes[0]);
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

  it('[AR-2142-5] a rootless kit has one stable report with a section for each code subpath (valid)', async () => {
    const root = kitFixture();
    expect(await kitStatus(root, 'check')).toBe('missing');
    expect(existsSync(path.join(root, KIT_REPORT))).toBe(false);
    expect(await kitStatus(root, 'write')).toBe('written');
    const report = read(root, KIT_REPORT);
    expect(await kitStatus(root, 'write')).toBe('unchanged');
    expect(await kitStatus(root, 'check')).toBe('unchanged');
    expect(read(root, KIT_REPORT)).toBe(report);

    const core = await rootReport(ONE);
    const sqlPg = await rootReport(SECOND);
    expect(sectionsOf(report)).toStrictEqual([
      ['// @better-effect/kit/core', blockOf(core).trim()],
      ['// @better-effect/kit/sql-pg', blockOf(sqlPg).trim()],
    ]);
    expect(headerOf(report)).toBe(
      headerOf(core).replaceAll('@better-effect/demo', '@better-effect/kit'),
    );
    expect(report.split('```')).toHaveLength(3);
    expect(report.endsWith(FENCE_CLOSE)).toBe(true);
    expect(report).not.toContain('\r');
    expect(report).not.toContain(root);
    expect(report).not.toContain(realpathSync(root));
  });

  it('[AR-2142-6] a renamed subpath of the kit shows in the diff and leaves the report (invalid)', async () => {
    const root = kitFixture();
    expect(await main(['kit', '--write'], root)).toBe(0);
    const report = read(root, KIT_REPORT);
    writeTree(root, {
      [KIT_MANIFEST]: kitManifest({ './sql': kitEntry('sql-pg'), './core': kitEntry('core') }),
    });
    const result = await checkApiReport(root, 'kit', 'check');
    expect(
      result.kind === 'ok'
        ? [result.value.status, result.value.diff.filter((line) => /^[-+]\/\//.test(line))]
        : messageOf(result),
    ).toStrictEqual(['changed', ['-// @better-effect/kit/sql-pg', '+// @better-effect/kit/sql']]);
    expect(read(root, KIT_REPORT)).toBe(report);
  });

  const withSecond = (key: string, target: unknown): string =>
    kitManifest({ './core': kitEntry('core'), [key]: target });

  const noSubpaths = ['published code subpaths'];

  const badRow = [KIT_MANIFEST, './sql-pg'];

  const badEntries: readonly (readonly [string, string, readonly string[]])[] = [
    ['an empty published map', kitManifest({}), noSubpaths],
    ['a metadata-only map', kitManifest({ './package.json': './package.json' }), noSubpaths],
    [
      'only a workspace map',
      kitManifest(undefined, { exports: { './core': kitEntry('core') } }),
      noSubpaths,
    ],
    ['a null target', withSecond('./sql-pg', null), badRow],
    ['a target without types', withSecond('./sql-pg', {}), badRow],
    ['empty types', withSecond('./sql-pg', { types: '' }), badRow],
    ['types that are no string', withSecond('./sql-pg', { types: 1 }), badRow],
    ['types that escape dist', withSecond('./sql-pg', { types: './dist/../sql-pg.d.ts' }), badRow],
    [
      'types in a nested folder',
      withSecond('./sql-pg', { types: './dist/nested/sql-pg.d.ts' }),
      badRow,
    ],
    [
      'a key with a second slash',
      withSecond('./sql/pg', kitEntry('sql-pg')),
      [KIT_MANIFEST, './sql/pg'],
    ],
    ['an uppercase key', withSecond('./Sql', kitEntry('sql-pg')), [KIT_MANIFEST, './Sql']],
    ['a key with a quote', withSecond('./sql"pg', kitEntry('sql-pg')), [KIT_MANIFEST, './sql']],
    ['a key with a newline', withSecond('./sql\npg', kitEntry('sql-pg')), [KIT_MANIFEST, './sql']],
    [
      'an absent declaration',
      withSecond('./sql-pg', kitEntry('absent')),
      ['packages/kit/dist/absent.d.ts', 'run the build first'],
    ],
  ];

  it.each(badEntries)(
    '[AR-2142-7] the kit report refuses %s and keeps the report (invalid)',
    async (_what, manifest, fragments) => {
      const root = kitFixture({ [KIT_MANIFEST]: manifest, [KIT_REPORT]: SENTINEL });
      const result = await checkApiReport(root, 'kit', 'write');
      expect(result.kind === 'failure' ? result.error.name : result.kind).toBe(
        'ApiReportUsageError',
      );
      for (const fragment of fragments) {
        expect(messageOf(result)).toContain(fragment);
      }
      expect(read(root, KIT_REPORT)).toBe(SENTINEL);
    },
  );

  it('[AR-2142-8] a later kit entry that fails extraction keeps the report (exceptional)', async () => {
    const root = kitFixture({
      'packages/kit/dist/sql-pg.d.ts': BROKEN_SECOND,
      [KIT_REPORT]: SENTINEL,
    });
    const result = await checkApiReport(root, 'kit', 'write');
    expect(result.kind === 'ok' ? result.value.status : messageOf(result)).toBe('failed');
    expect(read(root, KIT_REPORT)).toBe(SENTINEL);
  });

  it('[AR-2142-9] [regression] only the rootless kit of this repository is read by subpath (invalid)', async () => {
    const needsTypes = (project: string): string =>
      `packages/${project}/package.json needs a name and a "types" entry in publishConfig.exports["."] or exports["."]`;

    const elsewhere = fixture(ONE, {
      'packages/demo/package.json': kitManifest(KIT_EXPORTS),
      'packages/demo/dist/core.d.ts': ONE,
      'packages/demo/dist/sql-pg.d.ts': SECOND,
    });
    expect(messageOf(await checkApiReport(elsewhere, 'demo', 'write'))).toBe(needsTypes('demo'));
    expect(existsSync(path.join(elsewhere, 'packages/demo/etc'))).toBe(false);

    const scoped = kitFixture({
      [KIT_MANIFEST]: kitManifest(KIT_EXPORTS).replace('@better-effect/kit', '@other/kit'),
    });
    expect(messageOf(await checkApiReport(scoped, 'kit', 'write'))).toBe(needsTypes('kit'));
    expect(existsSync(path.join(scoped, KIT_REPORT))).toBe(false);

    const rooted = kitFixture({
      [KIT_MANIFEST]: kitManifest(KIT_EXPORTS, {
        exports: { '.': { types: './dist/index.d.ts' } },
      }),
      'packages/kit/dist/index.d.ts': ADDED,
    });
    expect(await kitStatus(rooted, 'write')).toBe('written');
    expect(read(rooted, KIT_REPORT)).toBe(
      (await rootReport(ADDED)).replaceAll('@better-effect/demo', '@better-effect/kit'),
    );
  });
});
