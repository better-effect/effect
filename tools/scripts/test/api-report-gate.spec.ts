import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { ApiReportUsageError, reportProblems, reportedPackages } from '../api-report.ts';
import {
  CHECK_TIMEOUT_MS,
  DEMO_MANIFEST,
  MANIFEST,
  REPORT,
  REPOSITORY_ROOT,
  read,
  tempDir,
  useApiReportSandbox,
  write,
} from './support/api-report-fixtures.ts';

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
}

const PROJECT = 'packages/demo/project.json';

const CHECK_COMMAND = 'node tools/scripts/api-report.ts demo';

const CHECK_TARGET: Target = { executor: 'nx:run-commands', options: { command: CHECK_COMMAND } };

const WRITE_TARGET: Target = {
  executor: 'nx:run-commands',
  options: { command: `${CHECK_COMMAND} --write` },
};

const BOTH_TARGETS: Targets = { 'api-report': CHECK_TARGET, 'api-report-write': WRITE_TARGET };

const BUILT = ['build', '^build'];

const CHECK_NAMED = /api-report(?!-write)/;

const WRITE_NAMED = /api-report-write/;

function git(root: string, ...args: readonly string[]): void {
  execFileSync('git', [...args], { cwd: root, stdio: 'pipe' });
}

function projectText(tree: GateTree): string | null {
  if (tree.projectText !== undefined) {
    return tree.projectText;
  }
  return JSON.stringify({ name: 'demo', targets: tree.targets ?? BOTH_TARGETS });
}

function gateTree(tree: GateTree = {}): string {
  const root = tempDir('gate');
  const project = projectText(tree);
  write(root, {
    'nx.json': JSON.stringify({
      targetDefaults: {
        'api-report': tree.checkDefault ?? { cache: true, dependsOn: BUILT },
        'api-report-write': tree.writeDefault ?? { cache: false, dependsOn: BUILT },
      },
    }),
    [MANIFEST]: DEMO_MANIFEST,
    'packages/secret/package.json': JSON.stringify({
      name: '@better-effect/secret',
      private: true,
    }),
    ...(project === null ? {} : { [PROJECT]: project }),
  });
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '--all');
  write(root, { [REPORT]: '## API Report File for "@better-effect/demo"\n' });
  if (tree.tracked ?? true) {
    git(root, 'add', '--', REPORT);
  }
  return root;
}

function publishedFolders(): readonly string[] {
  const packages = path.join(REPOSITORY_ROOT, 'packages');
  return readdirSync(packages)
    .filter((folder) => existsSync(path.join(packages, folder, 'package.json')))
    .filter((folder) => !/"private":\s*true/.test(read(packages, `${folder}/package.json`)))
    .sort();
}

useApiReportSandbox();

describe('api-report: the repository gate', { timeout: CHECK_TIMEOUT_MS }, () => {
  it('[AR-09] every published package of the repository takes part in the report gate (valid)', () => {
    expect(reportedPackages(REPOSITORY_ROOT)).toStrictEqual(publishedFolders());
    expect(reportProblems(REPOSITORY_ROOT)).toStrictEqual([]);
  });

  it.each([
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
  ])(
    '[AR-10] a package that leaves the report gate is a problem: %s (invalid)',
    (_what, tree, named) => {
      expect(reportProblems(gateTree())).toStrictEqual([]);
      const problems = reportProblems(gateTree(tree));
      expect(problems).toHaveLength(1);
      expect(problems[0]?.startsWith('@better-effect/demo:')).toBe(true);
      expect(problems[0]).toMatch(named);
    },
  );

  it('[AR-11] a package without project.json has one problem per target (exceptional)', () => {
    const problems = reportProblems(gateTree({ projectText: null }));
    expect(problems).toHaveLength(2);
    expect(problems.filter((problem) => problem.startsWith('@better-effect/demo:'))).toHaveLength(
      2,
    );
    expect(problems.some((problem) => CHECK_NAMED.test(problem))).toBe(true);
    expect(problems.some((problem) => WRITE_NAMED.test(problem))).toBe(true);
  });

  it('[AR-11] a project.json that is not JSON throws a usage error that names it (exceptional)', () => {
    const root = gateTree({ projectText: '{ not json' });
    expect(() => reportProblems(root)).toThrow(ApiReportUsageError);
    expect(() => reportProblems(root)).toThrow(PROJECT);
  });
});
