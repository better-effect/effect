import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { reportProblems, reportedPackages } from '../api-report-inventory.ts';
import { hasRootExport, rootlessCliReport } from '../api-report-settings.ts';
import { messageOf } from '@better-effect/tools-test-support/results';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import {
  CHECK_TIMEOUT_MS,
  DEMO_MANIFEST,
  MANIFEST,
  REPORT,
  REPOSITORY_ROOT,
  SOURCE_CONDITION,
  read,
  tempDir,
  useApiReportSandbox,
} from './support/api-report-fixtures.ts';
import { writeTree } from '@better-effect/tools-test-support/isolated-git';
import { isRecordOrArray } from '@better-effect/kernel/guards';

interface Target {
  readonly executor: string;
  readonly options: { readonly command: string };
  readonly cache?: boolean;
}

type Targets = Readonly<Record<string, Target>>;

interface GateTree {
  readonly targets?: Targets;
  readonly projectText?: string | null;
  readonly checkDefault?: object;
  readonly writeDefault?: object;
  readonly tracked?: boolean;
  readonly privateRootEntry?: boolean;
  readonly manifest?: string;
  readonly noReport?: boolean;
}

const PROJECT = 'packages/demo/project.json';

const SOURCE_COMMAND = `node ${SOURCE_CONDITION} tools/scripts/api-report.ts demo`;

const OLD_COMMAND = 'node tools/scripts/api-report.ts demo';

const CHECK_COMMAND = SOURCE_COMMAND;

const CHECK_TARGET: Target = { executor: 'nx:run-commands', options: { command: CHECK_COMMAND } };

const CLI_ROOTLESS_MANIFEST = JSON.stringify({
  name: '@better-effect/cli',
  exports: { './package.json': './package.json' },
  publishConfig: { exports: { './package.json': './package.json' } },
  bin: { 'better-effect': './dist/main.js' },
});

const ROOTLESS_DEMO_MANIFEST = JSON.stringify({
  name: '@better-effect/demo',
  exports: { './package.json': './package.json' },
  publishConfig: { exports: { './package.json': './package.json' } },
});

const KIT_MANIFEST = 'packages/kit/package.json';

const ROOTLESS_KIT_EXPORTS = {
  './demo': { types: './dist/demo.d.ts', import: './dist/demo.js' },
  './package.json': './package.json',
};

const ROOTLESS_KIT_MANIFEST = JSON.stringify({
  name: '@better-effect/kit',
  exports: ROOTLESS_KIT_EXPORTS,
  publishConfig: { exports: ROOTLESS_KIT_EXPORTS },
});

const WRITE_TARGET: Target = {
  executor: 'nx:run-commands',
  options: { command: `${CHECK_COMMAND} --write` },
};

const BOTH_TARGETS: Targets = { 'api-report': CHECK_TARGET, 'api-report-write': WRITE_TARGET };

const BUILT = ['build', '^build'];

const API_REPORT_SOURCES: string[] = [
  '{workspaceRoot}/tools/scripts/api-report.ts',
  '{workspaceRoot}/tools/scripts/api-report-error.ts',
  '{workspaceRoot}/tools/scripts/api-report-settings.ts',
  '{workspaceRoot}/tools/scripts/airlocks/api-report-io.ts',
  '{workspaceRoot}/tools/scripts/changed-lint-public.ts',
  '{workspaceRoot}/packages/tools/io/src/**/*',
  '{workspaceRoot}/packages/core/package.json',
  '{workspaceRoot}/packages/core/src/**/*',
  '{workspaceRoot}/packages/kernel/package.json',
  '{workspaceRoot}/packages/kernel/src/**/*',
];

const CHECK_NAMED = /api-report(?!-write)/;

const WRITE_NAMED = /api-report-write/;

function field(value: unknown, key: string): unknown {
  return isRecordOrArray(value) ? value[key] : undefined;
}

function keysOf(value: unknown): readonly string[] {
  return isRecordOrArray(value) ? Object.keys(value) : [];
}

async function cliReportChecks(manifest: string) {
  const root = tempDir('cli-report-checks');
  writeTree(root, { 'packages/cli/package.json': manifest });
  const parsed: unknown = JSON.parse(manifest);
  return {
    hasRoot: hasRootExport(parsed),
    folders: assertOk(await reportedPackages(root)),
    shortcut: await rootlessCliReport(root, 'cli', 'check'),
  };
}

