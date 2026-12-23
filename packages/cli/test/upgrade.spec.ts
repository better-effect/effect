import { unreachable } from '@better-effect/core';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { BenchError } from '../src/bench/types.ts';
import type { Worktree } from '../src/bench/types.ts';
import { runCodemod } from '../src/codemod.ts';
import type { CodemodResult } from '../src/codemod.ts';
import type { ExitCode } from '../src/exit-codes.ts';
import type { HarnessResult } from '../src/harness.ts';
import { applyDependencies, planDependencies } from '../src/deps.ts';
import { exitCodeOf, parseUpgradeArgs, upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeRecord, UpgradeStages } from '../src/upgrade.ts';
import type { CheckResult, GeneratedModuleId, ProjectInfo } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { harnessResult } from './support/harness-result.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  loadMappingTable,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp, valuedOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const CWD = '/work/app';
const FILES: Readonly<Record<string, string>> = {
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

const BASE: UpgradeOptions = {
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

const CODEMOD_OK: CodemodResult = {
  passes: 2,
  changedFiles: ['src/index.ts'],
  residual: [],
  maxPassesReached: false,
  errors: [],
};

interface Fakes {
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

function fakes(choices: FakeChoices = {}): Fakes {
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

function world(): FakeWorld {
  return fakeWorld({ files: FILES });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fieldOf(value: unknown, key: string): unknown {
  return isRecord(value) ? Reflect.get(value, key) : undefined;
}

function isUpgradeRecord(value: unknown): value is UpgradeRecord {
  return isRecord(value) && typeof value['exitCode'] === 'number' && Array.isArray(value['stages']);
}

function isReportView(value: unknown): value is ReportView {
  return (
    isRecord(value) &&
    Array.isArray(value['problems']) &&
    isRecord(value['summary']) &&
    Array.isArray(value['files'])
  );
}

function readReport(text: string): ReportView {
  const parsed: unknown = JSON.parse(text);
  return isReportView(parsed) ? parsed : unreachable('report.json is not a migration report');
}

function worldJSON(w: FakeWorld, relative: string): unknown {
  const parsed: unknown = JSON.parse(w.files.get(`${CWD}/${relative}`) ?? '{}');
  return parsed;
}

function dependenciesOf(manifest: unknown): Readonly<Record<string, unknown>> {
  const dependencies = fieldOf(manifest, 'dependencies');
  return isRecord(dependencies) ? dependencies : {};
}

function removedNamesOf(report: unknown): readonly unknown[] {
  const removed = fieldOf(fieldOf(report, 'dependencies'), 'removed');
  return Array.isArray(removed)
    ? removed.map((entry) => fieldOf(entry, 'name'))
    : unreachable('report.dependencies.removed is not a list');
}

function countOf(value: unknown, key: string): number {
  const count = fieldOf(value, key);
  return typeof count === 'number' ? count : 0;
}

function record(w: FakeWorld, dir = 'be-migration'): UpgradeRecord {
  const text = w.files.get(`${CWD}/${dir}/upgrade.json`);
  if (text === undefined) return unreachable('no upgrade.json written');
  const parsed: unknown = JSON.parse(text);
  return isUpgradeRecord(parsed) ? parsed : unreachable('upgrade.json is not an upgrade record');
}

function expectBeforeInstalledAndRemoved(
  w: FakeWorld,
  call: Fakes['harnessCalls'][number] | undefined,
): void {
  const install = w.execCalls.find(
    (c) => c.cwd === call?.before.path && c.args.includes('--frozen-lockfile'),
  );
  expect(install).toBeDefined();
  const remove = w.execCalls.find((c) => c.args.includes('worktree') && c.args.includes('remove'));
  expect(remove?.args).toContain(call?.before.path ?? '');
}

const FINDING_CHECK: CheckResult = {
  findings: [{ rule: 'CK-01', file: 'src/index.ts', message: 'effect import left' }],
  warnings: [],
  clean: false,
  progress: { files: 1, filesWithEffect: 1 },
  exitCode: 1,
};

describe('[upgrade]', () => {
  it('[upgrade] a dirty git tree stops the run before any write', async () => {
    const w = world();
    w.git.clean = false;
    const f = fakes();
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports))).toBe(6);
    expect(f.log).toStrictEqual([]);
    expect(w.writes).toStrictEqual([]);
    expect(w.execCalls).toStrictEqual([]);
  });

  it('[upgrade] a missing lockfile stops the run with exit 6', async () => {
    const w = world();
    w.files.delete(`${CWD}/pnpm-lock.yaml`);
    const f = fakes();
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports))).toBe(6);
    expect(f.log).toStrictEqual([]);
  });

  it('[upgrade] every stage succeeds', async () => {
    const w = world();
    const f = fakes();
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports))).toBe(0);
    expect(f.log).toStrictEqual([
      'codemod',
      'compose',
      'generate',
      'deps',
      'lintConfig',
      'repair',
      'check',
    ]);
    for (const name of ['report.json', 'report.md', 'upgrade.json']) {
      expect(w.files.has(`${CWD}/be-migration/${name}`)).toBe(true);
    }
    const parsed: unknown = JSON.parse(w.files.get(`${CWD}/be-migration/report.json`) ?? '{}');
    expect(parsed).toMatchObject({ schemaVersion: 1, exitCode: 0 });
    expect(record(w).exitCode).toBe(0);
  });

  it('[upgrade] the before side is a git worktree of HEAD and the after side is the working tree', async () => {
    const w = world();
    const f = fakes();
    expect(await valueOfOp(upgrade({ ...BASE, bench: true, stages: f.stages }, w.ports))).toBe(0);
    const add = w.execCalls.find(
      (c) => c.command === 'git' && c.args.includes('worktree') && c.args.includes('add'),
    );
    expect(add?.args).toContain('HEAD');
    const [call] = f.harnessCalls;
    expect(call?.after.path).toBe(CWD);
    expect(call?.before.gitSha).toBe('abc1234');
    expect(add?.args).toContain(call?.before.path ?? '');
    expectBeforeInstalledAndRemoved(w, call);
    const stored = record(w);
    expect(stored.harness?.exitCode).toBe(0);
    const reportJSON = worldJSON(w, 'be-migration/report.json');
    expect(fieldOf(reportJSON, 'harness')).toBeDefined();
  });

  it('[upgrade] --no-bench skips both harness sides', async () => {
    const w = world();
    const f = fakes();
    await valueOfOp(upgrade({ ...BASE, bench: false, stages: f.stages }, w.ports));
    expect(f.harnessCalls).toStrictEqual([]);
    expect(w.execCalls.some((c) => c.args.includes('worktree'))).toBe(false);
    const reportJSON = worldJSON(w, 'be-migration/report.json');
    expect(reportJSON).not.toHaveProperty('harness');
    expect(record(w).harness).toBeUndefined();
  });

  it('[upgrade] findings left by check exit 1', async () => {
    const f = fakes({ check: FINDING_CHECK });
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, world().ports))).toBe(1);
  });

  it('[upgrade] type errors after repair exit 3 and the files stay rewritten', async () => {
    const w = world();
    const f = fakes({ remaining: 2 });
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports))).toBe(3);
    const stored = record(w);
    expect(stored.exitCode).toBe(3);
    expect(stored.filesRewritten).toBe(true);
    expect(stored.notes.join('\n')).toMatch(/git (checkout|restore|stash)/i);
  });

  it('[upgrade] tests that differ exit 4', async () => {
    const f = fakes({ harness: harnessResult(4) });
    expect(
      await valueOfOp(upgrade({ ...BASE, bench: true, stages: f.stages }, world().ports)),
    ).toBe(4);
  });

  it('[upgrade][regression] a benchmark that ends with exit code 0 leaves the exit code 0', async () => {
    const f = fakes({ harness: harnessResult(0) });
    expect(
      await valueOfOp(upgrade({ ...BASE, bench: true, stages: f.stages }, world().ports)),
    ).toBe(0);
    expect(f.harnessCalls).toHaveLength(1);
  });

  it('[upgrade][regression] several outcomes follow the priority 7, 2, 6, 3, 1, 4, 0', async () => {
    const all = fakes({ remaining: 1, check: FINDING_CHECK, harness: harnessResult(4) });
    expect(
      await valueOfOp(upgrade({ ...BASE, bench: true, stages: all.stages }, world().ports)),
    ).toBe(3);
    const some = fakes({ check: FINDING_CHECK, harness: harnessResult(4) });
    expect(
      await valueOfOp(upgrade({ ...BASE, bench: true, stages: some.stages }, world().ports)),
    ).toBe(1);
  });

  it('[upgrade] a stage that throws is an internal error', async () => {
    const w = world();
    const f = fakes({ throwIn: 'repair' });
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports))).toBe(7);
    expect(record(w).notes.join('\n')).toContain('boom in repair');
  });

  it('[upgrade] a BenchError from the harness keeps its own exit code', async () => {
    const f = fakes({ harnessError: new BenchError('runner/unknown', 2, 'unknown runner') });
    expect(
      await valueOfOp(upgrade({ ...BASE, bench: true, stages: f.stages }, world().ports)),
    ).toBe(2);
    const g = fakes({ harnessError: new BenchError('build/failed', 7, 'build failed') });
    expect(
      await valueOfOp(upgrade({ ...BASE, bench: true, stages: g.stages }, world().ports)),
    ).toBe(7);
  });

  it('[upgrade] the worktree is removed even when the harness fails', async () => {
    const w = world();
    const f = fakes({ harnessError: new BenchError('build/failed', 7, 'build failed') });
    await valueOfOp(upgrade({ ...BASE, bench: true, stages: f.stages }, w.ports));
    expect(w.execCalls.some((c) => c.args.includes('worktree') && c.args.includes('remove'))).toBe(
      true,
    );
  });

  it('[upgrade] a failed install is an internal error', async () => {
    const f = fakes({ installCode: 7 });
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, world().ports))).toBe(7);
  });

  it('[upgrade] files the codemod could not write are an internal error', async () => {
    const f = fakes({
      codemod: { ...CODEMOD_OK, errors: [{ file: 'src/index.ts', message: 'disk full' }] },
    });
    expect(await valueOfOp(upgrade({ ...BASE, stages: f.stages }, world().ports))).toBe(7);
  });

  it('[upgrade] Node outside engines is refused unless allowed, and then recorded', async () => {
    const none = fakes();
    const old = { ...BASE, nodeVersion: 'v18.0.0' };
    const strictFiles = {
      ...FILES,
      [`${CWD}/package.json`]: '{"name":"app","engines":{"node":">=24"}}',
    };
    const w = fakeWorld({ files: strictFiles });
    expect(await valueOfOp(upgrade({ ...old, stages: none.stages }, w.ports))).toBe(6);
    expect(none.log).toStrictEqual([]);
    const allowed = fakeWorld({ files: strictFiles });
    const f = fakes();
    expect(
      await valueOfOp(
        upgrade({ ...old, allowNodeMismatch: true, stages: f.stages }, allowed.ports),
      ),
    ).toBe(0);
    const stored = record(allowed);
    expect(stored.node.mismatch).toBe(true);
    expect(stored.node.allowed).toBe(true);
  });

  it('[upgrade] flags reach the stages', async () => {
    const w = world();
    const f = fakes();
    const options = {
      ...BASE,
      only: 'src/**/*.ts',
      depsFrom: '/artifacts/tarballs',
      install: false,
      importStyle: 'kit' as const,
      stages: f.stages,
    };
    expect(await valueOfOp(upgrade(options, w.ports))).toBe(0);
    expect(f.codemodCalls).toStrictEqual([{ only: 'src/**/*.ts' }]);
    expect(f.planCalls).toStrictEqual([
      { source: '/artifacts/tarballs', install: false, importStyle: 'kit' },
    ]);
    expect(w.execCalls.some((c) => c.args.includes('install'))).toBe(false);
  });

  it('[upgrade] --report-dir moves the report', async () => {
    const w = world();
    const f = fakes();
    expect(
      await valueOfOp(upgrade({ ...BASE, reportDir: 'out/rep', stages: f.stages }, w.ports)),
    ).toBe(0);
    for (const name of ['report.json', 'report.md', 'upgrade.json']) {
      expect(w.files.has(`${CWD}/out/rep/${name}`)).toBe(true);
    }
    expect(w.files.has(`${CWD}/be-migration/report.json`)).toBe(false);
  });

  it('[upgrade] deps keeps effect while a migrated source still imports it', async () => {
    const w = world();
    const f = fakes();
    const stages = {
      ...f.stages,

      planDependencies,
      applyDependencies: valuedOp(applyDependencies),
    };
    expect(await valueOfOp(upgrade({ ...BASE, install: false, stages }, w.ports))).toBe(0);
    const manifest = worldJSON(w, 'package.json');
    expect(dependenciesOf(manifest)['effect']).toBe('3.0.0');
    const report = worldJSON(w, 'be-migration/report.json');
    expect(removedNamesOf(report)).not.toContain('effect');
  });

  it('[upgrade] deps keeps effect for a subpath import left in a test file', async () => {
    const w = fakeWorld({
      files: {
        ...FILES,
        [`${CWD}/src/index.ts`]: 'export const x = 1;\n',
        [`${CWD}/src/index.test.ts`]: "import { it } from 'effect/testing';\nit('x', () => {});\n",
      },
    });
    const f = fakes();
    const stages = {
      ...f.stages,

      planDependencies,
      applyDependencies: valuedOp(applyDependencies),
    };
    await valueOfOp(upgrade({ ...BASE, install: false, stages }, w.ports));
    const manifest = worldJSON(w, 'package.json');
    expect(dependenciesOf(manifest)['effect']).toBe('3.0.0');
  });

  it('[upgrade] deps removes effect once no source imports it', async () => {
    const w = fakeWorld({
      files: { ...FILES, [`${CWD}/src/index.ts`]: 'export const x = 1;\n' },
    });
    const f = fakes();
    const stages = {
      ...f.stages,

      planDependencies,
      applyDependencies: valuedOp(applyDependencies),
    };
    expect(await valueOfOp(upgrade({ ...BASE, install: false, stages }, w.ports))).toBe(0);
    const manifest = worldJSON(w, 'package.json');
    expect(dependenciesOf(manifest)['effect']).toBeUndefined();
  });

  it(
    '[upgrade] the real pipeline migrates a small project',
    async () => {
      const dir = await makeProject({
        'package.json': JSON.stringify({
          name: 'sample',
          type: 'module',
          engines: { node: '>=20' },
          dependencies: { effect: '3.0.0' },
        }),
        'pnpm-lock.yaml': 'lockfileVersion: 9\n',
        'src/index.ts':
          "import { Effect } from 'effect';\nexport const plain = () => Effect.runPromise(Effect.succeed(1));\n",
      });
      await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
      const plugin = await loadRealPlugin();
      const ports = {
        ...realPorts,
        git: {
          isClean: async () => Promise.resolve(true),
          headSha: async () => Promise.resolve('abc1234'),
        },
      };
      const code = await valueOfOp(
        upgrade(
          {
            ...BASE,
            cwd: dir,
            install: false,
            stages: {
              codemod: async (options, p) => valueOfOp(runCodemod({ ...options, plugin }, p)),
            },
          },
          ports,
        ),
      );
      expect(code).toBe(0);
      expect(await readFileText(dir, 'src/index.ts')).not.toContain("from 'effect'");
      const manifest: unknown = JSON.parse(await readFileText(dir, 'package.json'));
      expect(dependenciesOf(manifest)['@better-effect/core']).toBeDefined();
      expect(dependenciesOf(manifest)['effect']).toBeUndefined();
      const report: unknown = JSON.parse(
        await readFile(join(dir, 'be-migration', 'report.json'), 'utf8'),
      );
      expect(report).toMatchObject({ exitCode: 0, problems: [] });
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[upgrade] the report counts rewritten sites as exact, inferred or defaulted',
    async () => {
      const dir = await makeProject({
        'package.json': JSON.stringify({
          name: 'sample',
          type: 'module',
          engines: { node: '>=20' },
          dependencies: { effect: '3.0.0' },
        }),
        'pnpm-lock.yaml': 'lockfileVersion: 9\n',
        'src/index.ts':
          "import { Effect } from 'effect';\nexport const plain = () => Effect.runPromise(Effect.succeed(1));\n",
      });
      await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
      const plugin = await loadRealPlugin();
      const ports = {
        ...realPorts,
        git: {
          isClean: async () => Promise.resolve(true),
          headSha: async () => Promise.resolve('abc1234'),
        },
      };
      await valueOfOp(
        upgrade(
          {
            ...BASE,
            cwd: dir,
            install: false,
            stages: {
              codemod: async (options, p) => valueOfOp(runCodemod({ ...options, plugin }, p)),
            },
          },
          ports,
        ),
      );
      expect(await readFileText(dir, 'src/index.ts')).not.toContain("from 'effect'");
      const report: unknown = JSON.parse(
        await readFile(join(dir, 'be-migration', 'report.json'), 'utf8'),
      );
      const summary = fieldOf(report, 'summary');
      const byOutcome = fieldOf(summary, 'byOutcome');
      const applied =
        countOf(byOutcome, 'exact') +
        countOf(byOutcome, 'inferred') +
        countOf(byOutcome, 'defaulted');
      expect(applied).toBeGreaterThan(0);
      expect(countOf(summary, 'sites')).toBeGreaterThanOrEqual(applied);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('[upgrade real mapping]', () => {
  it(
    '[upgrade] the report uses the real mapping rows and hash',
    async () => {
      const dir = await makeProject({
        'package.json': JSON.stringify({
          name: 'sample',
          type: 'module',
          engines: { node: '>=20' },
          dependencies: { effect: '3.0.0' },
        }),
        'pnpm-lock.yaml': 'lockfileVersion: 9\n',
        'src/index.ts':
          "import { Effect } from 'effect';\nexport const plain = () => Effect.runPromise(Effect.succeed(1));\n",
      });
      await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
      const plugin = await loadRealPlugin();
      const ports = {
        ...realPorts,
        git: {
          isClean: async () => Promise.resolve(true),
          headSha: async () => Promise.resolve('abc1234'),
        },
      };
      await valueOfOp(
        upgrade(
          {
            ...BASE,
            cwd: dir,
            install: false,
            stages: {
              codemod: async (options, p) => valueOfOp(runCodemod({ ...options, plugin }, p)),
            },
          },
          ports,
        ),
      );
      const report = readReport(await readFile(join(dir, 'be-migration', 'report.json'), 'utf8'));
      const table = await loadMappingTable();
      const sites = report.files.flatMap((file) => file.sites);
      expect(sites.length).toBeGreaterThan(0);
      expect(sites.map((site) => site.group)).not.toContain('codemod');
      const known = sites.filter((site) => table.has(site.row.id));
      expect(known.length).toBeGreaterThan(0);
      for (const site of known) {
        const row = table.get(site.row.id);
        expect([site.group, site.outcome, site.confidence]).toStrictEqual([
          row?.group,
          row?.outcome,
          row?.confidence,
        ]);
      }
      expect(fieldOf(fieldOf(report, 'tool'), 'mappingsHash')).toMatch(/^[0-9a-f]{8,}$/);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

const DRAFT_BASE = {
  rule: 'migrate-run',
  messageID: 'direct',
  file: 'src/index.ts',
  line: 2,
  column: 20,
};

interface ReportView {
  problems: string[];
  summary: { byGroup: Record<string, number>; byTarget: Record<string, number> };
  files: {
    sites: {
      group: string;
      outcome: string;
      confidence: string;
      row: { id: string };
      to: { kind: string; module?: string };
    }[];
  }[];
}

function reportOf(w: FakeWorld): ReportView {
  return readReport(w.files.get(`${CWD}/be-migration/report.json`) ?? '{}');
}

type AppliedDraft = NonNullable<CodemodResult['applied']>[number];

describe('[upgrade report groups from mapping rows] (T-1002)', () => {
  it('[upgrade] sites take group and target from their mapping row, unknown keys are unmapped', async () => {
    const codemod: CodemodResult = {
      passes: 1,
      changedFiles: ['src/index.ts'],
      maxPassesReached: false,
      errors: [],
      applied: [
        { ...DRAFT_BASE, key: 'Effect.runPromise', message: 'run it; see `run`' },
        {
          ...DRAFT_BASE,
          rule: 'migrate-pipe',
          messageID: 'pipe',
          line: 3,
          key: 'Function.pipe',
          message: 'see `#pipe`',
        },
      ],
      residual: [{ ...DRAFT_BASE, line: 4, key: 'Nope.nothing', message: 'no row' }],
    };
    const f = fakes({ codemod });
    const w = world();
    await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports));
    const report = reportOf(w);
    expect(report.summary.byGroup).toStrictEqual({ 'MG-01': 2, unmapped: 1 });
    expect(report.summary.byTarget['better-effect']).toBe(1);
    expect(report.summary.byTarget['native']).toBe(1);
    const sites = report.files.flatMap((file) => file.sites);
    expect(sites.find((site) => site.row.id === 'Nope.nothing')?.outcome).toBe('fallback');
  });

  it('[upgrade] sites of rows that emit a generated helper are counted as generated', async () => {
    const draft = (line: number, rule: string, key: string): AppliedDraft => ({
      ...DRAFT_BASE,
      rule,
      line,
      key,
      message: 'see the guide',
    });
    const codemod: CodemodResult = {
      passes: 1,
      changedFiles: ['src/index.ts'],
      maxPassesReached: false,
      errors: [],
      applied: [
        draft(2, 'migrate-combinators', 'Effect.flip'),
        draft(3, 'migrate-logging', 'Logger.layer'),
        draft(4, 'migrate-promise-interop', 'Effect.tryPromise'),
        draft(5, 'migrate-run', 'Effect.runPromise'),
        draft(6, 'migrate-time', 'Duration.millis'),
      ],
      residual: [],
    };
    const f = fakes({
      codemod,
      generated: ['airlocks/unknown.ts', 'src/migrated/flip.ts', 'src/migrated/log.ts'],
    });
    const w = world();
    await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports));
    const report = reportOf(w);
    expect(report.summary.byTarget['generated']).toBe(3);
    expect(report.summary.byTarget['better-effect']).toBe(1);
    expect(report.summary.byTarget['native']).toBe(1);
    const sites = report.files.flatMap((file) => file.sites);
    const moduleOf = (id: string): string | undefined =>
      sites.find((site) => site.row.id === id)?.to.module;
    expect(moduleOf('Effect.tryPromise')).toBe('airlocks/unknown.ts');
    expect(moduleOf('Effect.flip')).toBe('src/migrated/flip.ts');
    expect(moduleOf('Logger.layer')).toBe('src/migrated/log.ts');
  });

  it('[upgrade] a malformed draft is reported as unmapped and the run still completes', async () => {
    const codemod: CodemodResult = {
      passes: 1,
      changedFiles: [],
      maxPassesReached: false,
      errors: [],
      residual: [
        { rule: '', messageID: '', file: 'src/index.ts', line: 0, column: 0, key: '', message: '' },
      ],
    };
    const f = fakes({ codemod });
    const w = world();
    await valueOfOp(upgrade({ ...BASE, stages: f.stages }, w.ports));
    const report = reportOf(w);
    expect(report.problems).toStrictEqual([]);
    expect(report.summary.byGroup).toStrictEqual({ unmapped: 1 });
  });

  it(
    '[upgrade] the sample rule set leaves no site unmapped',
    async () => {
      const dir = await makeProject({
        'package.json': JSON.stringify({
          name: 'sample',
          type: 'module',
          engines: { node: '>=20' },
          dependencies: { effect: '3.0.0' },
        }),
        'pnpm-lock.yaml': 'lockfileVersion: 9\n',
        'src/index.ts': [
          "import { Context, Effect, Layer, pipe } from 'effect';",
          "import { TestClock } from 'effect/testing';",
          "export class Store extends Context.Service<Store, { readonly load: (id: string) => Effect.Effect<string> }>()('sample/Store') {}",
          'export const storeLayer: Layer.Layer<Store> = Layer.succeed(Store)({ load: (id) => Effect.succeed(id) });',
          'export const clock = TestClock.layer();',
          'export const go = () => pipe(Effect.succeed(1), Effect.map((n) => n + 1));',
          'export const plain = () => Effect.runPromise(Effect.succeed(1));',
          '',
        ].join('\n'),
      });
      await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
      const plugin = await loadRealPlugin();
      const ports = {
        ...realPorts,
        git: {
          isClean: async () => Promise.resolve(true),
          headSha: async () => Promise.resolve('abc1234'),
        },
      };
      await valueOfOp(
        upgrade(
          {
            ...BASE,
            cwd: dir,
            install: false,
            stages: {
              codemod: async (options, p) => valueOfOp(runCodemod({ ...options, plugin }, p)),
            },
          },
          ports,
        ),
      );
      const report = readReport(await readFile(join(dir, 'be-migration', 'report.json'), 'utf8'));
      const table = await loadMappingTable();
      const sites = report.files.flatMap((file) => file.sites);
      expect(sites.length).toBeGreaterThan(0);
      expect(report.summary.byGroup['unmapped']).toBeUndefined();
      expect(sites.filter((site) => !table.has(site.row.id))).toStrictEqual([]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});

describe('[upgrade args]', () => {
  it('[upgrade args] no flags give the defaults', () => {
    expect(parseUpgradeArgs([])).toStrictEqual({
      ok: true,
      options: {
        install: true,
        bench: true,
        reportDir: 'be-migration',
        timeout: 'wait-for-cleanup',
        airlockTransient: 'preserve',
        importStyle: 'packages',
        allowNodeMismatch: false,
      },
    });
  });

  it('[upgrade args] only the three public flags are read', () => {
    const parsed = parseUpgradeArgs(['--only', 'src/**', '--no-bench', '--report-dir', 'out']);
    expect(parsed).toStrictEqual({
      ok: true,
      options: {
        only: 'src/**',
        install: true,
        bench: false,
        reportDir: 'out',
        timeout: 'wait-for-cleanup',
        airlockTransient: 'preserve',
        importStyle: 'packages',
        allowNodeMismatch: false,
      },
    });
  });

  const REMOVED_FLAGS: readonly (readonly [readonly string[], string])[] = [
    [['--deps-from', '/tarballs'], '--deps-from'],
    [['--import-style', 'kit'], '--import-style'],
    [['--semantics', 'timeout=deadline'], '--semantics'],
    [['--no-install'], '--no-install'],
    [['--gate'], '--gate'],
    [['--allow-node-mismatch'], '--allow-node-mismatch'],
    [['--explain'], '--explain'],
    [['--write-config'], '--write-config'],
  ];

  for (const [args, flag] of REMOVED_FLAGS) {
    it(`[AC3] the removed flags ${JSON.stringify(args)} are an unknown option that lists the valid ones`, () => {
      expect(parseUpgradeArgs(args)).toStrictEqual({
        ok: false,
        message: `Unknown option: ${flag}. Usage: better-effect upgrade [--only <glob>] [--no-bench] [--report-dir <dir>]`,
      });
    });
  }

  it('[upgrade args] an unknown flag is a usage error naming it', () => {
    const parsed = parseUpgradeArgs(['--frobnicate']);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.message).toBe(
        'Unknown option: --frobnicate. Usage: better-effect upgrade [--only <glob>] [--no-bench] [--report-dir <dir>]',
      );
    }
  });

  it('[upgrade args] a missing value is a usage error', () => {
    const parsed = parseUpgradeArgs(['--only']);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.message).toBe('Option --only needs a value.');
  });
});

describe('[upgrade exit codes]', () => {
  it('[exitCodeOf] an empty list is 0', () => {
    expect(exitCodeOf([])).toBe(0);
  });

  it('[exitCodeOf][regression] the first of 7, 2, 6, 3, 1, 4, 0 present wins', () => {
    const cases: readonly [readonly ExitCode[], ExitCode][] = [
      [[4, 1, 3, 6, 2, 7], 7],
      [[4, 1, 3, 6, 2], 2],
      [[4, 1, 3, 6], 6],
      [[4, 1, 3], 3],
      [[4, 1], 1],
      [[4, 0], 4],
      [[0, 0], 0],
    ];
    for (const [input, expected] of cases) expect(exitCodeOf(input)).toBe(expected);
  });
});

const CROSS_STORE = [
  "import { Context, Effect, Layer } from 'effect';",
  '',
  'export class Store extends Context.Service<',
  '  Store,',
  '  { readonly load: (id: string) => Effect.Effect<string> }',
  ">()('sample/Store') {}",
  '',
  'export function makeStoreLayer(fetchItem: (id: string) => string): Layer.Layer<Store> {',
  '  return Layer.succeed(Store)({ load: (id) => Effect.succeed(fetchItem(id)) });',
  '}',
  '',
].join('\n');

const CROSS_LOOKUP = [
  "import { Cache, Effect } from 'effect';",
  '',
  'export const makeItemCache = Cache.makeWith((id: string) => Effect.succeed(id.length), {',
  '  capacity: 16,',
  "  timeToLive: '1 minute',",
  '});',
  '',
].join('\n');

async function upgradeReal(
  files: Readonly<Record<string, string>>,
): Promise<{ code: ExitCode; dir: string }> {
  const dir = await makeProject({
    'package.json': JSON.stringify({
      name: 'sample',
      type: 'module',
      engines: { node: '>=20' },
      dependencies: { effect: '3.0.0' },
    }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    ...files,
  });
  await linkWorkspace(dir, ['core', 'wire', 'cache', 'schedule', 'test']);
  const plugin = await loadRealPlugin();
  const ports = {
    ...realPorts,
    git: {
      isClean: async () => Promise.resolve(true),
      headSha: async () => Promise.resolve('abc1234'),
    },
  };
  const code = await valueOfOp(
    upgrade(
      {
        ...BASE,
        cwd: dir,
        install: false,
        stages: {
          codemod: async (options, p) => valueOfOp(runCodemod({ ...options, plugin }, p)),
        },
      },
      ports,
    ),
  );
  return { code, dir };
}

const CROSS_PROVIDER = [
  "import { Effect } from 'effect';",
  "import { Store, makeStoreLayer } from './store.ts';",
  '',
  'const okStore = makeStoreLayer((id) => id.toUpperCase());',
  '',
  'export const loadOne = () =>',
  '  Effect.runPromise(',
  '    Effect.provide(',
  '      Effect.gen(function* () {',
  '        const store = yield* Store;',
  "        return yield* store.load('a');",
  '      }),',
  '      okStore,',
  '    ),',
  '  );',
  '',
].join('\n');

const CROSS_READER = [
  "import { Effect } from 'effect';",
  "import { makeItemCache as itemCache } from './lookup.ts';",
  '',
  'export const sizeOf = () =>',
  '  Effect.runPromise(',
  '    Effect.gen(function* () {',
  '      const cache = yield* itemCache;',
  "      return yield* cache('abc');",
  '    }),',
  '  );',
  '',
].join('\n');

const CROSS_GET_READER = [
  "import { Cache, Effect } from 'effect';",
  "import { makeItemCache as itemCache } from './lookup.ts';",
  '',
  'export const sizeOf = () =>',
  '  Effect.runPromise(',
  '    Effect.gen(function* () {',
  '      const cache = yield* itemCache;',
  "      return yield* Cache.get(cache, 'abc');",
  '    }),',
  '  );',
  '',
].join('\n');

describe('[upgrade cross-file hints] (T-1189)', () => {
  it(
    '[DL-T1000] a layer factory provided from another module migrates to type-checking code',
    async () => {
      const { code, dir } = await upgradeReal({
        'src/store.ts': CROSS_STORE,
        'src/consumer.ts': CROSS_PROVIDER,
      });
      const store = await readFileText(dir, 'src/store.ts');
      expect(store).toContain(
        'makeStoreLayer(fetchItem: (id: string) => string): { store: Store }',
      );
      expect(store).not.toContain('store: () =>');
      expect(await readFileText(dir, 'src/consumer.ts')).toContain('okStore)');
      expect(code).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-T1000] a memo exported by one module and read in another is read as the memoised function',
    async () => {
      const { code, dir } = await upgradeReal({
        'src/lookup.ts': CROSS_LOOKUP,
        'src/consumer.ts': CROSS_READER,
      });
      const consumer = await readFileText(dir, 'src/consumer.ts');
      expect(consumer).toContain('const cache = itemCache;');
      expect(consumer).not.toContain('use(itemCache)');
      expect(consumer).not.toContain('Deps<typeof itemCache>');
      expect(consumer).not.toContain('typeof cache');
      expect(await readFileText(dir, 'src/lookup.ts')).toContain(
        'export const makeItemCache = memo(',
      );
      expect(code).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-T1000] a Cache.get on a memo local read in another module types the op from the memo (T-1275)',
    async () => {
      const { code, dir } = await upgradeReal({
        'src/lookup.ts': CROSS_LOOKUP,
        'src/consumer.ts': CROSS_GET_READER,
      });
      const consumer = await readFileText(dir, 'src/consumer.ts');
      expect(consumer).toContain('const cache = itemCache;');
      expect(consumer).toContain(
        "op<{ errors: ErrorOf<ReturnType<typeof itemCache>>; deps: Deps<ReturnType<typeof itemCache>> }>('",
      );
      expect(consumer).toContain("use(cache('abc'))");
      expect(consumer).not.toContain('Cache.get');
      expect(code).toBe(0);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[DL-T1000] without any importer that provides the factory the thunk stays',
    async () => {
      const { dir } = await upgradeReal({ 'src/store.ts': CROSS_STORE });
      expect(await readFileText(dir, 'src/store.ts')).toContain('{ store: () => Store }');
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );
});
