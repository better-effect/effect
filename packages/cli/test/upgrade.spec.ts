/*
Feature: better-effect upgrade
  As a developer moving an Effect project to better-effect
  I want one command that runs every stage in order and reports one exit code
  So that the migration is repeatable, checkable and never half-announced

  Scenario: a dirty git tree stops the run before any write
    Given uncommitted changes
    When upgrade runs
    Then the exit code is 6 and no stage ran, no file was written and no process started

  Scenario: a missing lockfile stops the run with exit 6
    Given a project without a lockfile
    When upgrade runs
    Then the exit code is 6 and no stage ran

  Scenario: every stage succeeds
    Given stages that all succeed and --no-bench
    When upgrade runs
    Then the exit code is 0 and report.json, report.md and upgrade.json are written
    And the stages ran in the order codemod, compose, generate, deps, repair, check
    And generate ran after compose

  Scenario: the before side is a git worktree of HEAD and the after side is the working tree
    Given stages that all succeed with the harness on
    When upgrade runs
    Then a worktree of HEAD was added and installed with the frozen lockfile
    And the harness got the worktree as before and the project root as after
    And the harness result is in the report and the worktree is removed afterwards

  Scenario: --no-bench skips both harness sides
    Given --no-bench
    When upgrade runs
    Then no worktree is created, the harness is not called and the report has no harness

  Scenario: findings left by check exit 1
    Given a check with findings
    When upgrade runs
    Then the exit code is 1

  Scenario: type errors after repair exit 3 and the files stay rewritten
    Given a repair that leaves diagnostics
    When upgrade runs
    Then the exit code is 3, filesRewritten is true and a note says git restores the tree

  Scenario: tests that differ exit 4
    Given a harness whose tests differ
    When upgrade runs
    Then the exit code is 4

  Scenario: a gate miss exits 5 only with --gate
    Given a harness that missed a gate
    When upgrade runs with --gate
    Then the exit code is 5 and the harness was asked to gate
    And without --gate the harness is told not to gate

  Scenario: --semantics airlockTransient chooses whether migrated airlocks carry retryOnError false (T-1179, D-H7-01)
    Given airlockTransient=preserve (the default), airlockTransient=enable, or a value that is neither
    Then preserve is read as the default, enable is read next to timeout=..., and any other value is a usage error

  Scenario: several outcomes follow the priority 7, 2, 6, 3, 1, 4, 5, 0
    Given type errors, findings and differing tests together
    Then the exit code is 3
    And findings with differing tests give 1

  Scenario: a stage that throws is an internal error
    Given a stage that throws
    When upgrade runs
    Then the exit code is 7 and upgrade.json notes the message
    And a BenchError from the harness keeps its own exit code

  Scenario: a failed install is an internal error
    Given a dependency install that fails
    When upgrade runs
    Then the exit code is 7

  Scenario: files the codemod could not write are an internal error
    Given a codemod result with write errors
    When upgrade runs
    Then the exit code is 7

  Scenario: Node outside engines is refused unless allowed, and then recorded
    Given engines.node ">=24" on Node 22
    When upgrade runs without and with --allow-node-mismatch
    Then the first exits 6 with no stage run
    And the second exits 0 and upgrade.json records mismatch and allowed

  Scenario: flags reach the stages
    Given --only, --deps-from, --no-install and --import-style kit
    When upgrade runs
    Then the codemod got the glob, deps were planned from the tarball directory without install, and the import style is kit

  Scenario: --report-dir moves the report
    Given --report-dir out/rep
    When upgrade runs
    Then the three report files are under out/rep

  Scenario: the real pipeline migrates a small project
    Given a tiny Effect project, the real stages, a fake clean git tree and --no-bench --no-install
    When upgrade runs
    Then the exit code is 0, the source no longer imports effect, package.json lists better-effect core and the report is valid

  Scenario: deps keeps effect while migrated sources still import it
    Given a source file that still imports effect after codemod, compose and generate (fallback residue)
    When upgrade runs the real deps stage
    Then package.json still lists effect and the report does not list it as removed
    And a subpath import such as effect/testing in a test file keeps it too
    And once no source imports effect any more, effect is removed as before

  Scenario: the report counts the sites the codemod rewrote, not only the fallbacks
    Given a tiny Effect project that the real codemod rewrites
    When upgrade runs
    Then report.json has sites with outcome exact, inferred or defaulted, and the summary counts them

  Scenario: the report uses the real mapping rows and hash (T-878)
    Given the real codemod and the exported lint mapping table
    When upgrade rewrites `Effect.runPromise(Effect.succeed(1))`
    Then no site has the synthetic group "codemod" and every site found in the mapping has that row's group, outcome and confidence
    And at least one site is found in the mapping
    And report.json tool.mappingsHash is a hex hash, not "unavailable"

  Scenario: reported sites take group and target from their mapping row (T-1002)
    Given a codemod that rewrote an `Effect.runPromise` and a `Function.pipe` site and left a site whose key is in no row
    When upgrade runs
    Then byGroup holds the row group MG-01 for the two mapped sites and `unmapped` only for the unknown one
    And byTarget counts the runPromise site as better-effect and the pipe site as native
    And the unmapped site is a fallback

  Scenario: report counts the generated helpers of the rows that emit them (T-1191)
    Given a codemod that rewrote an Effect.flip, a Logger.layer, an Effect.tryPromise and an Effect.runPromise site, and a Duration.millis site
    When upgrade runs
    Then byTarget counts the flip, Logger.layer and tryPromise sites as generated and the runPromise site as better-effect
    And the Duration.millis site stays native, because its row target is platform
    And the generated sites name the modules airlocks/unknown.ts, src/migrated/flip.ts and src/migrated/log.ts

  Scenario: a malformed draft does not stop the run (T-1002)
    Given a codemod result whose draft has an empty rule, message id and key
    When upgrade runs
    Then the report is written, lists the site as unmapped and has no problems

  Scenario: the sample rule set leaves no site unmapped (T-1002, T-849 re-run 4)
    Given the real codemod on files with pipe, runPromise, a Context.Service with Layer.succeed and a fake clock
    When upgrade runs
    Then no site of report.json has the group `unmapped` and every site key is a mapping key

  Scenario: the arguments are parsed into options
    When parseUpgradeArgs reads no flags, all flags, an unknown flag, a missing value or a bad enum
    Then defaults, the parsed options, or a usage message naming the problem

  Scenario: exitCodeOf applies the priority rule
    Then the first of 7, 2, 6, 3, 1, 4, 5, 0 present wins and an empty list is 0

  Scenario: the multi-file sample: a layer factory provided from another module migrates to type-checking code (T-1189, T-1000 part 4)
    Given a real project where store.ts returns Layer.succeed(Store)(...) from makeStoreLayer and consumer.ts provides makeStoreLayer(f) to a program
    When upgrade runs the real pipeline
    Then the exit code is 0
    And store.ts returns the plain deps value { store: Store } and consumer.ts passes it to run as the deps

  Scenario: the multi-file sample: a memo exported by one module and read in another is read as the memoised function (T-1189)
    Given lookup.ts exports makeItemCache = Cache.makeWith(...) and consumer.ts imports it as itemCache and reads yield* itemCache
    When upgrade runs the real pipeline
    Then consumer.ts reads const cache = itemCache and no longer uses itemCache as an op
    And the op generic of consumer.ts names neither Deps<typeof itemCache> nor the body local cache (T-1261)
    And lookup.ts holds the memo construction
    And the exit code is 0 (T-1261)

  Scenario: the multi-file sample: a Cache.get on a memo local read in another module types the op from the memo (T-1275)
    Given lookup.ts exports makeItemCache = Cache.makeWith(...) and consumer.ts imports it as itemCache, reads const cache = yield* itemCache and then yield* Cache.get(cache, 'abc')
    When upgrade runs the real pipeline
    Then consumer.ts reads const cache = itemCache and calls use(cache('abc')) with no Cache.get left
    And the op generic of consumer.ts is op<{ errors: ErrorOf<ReturnType<typeof itemCache>>; deps: Deps<ReturnType<typeof itemCache>> }>('...') named after its binding
    And the exit code is 0

  Scenario: the multi-file sample without any importer that provides the factory keeps the thunk (T-1189)
    Given store.ts alone
    When upgrade runs the real pipeline
    Then store.ts keeps the factory thunk { store: () => Store }

Unit tests are generated from this BDD description.
*/
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { series } from '../src/bench/stats.ts';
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
import type { FakeWorld } from './support/fake-ports.ts';
import {
  cleanupProjects,
  linkWorkspace,
  loadRealPlugin,
  makeProject,
  readFileText,
  realPorts,
  loadMappingTable,
} from './support/project.ts';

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
  gate: false,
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

