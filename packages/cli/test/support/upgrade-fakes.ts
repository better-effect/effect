import { unreachable } from '@better-effect/core';
import type { Worktree } from '../../src/bench/types.ts';
import type { CodemodResult } from '../../src/codemod.ts';
import type { HarnessResult } from '../../src/harness.ts';
import type { CheckResult, GeneratedModuleId, ProjectInfo } from '../../src/types.ts';
import type { UpgradeOptions, UpgradeStages } from '../../src/upgrade.ts';
import { fakeWorld } from './fake-ports.ts';
import type { FakeWorld } from './fake-ports.ts';
import { harnessResult } from './harness-result.ts';

export const CWD = '/work/app';
export const FILES: Readonly<Record<string, string>> = {
  [`${CWD}/package.json`]: JSON.stringify({
    name: 'app',
    engines: { node: '>=20' },
    dependencies: { effect: '3.0.0' },
  }),
  [`${CWD}/pnpm-lock.yaml`]: 'lockfileVersion: 9\n',
  [`${CWD}/tsconfig.json`]: '{}',
  [`${CWD}/src/index.ts`]:
    "import { Effect } from 'effect';\nexport const x = Effect.succeed(1);\n",
};

export const BASE: UpgradeOptions = {
  cwd: CWD,
  install: true,
  bench: false,
  reportDir: 'be-migration',
  timeout: 'wait-for-cleanup',
  importStyle: 'packages',
  allowNodeMismatch: false,
  nodeVersion: 'v24.0.0',
};

const CLEAN_CHECK: CheckResult = {
  findings: [],
  warnings: [],
  clean: true,
  progress: { files: 1, filesWithEffect: 0 },
  exitCode: 0,
};

export const CODEMOD_OK: CodemodResult = {
  passes: 2,
  changedFiles: ['src/index.ts'],
  residual: [],
  maxPassesReached: false,
  errors: [],
};

export interface Fakes {
  readonly log: string[];
  readonly harnessCalls: { before: Worktree; after: Worktree }[];
  readonly codemodCalls: { only: string | undefined }[];
  readonly planCalls: { source: string; install: boolean | undefined; importStyle: string }[];
  readonly stages: Partial<UpgradeStages>;
}

interface FakeChoices {
  readonly codemod?: CodemodResult;
  readonly remaining?: number;
  readonly check?: CheckResult;
  readonly harness?: HarnessResult;
  readonly throwIn?: string;
  readonly installCode?: 0 | 7;
  readonly harnessError?: Error;
  readonly generated?: readonly GeneratedModuleId[];
}

export function fakes(choices: FakeChoices = {}): Fakes {
  const log: string[] = [];
  const harnessCalls: Fakes['harnessCalls'] = [];
  const codemodCalls: Fakes['codemodCalls'] = [];
  const planCalls: Fakes['planCalls'] = [];
  const step = (name: string): void => {
    log.push(name);
    if (choices.throwIn === name) return unreachable(`boom in ${name}`);
  };
  const stages: Partial<UpgradeStages> = {
    codemod: async (options) => {
      step('codemod');
      codemodCalls.push({ only: options.only });
      return Promise.resolve(choices.codemod ?? CODEMOD_OK);
    },
    compose: async () => {
      step('compose');
      return Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] });
    },
    generate: async () => {
      step('generate');
      return Promise.resolve(
        (choices.generated ?? []).map((path) => ({
          module: path,
          path,
          status: 'written' as const,
        })),
      );
    },
    planDependencies: (project: ProjectInfo, _used, source, options) => {
      step('deps');
      planCalls.push({
        source: source.kind === 'tarballs' ? source.dir : 'registry',
        install: options?.install,
        importStyle: project.importStyle,
      });
      return {
        packageJsonPath: 'package.json',
        changes: [],
        install: options?.install ?? true,
      };
    },
    applyDependencies: async (_project, plan) =>
      Promise.resolve({
        changes: plan.changes,
        installCode: plan.install ? (choices.installCode ?? 0) : undefined,
        installOutput: '',
        exitCode: choices.installCode ?? 0,
      }),
    lintConfig: async () => {
      step('lintConfig');
      return Promise.resolve({ outcomes: [], changedFiles: [], notes: [] });
    },
    repair: async () => {
      step('repair');
      const remaining = choices.remaining ?? 0;
      return Promise.resolve({
        rounds: 1,
        changedFiles: [],
        remaining: Array.from({ length: remaining }, () => ({
          file: 'src/index.ts',
          line: 1,
          column: 1,
          code: 2322,
          message: 'bad',
        })),
        unknownFailureSites: [],
        exitCode: remaining > 0 ? (3 as const) : (0 as const),
      });
    },
    check: async () => {
      step('check');
      return Promise.resolve(choices.check ?? CLEAN_CHECK);
    },
    harness: async (before, after) => {
      step('harness');
      harnessCalls.push({ before, after });
      return choices.harnessError === undefined
        ? Promise.resolve(choices.harness ?? harnessResult(0))
        : Promise.reject(choices.harnessError);
    },
  };
  return { log, harnessCalls, codemodCalls, planCalls, stages };
}

export function world(): FakeWorld {
  return fakeWorld({ files: FILES });
}

export const FINDING_CHECK: CheckResult = {
  findings: [{ rule: 'CK-01', file: 'src/index.ts', message: 'effect import left' }],
  warnings: [],
  clean: false,
  progress: { files: 1, filesWithEffect: 1 },
  exitCode: 1,
};