function git(root: string, ...args: readonly string[]): void {
  execFileSync('git', [...args], { cwd: root, stdio: 'pipe' });
}

function projectText(tree: GateTree): string | null {
  if (tree.projectText !== undefined) {
    return tree.projectText;
  }
  return JSON.stringify({ name: 'demo', targets: tree.targets ?? BOTH_TARGETS });
}

function secretManifest(tree: GateTree): string {
  const rootEntry = tree.privateRootEntry === true ? { exports: { '.': './src/index.ts' } } : {};
  return JSON.stringify({ name: '@better-effect/secret', private: true, ...rootEntry });
}

function gateTree(tree: GateTree = {}): string {
  const root = tempDir('gate');
  const project = projectText(tree);
  writeTree(root, {
    'nx.json': JSON.stringify({
      targetDefaults: {
        'api-report': tree.checkDefault ?? { cache: true, dependsOn: BUILT },
        'api-report-write': tree.writeDefault ?? { cache: false, dependsOn: BUILT },
      },
    }),
    [MANIFEST]: tree.manifest ?? DEMO_MANIFEST,
    'packages/secret/package.json': secretManifest(tree),
    ...(project === null ? {} : { [PROJECT]: project }),
  });
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '--all');
  if (tree.noReport ?? false) return root;
  writeTree(root, { [REPORT]: '## API Report File for "@better-effect/demo"\n' });
  if (tree.tracked ?? true) {
    git(root, 'add', '--', REPORT);
  }
  return root;
}

function isReportable(manifest: unknown): boolean {
  const published = field(field(manifest, 'publishConfig'), 'exports');
  return (
    (field(manifest, 'private') !== true && field(manifest, 'name') !== '@better-effect/cli') ||
    field(field(manifest, 'exports'), '.') !== undefined ||
    field(published, '.') !== undefined
  );
}

function reportableFolders(): readonly string[] {
  const packages = path.join(REPOSITORY_ROOT, 'packages');
  return readdirSync(packages)
    .filter((folder) => existsSync(path.join(packages, folder, 'package.json')))
    .filter((folder) => isReportable(JSON.parse(read(packages, `${folder}/package.json`))))
    .toSorted();
}

useApiReportSandbox();