function harnessResult(exitCode: 0 | 4 | 5): HarnessResult {
  const run = {
    runner: 'rstest' as const,
    runs: 1,
    cases: [],
    flaky: [],
    total: 0,
    passed: 0,
    failed: 0,
  };
  const typecheck = {
    checkTime: series([1], 'ms'),
    totalTime: series([1], 'ms'),
    memoryKb: 1,
    types: 1,
    instantiations: 1,
    files: 1,
    typeErrors: false,
  };
  return {
    machine: {
      node: 'v24.0.0',
      v8: '1',
      platform: 'linux',
      arch: 'x64',
      cpuModel: 'fake',
      cpuCount: 1,
      totalMemoryBytes: 1,
      gitBefore: 'abc1234',
      gitAfter: 'abc1234',
    },
    tests: {
      before: run,
      after: run,
      comparison: {
        equal: exitCode !== 4,
        differences: [],
        flaky: [],
        exitCode: exitCode === 4 ? 4 : 0,
      },
    },
    entries: {},
    bundle: { before: {}, after: {} },
    typecheck: { before: typecheck, after: typecheck },
    runtime: { before: [], after: [] },
    gateMisses: [],
    exitCode,
  };
}

interface Fakes {
  readonly log: string[];
  readonly harnessCalls: { before: Worktree; after: Worktree; gate: boolean }[];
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
    if (choices.throwIn === name) throw new Error(`boom in ${name}`);
  };
  const stages: Partial<UpgradeStages> = {
    codemod: (options) => {
      step('codemod');
      codemodCalls.push({ only: options.only });
      return Promise.resolve(choices.codemod ?? CODEMOD_OK);
    },
    compose: () => {
      step('compose');
      return Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] });
    },
    generate: () => {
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
    applyDependencies: (_project, plan) =>
      Promise.resolve({
        changes: plan.changes,
        installCode: plan.install ? (choices.installCode ?? 0) : undefined,
        installOutput: '',
        exitCode: choices.installCode ?? 0,
      }),
    repair: () => {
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
    check: () => {
      step('check');
      return Promise.resolve(choices.check ?? CLEAN_CHECK);
    },
    harness: (before, after, options) => {
      step('harness');
      harnessCalls.push({ before, after, gate: options.gate });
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

function record(w: FakeWorld, dir = 'be-migration'): UpgradeRecord {
  const text = w.files.get(`${CWD}/${dir}/upgrade.json`);
  if (text === undefined) throw new Error('no upgrade.json written');
  return JSON.parse(text) as UpgradeRecord;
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
    expect(await upgrade({ ...BASE, stages: f.stages }, w.ports)).toBe(6);
    expect(f.log).toEqual([]);
    expect(w.writes).toEqual([]);
    expect(w.execCalls).toEqual([]);
  });

  it('[upgrade] a missing lockfile stops the run with exit 6', async () => {
    const w = world();
    w.files.delete(`${CWD}/pnpm-lock.yaml`);
    const f = fakes();
    expect(await upgrade({ ...BASE, stages: f.stages }, w.ports)).toBe(6);
    expect(f.log).toEqual([]);
  });

  it('[upgrade] every stage succeeds', async () => {
    const w = world();
    const f = fakes();
    expect(await upgrade({ ...BASE, stages: f.stages }, w.ports)).toBe(0);
    expect(f.log).toEqual(['codemod', 'compose', 'generate', 'deps', 'repair', 'check']);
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
    expect(await upgrade({ ...BASE, bench: true, stages: f.stages }, w.ports)).toBe(0);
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
    const reportJson = JSON.parse(w.files.get(`${CWD}/be-migration/report.json`) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(reportJson['harness']).toBeDefined();
  });

  it('[upgrade] --no-bench skips both harness sides', async () => {
    const w = world();
    const f = fakes();
    await upgrade({ ...BASE, bench: false, stages: f.stages }, w.ports);
    expect(f.harnessCalls).toEqual([]);
    expect(w.execCalls.some((c) => c.args.includes('worktree'))).toBe(false);
    const reportJson = JSON.parse(w.files.get(`${CWD}/be-migration/report.json`) ?? '{}') as Record<
      string,
      unknown
    >;
    expect('harness' in reportJson).toBe(false);
    expect(record(w).harness).toBeUndefined();
  });

  it('[upgrade] findings left by check exit 1', async () => {
    const f = fakes({ check: FINDING_CHECK });
    expect(await upgrade({ ...BASE, stages: f.stages }, world().ports)).toBe(1);
  });

  it('[upgrade] type errors after repair exit 3 and the files stay rewritten', async () => {
    const w = world();
    const f = fakes({ remaining: 2 });
    expect(await upgrade({ ...BASE, stages: f.stages }, w.ports)).toBe(3);
    const stored = record(w);
    expect(stored.exitCode).toBe(3);
    expect(stored.filesRewritten).toBe(true);
    expect(stored.notes.join('\n')).toMatch(/git (checkout|restore|stash)/i);
  });

  it('[upgrade] tests that differ exit 4', async () => {
    const f = fakes({ harness: harnessResult(4) });
    expect(await upgrade({ ...BASE, bench: true, stages: f.stages }, world().ports)).toBe(4);
  });

  it('[upgrade] a gate miss exits 5 only with --gate', async () => {
    const gated = fakes({ harness: harnessResult(5) });
    expect(
      await upgrade({ ...BASE, bench: true, gate: true, stages: gated.stages }, world().ports),
    ).toBe(5);
    expect(gated.harnessCalls[0]?.gate).toBe(true);
    const free = fakes();
    expect(
      await upgrade({ ...BASE, bench: true, gate: false, stages: free.stages }, world().ports),
    ).toBe(0);
    expect(free.harnessCalls[0]?.gate).toBe(false);
  });

  it('[upgrade] several outcomes follow the priority 7, 2, 6, 3, 1, 4, 5, 0', async () => {
    const all = fakes({ remaining: 1, check: FINDING_CHECK, harness: harnessResult(4) });
    expect(await upgrade({ ...BASE, bench: true, stages: all.stages }, world().ports)).toBe(3);
    const some = fakes({ check: FINDING_CHECK, harness: harnessResult(4) });
    expect(await upgrade({ ...BASE, bench: true, stages: some.stages }, world().ports)).toBe(1);
  });

  it('[upgrade] a stage that throws is an internal error', async () => {
    const w = world();
    const f = fakes({ throwIn: 'repair' });
    expect(await upgrade({ ...BASE, stages: f.stages }, w.ports)).toBe(7);
    expect(record(w).notes.join('\n')).toContain('boom in repair');
  });

  it('[upgrade] a BenchError from the harness keeps its own exit code', async () => {
    const f = fakes({ harnessError: new BenchError('runner/unknown', 2, 'unknown runner') });
    expect(await upgrade({ ...BASE, bench: true, stages: f.stages }, world().ports)).toBe(2);
    const g = fakes({ harnessError: new BenchError('build/failed', 7, 'build failed') });
    expect(await upgrade({ ...BASE, bench: true, stages: g.stages }, world().ports)).toBe(7);
  });

  it('[upgrade] the worktree is removed even when the harness fails', async () => {
    const w = world();
    const f = fakes({ harnessError: new BenchError('build/failed', 7, 'build failed') });
    await upgrade({ ...BASE, bench: true, stages: f.stages }, w.ports);
    expect(w.execCalls.some((c) => c.args.includes('worktree') && c.args.includes('remove'))).toBe(
      true,
    );
  });

  it('[upgrade] a failed install is an internal error', async () => {
    const f = fakes({ installCode: 7 });
    expect(await upgrade({ ...BASE, stages: f.stages }, world().ports)).toBe(7);
  });

  it('[upgrade] files the codemod could not write are an internal error', async () => {
    const f = fakes({
      codemod: { ...CODEMOD_OK, errors: [{ file: 'src/index.ts', message: 'disk full' }] },
    });
    expect(await upgrade({ ...BASE, stages: f.stages }, world().ports)).toBe(7);
  });

  it('[upgrade] Node outside engines is refused unless allowed, and then recorded', async () => {
    const none = fakes();
    const old = { ...BASE, nodeVersion: 'v18.0.0' };
    const strictFiles = {
      ...FILES,
      [`${CWD}/package.json`]: '{"name":"app","engines":{"node":">=24"}}',
    };
    const w = fakeWorld({ files: strictFiles });
    expect(await upgrade({ ...old, stages: none.stages }, w.ports)).toBe(6);
    expect(none.log).toEqual([]);
    const allowed = fakeWorld({ files: strictFiles });
    const f = fakes();
    expect(
      await upgrade({ ...old, allowNodeMismatch: true, stages: f.stages }, allowed.ports),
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
    expect(await upgrade(options, w.ports)).toBe(0);
    expect(f.codemodCalls).toEqual([{ only: 'src/**/*.ts' }]);
    expect(f.planCalls).toEqual([
      { source: '/artifacts/tarballs', install: false, importStyle: 'kit' },
    ]);
    expect(w.execCalls.some((c) => c.args.includes('install'))).toBe(false);
  });

  it('[upgrade] --report-dir moves the report', async () => {
    const w = world();
    const f = fakes();
    expect(await upgrade({ ...BASE, reportDir: 'out/rep', stages: f.stages }, w.ports)).toBe(0);
    for (const name of ['report.json', 'report.md', 'upgrade.json']) {
      expect(w.files.has(`${CWD}/out/rep/${name}`)).toBe(true);
    }
    expect(w.files.has(`${CWD}/be-migration/report.json`)).toBe(false);
  });

  it('[upgrade] deps keeps effect while a migrated source still imports it', async () => {
    const w = world();
    const f = fakes();
    const stages = { ...f.stages, planDependencies, applyDependencies };
    expect(await upgrade({ ...BASE, install: false, stages }, w.ports)).toBe(0);
    const manifest = JSON.parse(w.files.get(`${CWD}/package.json`) ?? '{}') as {
      dependencies?: Record<string, string>;
    };
    expect(manifest.dependencies?.['effect']).toBe('3.0.0');
    const report = JSON.parse(w.files.get(`${CWD}/be-migration/report.json`) ?? '{}') as {
      dependencies: { removed: { name: string }[] };
    };
    expect(report.dependencies.removed.map((entry) => entry.name)).not.toContain('effect');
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
    const stages = { ...f.stages, planDependencies, applyDependencies };
    await upgrade({ ...BASE, install: false, stages }, w.ports);
    const manifest = JSON.parse(w.files.get(`${CWD}/package.json`) ?? '{}') as {
      dependencies?: Record<string, string>;
    };
    expect(manifest.dependencies?.['effect']).toBe('3.0.0');
  });

  it('[upgrade] deps removes effect once no source imports it', async () => {
    const w = fakeWorld({
      files: { ...FILES, [`${CWD}/src/index.ts`]: 'export const x = 1;\n' },
    });
    const f = fakes();
    const stages = { ...f.stages, planDependencies, applyDependencies };
    expect(await upgrade({ ...BASE, install: false, stages }, w.ports)).toBe(0);
    const manifest = JSON.parse(w.files.get(`${CWD}/package.json`) ?? '{}') as {
      dependencies?: Record<string, string>;
    };
    expect(manifest.dependencies?.['effect']).toBeUndefined();
  });

  it('[upgrade] the real pipeline migrates a small project', async () => {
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
      git: { isClean: () => Promise.resolve(true), headSha: () => Promise.resolve('abc1234') },
    };
    const code = await upgrade(
      {
        ...BASE,
        cwd: dir,
        install: false,
        stages: { codemod: (options, p) => runCodemod({ ...options, plugin }, p) },
      },
      ports,
    );
    expect(code).toBe(0);
    expect(await readFileText(dir, 'src/index.ts')).not.toContain("from 'effect'");
    const manifest = JSON.parse(await readFileText(dir, 'package.json')) as {
      dependencies: Record<string, string>;
    };
    expect(manifest.dependencies['@better-effect/core']).toBeDefined();
    expect(manifest.dependencies['effect']).toBeUndefined();
    const report = JSON.parse(await readFile(join(dir, 'be-migration', 'report.json'), 'utf8')) as {
      exitCode: number;
      problems: string[];
    };
    expect(report.exitCode).toBe(0);
    expect(report.problems).toEqual([]);
  });

  it('[upgrade] the report counts rewritten sites as exact, inferred or defaulted', async () => {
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
      git: { isClean: () => Promise.resolve(true), headSha: () => Promise.resolve('abc1234') },
    };
    await upgrade(
      {
        ...BASE,
        cwd: dir,
        install: false,
        stages: { codemod: (options, p) => runCodemod({ ...options, plugin }, p) },
      },
      ports,
    );
    expect(await readFileText(dir, 'src/index.ts')).not.toContain("from 'effect'");
    const report = JSON.parse(await readFile(join(dir, 'be-migration', 'report.json'), 'utf8')) as {
      summary: { sites: number; byOutcome: Record<string, number> };
    };
    const applied =
      (report.summary.byOutcome['exact'] ?? 0) +
      (report.summary.byOutcome['inferred'] ?? 0) +
      (report.summary.byOutcome['defaulted'] ?? 0);
    expect(applied).toBeGreaterThan(0);
    expect(report.summary.sites).toBeGreaterThanOrEqual(applied);
  });
});

