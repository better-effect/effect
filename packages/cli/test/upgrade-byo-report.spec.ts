import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { planDependencies } from '../src/deps.ts';
import type { Ports } from '../src/ports.ts';
import { buildReport, renderMarkdown } from '../src/report.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  FIXTURE_TSCONFIG,
  PIPELINE_TEST_TIMEOUT_MS,
  realPorts,
  writeTree,
} from './support/project.ts';
import { parts } from './support/report-fixtures.ts';

const MIGRATED = "import { z } from 'zod/mini';\nexport const name = z.string();\n";
const DECLARED = { zod: '^3.25.0' };
const ENTRY = { area: 'validator', name: 'zod', version: '^3.25.0' };
const LINE = 'Bring your own: validator zod ^3.25.0';

const PORTS: Ports = {
  ...realPorts,
  git: {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  },
};

const tops: string[] = [];

afterAll(async () => {
  await Promise.all(tops.splice(0).map(async (dir) => rm(dir, { recursive: true, force: true })));
});

async function project(dependencies: Readonly<Record<string, string>>): Promise<string> {
  const top = await mkdtemp(join(tmpdir(), 'be-byo-'));
  tops.push(top);
  const dir = join(top, 'proj');
  await mkdir(join(dir, '.git'), { recursive: true });
  await writeTree(dir, {
    'package.json': JSON.stringify({ name: 'app', engines: { node: '>=20' }, dependencies }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    'tsconfig.json': FIXTURE_TSCONFIG,
    'src/index.ts': 'export const old = 1;\n',
  });
  return dir;
}

function stages(dir: string, planner: UpgradeStages['planDependencies']): Partial<UpgradeStages> {
  return {
    codemod: async () => {
      await writeTree(dir, { 'src/index.ts': MIGRATED });
      return {
        passes: 1,
        changedFiles: ['src/index.ts'],
        maxPassesReached: false,
        errors: [],
        applied: [],
        residual: [],
      };
    },
    compose: async () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    planDependencies: planner,
    applyDependencies: async (_project, plan) =>
      Promise.resolve({
        changes: plan.changes,
        installCode: undefined,
        installOutput: '',
        exitCode: 0,
      }),
    repair: async () =>
      Promise.resolve({
        rounds: 0,
        changedFiles: [],
        remaining: [],
        unknownFailureSites: [],
        exitCode: 0,
      }),
    check: async () =>
      Promise.resolve({
        findings: [],
        warnings: [],
        clean: true,
        progress: { files: 1, filesWithEffect: 1 },
        exitCode: 0,
      }),
  };
}

async function migrate(
  dependencies: Readonly<Record<string, string>>,
  planner: UpgradeStages['planDependencies'] = planDependencies,
) {
  const dir = await project(dependencies);
  const code = await valueOfOp(
    upgrade(
      {
        cwd: dir,
        install: false,
        bench: false,
        reportDir: 'be-migration',
        timeout: 'wait-for-cleanup',
        importStyle: 'packages',
        allowNodeMismatch: false,
        nodeVersion: 'v24.0.0',
        stages: stages(dir, planner),
      },
      PORTS,
    ),
  );
  const read = async (name: string): Promise<string> =>
    readFile(join(dir, 'be-migration', name), 'utf8');
  const report: unknown = JSON.parse(await read('report.json'));
  const lines = (await read('report.md')).split('\n');
  return { code, report, lines };
}

const byoLines = (lines: readonly string[]): readonly string[] =>
  lines.filter((line) => line.startsWith('Bring your own'));

function dependencySection(lines: readonly string[]): readonly string[] {
  const start = lines.indexOf('## Dependencies');
  return lines.slice(start, lines.indexOf('', start));
}

function expectDefault(outcome: Awaited<ReturnType<typeof migrate>>): void {
  expect(outcome.code).toBe(0);
  expect(outcome.report).toHaveProperty('mode', 'default');
  expect(outcome.report).not.toHaveProperty('dependencies.byo');
  expect(outcome.lines[1]?.startsWith('Mode default ')).toBe(true);
  expect(byoLines(outcome.lines)).toStrictEqual([]);
}

describe('upgrade report: the kept replacement packages', () => {
  it(
    '[BYR-01] a kept zod range gives mode byo, its entry and one line in both reports @DL-509',
    async () => {
      const outcome = await migrate(DECLARED);
      expect(outcome.code).toBe(0);
      expect(outcome.report).toHaveProperty('mode', 'byo');
      expect(outcome.report).toHaveProperty('dependencies.byo', [ENTRY]);
      expect(outcome.lines[0]).toBe('# be-codemod migration report');
      expect(outcome.lines[1]?.startsWith('Mode byo ')).toBe(true);
      expect(byoLines(dependencySection(outcome.lines))).toStrictEqual([LINE]);
      expect(byoLines(outcome.lines)).toStrictEqual([LINE]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[BYR-02] [regression] a run that keeps no area reports the default mode with no new key or line @DL-509',
    async () => {
      expectDefault(await migrate({}));
      expectDefault(
        await migrate(DECLARED, (...args) => ({ ...planDependencies(...args), byo: [] })),
      );
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[BYR-03] [regression] an empty list of kept packages renders no line @DL-509', () => {
    const base = parts();
    const report = buildReport({ ...base, dependencies: { ...base.dependencies, byo: [] } });
    expect(report.dependencies.byo).toStrictEqual([]);
    expect(renderMarkdown(report)).toBe(renderMarkdown(buildReport(base)));
  });
});