describe('api-report: the repository gate', { timeout: CHECK_TIMEOUT_MS }, () => {
  it('[AR-09] every published package and every private package with a root entry takes part in the report gate (valid)', async () => {
    const reported = assertOk(await reportedPackages(REPOSITORY_ROOT));
    expect(reported).toStrictEqual(reportableFolders());
    expect(reported).toContain('kernel');
    expect(reported).toContain('kit');
    expect(assertOk(await reportProblems(REPOSITORY_ROOT))).toEqual([]);

    const manifest: unknown = JSON.parse(read(REPOSITORY_ROOT, KIT_MANIFEST));
    expect(field(manifest, 'name')).toBe('@better-effect/kit');
    const exports = field(manifest, 'exports');
    const published = field(field(manifest, 'publishConfig'), 'exports');
    const keys = keysOf(exports);
    expect(keysOf(published)).toStrictEqual(keys);
    expect(keys).toEqual(expect.arrayContaining(['./core', './schedule', './package.json']));
    for (const key of keys.filter((name) => name !== './package.json')) {
      expect(key).toMatch(/^\.\/[a-z][a-z0-9-]*$/);
      const folder = key.slice(2);
      const dist = {
        types: `./dist/${folder}.d.ts`,
        import: `./dist/${folder}.js`,
        default: `./dist/${folder}.js`,
      };
      expect(reported).toContain(folder);
      expect(field(field(manifest, 'dependencies'), `@better-effect/${folder}`)).toBe(
        'workspace:^',
      );
      expect(field(exports, key)).toStrictEqual({
        '@better-effect/source': `./src/${folder}.ts`,
        ...dist,
      });
      expect(field(published, key)).toStrictEqual(dist);
    }
  });

  it('[AR-2142-1] [regression] a public rootless kit needs both report targets and a tracked report (invalid)', async () => {
    const root = gateTree();
    writeTree(root, { [KIT_MANIFEST]: ROOTLESS_KIT_MANIFEST });
    const command = `node ${SOURCE_CONDITION} tools/scripts/api-report.ts kit`;
    const noTarget = '@better-effect/kit: packages/kit/project.json has no';
    expect(assertOk(await reportedPackages(root))).toStrictEqual(['demo', 'kit']);
    expect(assertOk(await reportProblems(root))).toStrictEqual([
      `${noTarget} "api-report" target: add it with the command "${command}"`,
      `${noTarget} "api-report-write" target: add it with the command "${command} --write"`,
      '@better-effect/kit: packages/kit/etc/kit.api.md is not in git: run pnpm nx run kit:api-report-write and add the report',
    ]);
  });

  for (const [what, tree, named] of [
    ['no api-report target', { targets: { 'api-report-write': WRITE_TARGET } }, CHECK_NAMED],
    ['no api-report-write target', { targets: { 'api-report': CHECK_TARGET } }, WRITE_NAMED],
    [
      'a write command without --write',
      { targets: { ...BOTH_TARGETS, 'api-report-write': CHECK_TARGET } },
      WRITE_NAMED,
    ],
    ['a report git does not track', { tracked: false }, /packages\/demo\/etc\/demo\.api\.md/],
    ['a write default without cache false', { writeDefault: { dependsOn: BUILT } }, WRITE_NAMED],
    [
      'a write target that sets cache true',
      { targets: { ...BOTH_TARGETS, 'api-report-write': { ...WRITE_TARGET, cache: true } } },
      WRITE_NAMED,
    ],
    [
      'an api-report default without ^build',
      { checkDefault: { cache: true, dependsOn: ['build'] } },
      CHECK_NAMED,
    ],
    [
      'a command without the source condition',
      {
        targets: {
          ...BOTH_TARGETS,
          'api-report': { executor: 'nx:run-commands', options: { command: OLD_COMMAND } },
        },
      },
      CHECK_NAMED,
    ],
  ] as const) {
    it(`[AR-10] a package that leaves the report gate is a problem: ${what} (invalid)`, async () => {
      expect(assertOk(await reportProblems(gateTree()))).toEqual([]);
      const problems = assertOk(await reportProblems(gateTree(tree)));
      expect(problems).toHaveLength(1);
      expect(problems[0]?.startsWith('@better-effect/demo:')).toBe(true);
      expect(problems[0]).toMatch(named);
    });
  }

  it('[AR-11] a package without project.json has one problem per target (exceptional)', async () => {
    const problems = assertOk(await reportProblems(gateTree({ projectText: null })));
    expect(problems).toHaveLength(2);
    expect(problems.filter((problem) => problem.startsWith('@better-effect/demo:'))).toHaveLength(
      2,
    );
    expect(problems.some((problem) => CHECK_NAMED.test(problem))).toBe(true);
    expect(problems.some((problem) => problem.includes('api-report-write'))).toBe(true);
  });

  it('[AR-11] a project.json that is not JSON is a failure result that names it (exceptional)', async () => {
    const result = await reportProblems(gateTree({ projectText: '{ not json' }));
    expect(result.kind === 'failure' ? result.error.name : result.kind).toBe('ApiReportUsageError');
    expect(messageOf(result)).toContain(PROJECT);
  });

  it('[AR-17] a private package with a root entry takes part in the report gate (invalid)', async () => {
    const problems = assertOk(await reportProblems(gateTree({ privateRootEntry: true })));
    expect(problems).toHaveLength(3);
    expect(problems.filter((problem) => problem.startsWith('@better-effect/secret:'))).toHaveLength(
      3,
    );
    expect(problems.some((problem) => CHECK_NAMED.test(problem))).toBe(true);
    expect(problems.some((problem) => problem.includes('api-report-write'))).toBe(true);
    expect(problems.some((problem) => problem.includes('packages/secret/etc/secret.api.md'))).toBe(
      true,
    );
  });

  it('[AR-18] [regression] a private package with no root entry stays out (valid)', async () => {
    const root = gateTree();
    expect(assertOk(await reportedPackages(root))).toStrictEqual(['demo']);
    expect(assertOk(await reportProblems(root))).toStrictEqual([]);
  });

  it('[AR-1538-4] [regression] a published non-CLI package with no root export stays in the report gate (valid)', async () => {
    const root = gateTree({ manifest: ROOTLESS_DEMO_MANIFEST });
    expect(assertOk(await reportedPackages(root))).toStrictEqual(['demo']);
    expect(assertOk(await reportProblems(root))).toStrictEqual([]);
  });

  it('[AR-1538-5] a rootless package is identified by name in either folder @DL-268', async () => {
    const other = JSON.stringify({
      name: '@better-effect/other',
      exports: { './package.json': './package.json' },
    });
    const otherLikeCli = CLI_ROOTLESS_MANIFEST.replaceAll(
      '@better-effect/cli',
      '@better-effect/other',
    );
    for (const folder of ['cli', 'demo']) {
      const root = tempDir('identity');
      const manifest = `packages/${folder}/package.json`;
      writeTree(root, { [manifest]: CLI_ROOTLESS_MANIFEST });
      expect(assertOk(await reportedPackages(root))).toStrictEqual([]);
      writeTree(root, { [manifest]: other });
      expect(assertOk(await reportedPackages(root))).toStrictEqual([folder]);
      writeTree(root, { [manifest]: otherLikeCli });
      expect(assertOk(await reportedPackages(root))).toStrictEqual([folder]);
    }
  });

  it('[AR-3400-1] [regression] a local root export participates and skips the CLI shortcut', async () => {
    const checks = await cliReportChecks(
      JSON.stringify({
        name: '@better-effect/cli',
        exports: { '.': './index.js' },
      }),
    );
    expect(checks).toStrictEqual({ hasRoot: true, folders: ['cli'], shortcut: undefined });
  });

  it('[AR-3400-2] [regression] a published root export participates and skips the CLI shortcut', async () => {
    const checks = await cliReportChecks(
      JSON.stringify({
        name: '@better-effect/cli',
        exports: { './package.json': './package.json' },
        publishConfig: { exports: { '.': './index.js' } },
      }),
    );
    expect(checks).toStrictEqual({ hasRoot: true, folders: ['cli'], shortcut: undefined });
  });

  it('[AR-3400-3] [regression] a null root entry counts in either export map', async () => {
    const local = await cliReportChecks(
      JSON.stringify({
        name: '@better-effect/cli',
        exports: { '.': null },
      }),
    );
    const published = await cliReportChecks(
      JSON.stringify({
        name: '@better-effect/cli',
        exports: { './package.json': './package.json' },
        publishConfig: { exports: { '.': null } },
      }),
    );
    expect(local).toStrictEqual({ hasRoot: true, folders: ['cli'], shortcut: undefined });
    expect(published).toStrictEqual({ hasRoot: true, folders: ['cli'], shortcut: undefined });
  });

  it('[AR-3400-4] [regression] package subpaths without a root leave the CLI shortcut active', async () => {
    const checks = await cliReportChecks(CLI_ROOTLESS_MANIFEST);
    expect(checks).toStrictEqual({
      hasRoot: false,
      folders: [],
      shortcut: {
        kind: 'ok',
        value: {
          packageName: '@better-effect/cli',
          reportPath: 'packages/cli/etc/cli.api.md',
          status: 'unchanged',
          diff: [],
          messages: [],
        },
      },
    });
  });

  it('[AR-26] [regression] a rootless CLI package stays out of the report gate (valid)', async () => {
    const root = gateTree({ manifest: CLI_ROOTLESS_MANIFEST, noReport: true });
    expect(assertOk(await reportedPackages(root))).toStrictEqual([]);
    expect(assertOk(await reportProblems(root))).toStrictEqual([]);
  });

  it('[AR-19] the kernel and the kit package are published (valid)', () => {
    const privacy = ['kernel', 'kit'].map((folder) => {
      const manifest: unknown = JSON.parse(
        read(REPOSITORY_ROOT, `packages/${folder}/package.json`),
      );
      return [folder, field(manifest, 'private')];
    });
    expect(privacy).toStrictEqual([
      ['kernel', undefined],
      ['kit', false],
    ]);
  });

  it('[AR-14] the report cache key covers every file the script loads and the core and kernel sources', () => {
    const nx: unknown = JSON.parse(read(REPOSITORY_ROOT, 'nx.json'));
    const inputs = field(field(field(nx, 'targetDefaults'), 'api-report'), 'inputs');
    expect(Array.isArray(inputs) ? inputs : []).toEqual(expect.arrayContaining(API_REPORT_SOURCES));
  });
});