describe('[upgrade real mapping]', () => {
  it('[upgrade] the report uses the real mapping rows and hash', async () => {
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
      git: { isClean: () => Promise.resolve(true), headSha: () => Promise.resolve('abc1234') },
    };
    await upgrade(
      {
        ...BASE,
        cwd: dir,
        install: false,
        stages: { codemod: (options, p) => runCodemod({ ...options, plugin }, p) },
      },
      ports,
    );
    const report = JSON.parse(await readFile(join(dir, 'be-migration', 'report.json'), 'utf8')) as {
      tool: { mappingsHash: string };
      files: {
        sites: { row: { id: string }; group: string; outcome: string; confidence: string }[];
      }[];
    };
    const table = await loadMappingTable();
    const sites = report.files.flatMap((file) => file.sites);
    expect(sites.length).toBeGreaterThan(0);
    expect(sites.map((site) => site.group)).not.toContain('codemod');
    const known = sites.filter((site) => table.has(site.row.id));
    expect(known.length).toBeGreaterThan(0);
    for (const site of known) {
      const row = table.get(site.row.id);
      expect([site.group, site.outcome, site.confidence]).toEqual([
        row?.group,
        row?.outcome,
        row?.confidence,
      ]);
    }
    expect(report.tool.mappingsHash).toMatch(/^[0-9a-f]{8,}$/);
  });
});

