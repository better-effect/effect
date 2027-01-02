import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeClock } from '@better-effect/kernel';
import { expect } from '@rstest/core';
import type { CodemodResult } from '../../src/codemod.ts';
import type { Ports } from '../../src/ports.ts';
import type { CheckResult } from '../../src/types.ts';
import { upgrade } from '../../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../../src/upgrade.ts';
import { valueOfOp } from './op-value.ts';
import { FIXTURE_TSCONFIG, realPorts, writeTree } from './project.ts';

export const MARKER = 'jane-doe-home';
const tops: string[] = [];

export async function cleanupPlaces(): Promise<void> {
  await Promise.all(tops.splice(0).map(async (dir) => rm(dir, { recursive: true, force: true })));
}

export const FILES: Readonly<Record<string, string>> = {
  'package.json': JSON.stringify({ name: 'app', engines: { node: '>=20' } }),
  'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  'tsconfig.json': FIXTURE_TSCONFIG,
  'src/index.ts': 'export const x = 1;\n',
};

type Layout = 'root' | 'nested' | 'none';

export interface Place {
  readonly top: string;
  readonly realTop: string;
  readonly base: string;
  readonly project: string;
}

export async function place(layout: Layout, parent = MARKER): Promise<Place> {
  const top = await mkdtemp(join(tmpdir(), 'be-portable-'));
  tops.push(top);
  const base = join(top, parent);
  const repo = join(base, 'repo');
  const project = layout === 'nested' ? join(repo, 'lambda', 'router') : join(base, 'proj');
  await writeTree(project, FILES);
  if (layout !== 'none') {
    await mkdir(join(layout === 'nested' ? repo : project, '.git'), { recursive: true });
  }
  return { top, realTop: await realpath(top), base, project };
}

export const CODEMOD_OK: CodemodResult = {
  passes: 1,
  changedFiles: [],
  residual: [],
  maxPassesReached: false,
  errors: [],
};

function checkWith(findings: readonly string[]): CheckResult {
  return {
    findings: findings.map((message) => ({ rule: 'CK-01', file: 'src/index.ts', message })),
    warnings: [],
    clean: findings.length === 0,
    progress: { files: 1, filesWithEffect: 0 },
    exitCode: findings.length === 0 ? 0 : 1,
  };
}

export interface StubChoices {
  readonly codemod?: CodemodResult;
  readonly findings?: readonly string[];
  readonly generateError?: string;
  readonly cwds?: string[];
  readonly harness?: UpgradeStages['harness'];
}

export function stubs(choices: StubChoices = {}): Partial<UpgradeStages> {
  return {
    codemod: async (options) => {
      choices.cwds?.push(options.cwd);
      return Promise.resolve(choices.codemod ?? CODEMOD_OK);
    },
    compose: async () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    appLayout: async () => Promise.resolve({ written: [], lines: [] }),
    generate: async () =>
      choices.generateError === undefined
        ? Promise.resolve([])
        : Promise.reject(new Error(choices.generateError)),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: async (_project, plan) =>
      Promise.resolve({
        changes: plan.changes,
        installCode: undefined,
        installOutput: '',
        exitCode: 0,
      }),
    repair: async () =>
      Promise.resolve({
        rounds: 1,
        changedFiles: [],
        remaining: [],
        unknownFailureSites: [],
        exitCode: 0,
      }),
    check: async () => Promise.resolve(checkWith(choices.findings ?? [])),
    ...(choices.harness === undefined ? {} : { harness: choices.harness }),
  };
}

export const PINNED = { clock: fakeClock({ now: 1_000 }) };

export const REAL_PORTS: Ports = {
  ...realPorts,
  git: {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  },
};

export function optionsFor(cwd: string, more: Partial<UpgradeOptions> = {}): UpgradeOptions {
  return {
    cwd,
    install: false,
    bench: false,
    reportDir: 'be-migration',
    timeout: 'wait-for-cleanup',
    importStyle: 'packages',
    allowNodeMismatch: false,
    nodeVersion: 'v24.0.0',
    ...more,
  };
}

const NAMES = ['report.json', 'report.md', 'upgrade.json'] as const;

type Written = Readonly<Record<(typeof NAMES)[number], string>>;

export async function readReportDir(project: string, dir = 'be-migration'): Promise<Written> {
  const [json, markdown, record] = await Promise.all(
    NAMES.map(async (name) => readFile(join(project, dir, name), 'utf8')),
  );
  return { 'report.json': json ?? '', 'report.md': markdown ?? '', 'upgrade.json': record ?? '' };
}

export function pathOf(value: unknown, ...keys: readonly string[]): unknown {
  let current = value;
  for (const key of keys) {
    current =
      typeof current === 'object' && current !== null ? Reflect.get(current, key) : undefined;
  }
  return current;
}

export function rootOf(written: Written): string | undefined {
  const root = pathOf(JSON.parse(written['report.json']), 'project', 'root');
  return typeof root === 'string' ? root : undefined;
}

export async function runIn(
  where: Place,
  more: Partial<UpgradeOptions> = {},
  choices: StubChoices = {},
): Promise<Written> {
  await valueOfOp(
    upgrade({ ...optionsFor(where.project, more), stages: stubs(choices) }, REAL_PORTS, PINNED),
  );
  return readReportDir(where.project, more.reportDir);
}

export function expectNoLeak(written: Written, where: Place): void {
  for (const text of Object.values(written)) {
    expect(text).not.toContain(where.project);
    expect(text).not.toContain(where.base);
    expect(text).not.toContain(where.top);
    expect(text).not.toContain(where.realTop);
    expect(text).not.toContain(MARKER);
  }
}