const DRAFT_BASE = {
  rule: 'migrate-run',
  messageId: 'direct',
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
      row: { id: string };
      to: { kind: string; module?: string };
    }[];
  }[];
}

function reportOf(w: FakeWorld): ReportView {
  return JSON.parse(w.files.get(`${CWD}/be-migration/report.json`) ?? '{}') as ReportView;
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
          messageId: 'pipe',
          line: 3,
          key: 'Function.pipe',
          message: 'see `#pipe`',
        },
      ],
      residual: [{ ...DRAFT_BASE, line: 4, key: 'Nope.nothing', message: 'no row' }],
    };
    const f = fakes({ codemod });
    const w = world();
    await upgrade({ ...BASE, stages: f.stages }, w.ports);
    const report = reportOf(w);
    expect(report.summary.byGroup).toEqual({ 'MG-01': 2, unmapped: 1 });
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
    await upgrade({ ...BASE, stages: f.stages }, w.ports);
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
        { rule: '', messageId: '', file: 'src/index.ts', line: 0, column: 0, key: '', message: '' },
      ],
    };
    const f = fakes({ codemod });
    const w = world();
    await upgrade({ ...BASE, stages: f.stages }, w.ports);
    const report = reportOf(w);
    expect(report.problems).toEqual([]);
    expect(report.summary.byGroup).toEqual({ unmapped: 1 });
  });

  it('[upgrade] the sample rule set leaves no site unmapped', async () => {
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
      git: { isClean: () => Promise.resolve(true), headSha: () => Promise.resolve('abc1234') },
    };
    await upgrade(
      {
        ...BASE,
        cwd: dir,
        install: false,
        stages: { codemod: (options, p) => runCodemod({ ...options, plugin }, p) },
      },
      ports,
    );
    const report = JSON.parse(
      await readFile(join(dir, 'be-migration', 'report.json'), 'utf8'),
    ) as ReportView;
    const table = await loadMappingTable();
    const sites = report.files.flatMap((file) => file.sites);
    expect(sites.length).toBeGreaterThan(0);
    expect(report.summary.byGroup['unmapped']).toBeUndefined();
    expect(sites.filter((site) => !table.has(site.row.id))).toEqual([]);
  });
});

describe('[upgrade args]', () => {
  it('[upgrade args] no flags give the defaults', () => {
    expect(parseUpgradeArgs([])).toEqual({
      ok: true,
      options: {
        install: true,
        bench: true,
        gate: false,
        reportDir: 'be-migration',
        timeout: 'wait-for-cleanup',
        airlockTransient: 'preserve',
        importStyle: 'packages',
        allowNodeMismatch: false,
      },
    });
  });

  it('[upgrade args] all flags are read', () => {
    const parsed = parseUpgradeArgs([
      '--only',
      'src/**',
      '--deps-from',
      '/tarballs',
      '--no-install',
      '--no-bench',
      '--gate',
      '--report-dir',
      'out',
      '--semantics',
      'timeout=deadline',
      '--semantics',
      'airlockTransient=enable',
      '--import-style',
      'kit',
      '--allow-node-mismatch',
    ]);
    expect(parsed).toEqual({
      ok: true,
      options: {
        only: 'src/**',
        depsFrom: '/tarballs',
        install: false,
        bench: false,
        gate: true,
        reportDir: 'out',
        timeout: 'deadline',
        airlockTransient: 'enable',
        importStyle: 'kit',
        allowNodeMismatch: true,
      },
    });
  });

  it('[upgrade args] an unknown flag is a usage error naming it', () => {
    const parsed = parseUpgradeArgs(['--frobnicate']);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.message).toContain('--frobnicate');
  });

  it('[upgrade args] a missing value is a usage error', () => {
    const parsed = parseUpgradeArgs(['--only']);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.message).toContain('--only');
  });

  it('[upgrade args] a bad enum value is a usage error', () => {
    for (const args of [
      ['--semantics', 'timeout=never'],
      ['--semantics', 'airlockTransient=always'],
      ['--semantics', 'airlockTransient='],
      ['--semantics', 'retry=wait-for-cleanup'],
      ['--import-style', 'barrel'],
    ]) {
      expect(parseUpgradeArgs(args).ok).toBe(false);
    }
  });
});

describe('[upgrade exit codes]', () => {
  it('[exitCodeOf] an empty list is 0', () => {
    expect(exitCodeOf([])).toBe(0);
  });

  it('[exitCodeOf] the first of 7, 2, 6, 3, 1, 4, 5, 0 present wins', () => {
    const cases: readonly [readonly ExitCode[], ExitCode][] = [
      [[5, 4, 1, 3, 6, 2, 7], 7],
      [[5, 4, 1, 3, 6, 2], 2],
      [[5, 4, 1, 3, 6], 6],
      [[5, 4, 1, 3], 3],
      [[5, 4, 1], 1],
      [[5, 4], 4],
      [[5, 0], 5],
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
    git: { isClean: () => Promise.resolve(true), headSha: () => Promise.resolve('abc1234') },
  };
  const code = await upgrade(
    {
      ...BASE,
      cwd: dir,
      install: false,
      stages: { codemod: (options, p) => runCodemod({ ...options, plugin }, p) },
    },
    ports,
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

// T-1275: the reader goes through the Effect-era `Cache.get(cache, key)`; the op spec is typed from the memo.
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
  it('[DL-T1000] a layer factory provided from another module migrates to type-checking code', async () => {
    const { code, dir } = await upgradeReal({
      'src/store.ts': CROSS_STORE,
      'src/consumer.ts': CROSS_PROVIDER,
    });
    const store = await readFileText(dir, 'src/store.ts');
    expect(store).toContain('makeStoreLayer(fetchItem: (id: string) => string): { store: Store }');
    expect(store).not.toContain('store: () =>');
    expect(await readFileText(dir, 'src/consumer.ts')).toContain('okStore)');
    expect(code).toBe(0);
  });

  it('[DL-T1000] a memo exported by one module and read in another is read as the memoised function', async () => {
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
  });

  it('[DL-T1000] a Cache.get on a memo local read in another module types the op from the memo (T-1275)', async () => {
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
  });

  it('[DL-T1000] without any importer that provides the factory the thunk stays', async () => {
    const { dir } = await upgradeReal({ 'src/store.ts': CROSS_STORE });
    expect(await readFileText(dir, 'src/store.ts')).toContain('{ store: () => Store }');
  });
});
