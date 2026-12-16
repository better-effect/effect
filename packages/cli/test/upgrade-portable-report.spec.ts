import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fakeClock } from '@better-effect/kernel';
import { afterAll, describe, expect, it } from '@rstest/core';
import { series } from '../src/bench/stats.ts';
import type { CodemodResult } from '../src/codemod.ts';
import type { HarnessResult } from '../src/harness.ts';
import type { Ports } from '../src/ports.ts';
import type { CheckResult } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeStages } from '../src/upgrade.ts';
import { fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { FIXTURE_TSCONFIG, realPorts, writeTree } from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const MARKER = 'jane-doe-home';
const tops: string[] = [];

afterAll(async () => {
  await Promise.all(tops.splice(0).map(async (dir) => rm(dir, { recursive: true, force: true })));
});

const FILES: Readonly<Record<string, string>> = {
  'package.json': JSON.stringify({ name: 'app', engines: { node: '>=20' } }),
  'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  'tsconfig.json': FIXTURE_TSCONFIG,
  'src/index.ts': 'export const x = 1;\n',
};

type Layout = 'root' | 'nested' | 'none';

interface Place {
  readonly top: string;
  readonly realTop: string;
  readonly base: string;
  readonly project: string;
}

async function place(layout: Layout, parent = MARKER): Promise<Place> {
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

const CODEMOD_OK: CodemodResult = {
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

interface StubChoices {
  readonly codemod?: CodemodResult;
  readonly findings?: readonly string[];
  readonly generateError?: string;
  readonly cwds?: string[];
  readonly harness?: UpgradeStages['harness'];
}

function stubs(choices: StubChoices = {}): Partial<UpgradeStages> {
  return {
    codemod: async (options) => {
      choices.cwds?.push(options.cwd);
      return Promise.resolve(choices.codemod ?? CODEMOD_OK);
    },
    compose: async () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    generate: async () =>
      choices.generateError === undefined
        ? Promise.resolve([])
        : Promise.reject(new Error(choices.generateError)),
    planDependencies: () => ({ packageJSONPath: 'package.json', changes: [], install: false }),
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

const PINNED = { clock: fakeClock({ now: 1_000 }) };

const REAL_PORTS: Ports = {
  ...realPorts,
  git: {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  },
};

function optionsFor(cwd: string, more: Partial<UpgradeOptions> = {}): UpgradeOptions {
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

async function readReportDir(project: string, dir = 'be-migration'): Promise<Written> {
  const [json, markdown, record] = await Promise.all(
    NAMES.map(async (name) => readFile(join(project, dir, name), 'utf8')),
  );
  return { 'report.json': json ?? '', 'report.md': markdown ?? '', 'upgrade.json': record ?? '' };
}

function pathOf(value: unknown, ...keys: readonly string[]): unknown {
  let current = value;
  for (const key of keys) {
    current =
      typeof current === 'object' && current !== null ? Reflect.get(current, key) : undefined;
  }
  return current;
}

function rootOf(written: Written): string | undefined {
  const root = pathOf(JSON.parse(written['report.json']), 'project', 'root');
  return typeof root === 'string' ? root : undefined;
}

async function runIn(
  where: Place,
  more: Partial<UpgradeOptions> = {},
  choices: StubChoices = {},
): Promise<Written> {
  await promiseOfOp(
    upgrade({ ...optionsFor(where.project, more), stages: stubs(choices) }, REAL_PORTS, PINNED),
  );
  return readReportDir(where.project, more.reportDir);
}

function expectNoLeak(written: Written, where: Place): void {
  for (const text of Object.values(written)) {
    expect(text).not.toContain(where.project);
    expect(text).not.toContain(where.base);
    expect(text).not.toContain(where.top);
    expect(text).not.toContain(where.realTop);
    expect(text).not.toContain(MARKER);
  }
}

describe('the root of the project in report.json', () => {
  it('[portable-report] a project at the git root records "."', async () => {
    const where = await place('root');
    expect(rootOf(await runIn(where))).toBe('.');
  });

  it('[portable-report] a project nested in a git repository records its path from the git root', async () => {
    const where = await place('nested');
    const written = await runIn(where);
    expect(rootOf(written)).toBe('lambda/router');
    expectNoLeak(written, where);
  });

  it('[portable-report] a project outside any git repository records "."', async () => {
    const where = await place('none');
    const written = await runIn(where);
    expect(rootOf(written)).toBe('.');
    expectNoLeak(written, where);
  });

  it('[portable-report] a custom report directory is relative too', async () => {
    const where = await place('root');
    const written = await runIn(where, { reportDir: 'out/rep' });
    expect(rootOf(written)).toBe('.');
    expectNoLeak(written, where);
  });
});

describe('what the written files may quote', () => {
  it('[portable-report] no written file holds the absolute project path or the marker', async () => {
    const where = await place('root');
    const written = await runIn(
      where,
      {},
      {
        findings: [
          `tsc: ${where.project}/src/index.ts(1,1): TS2307 cannot find ${where.base}/shared/x.ts, cache ${homedir()}/.cache/x`,
        ],
      },
    );
    expectNoLeak(written, where);
    const findings = pathOf(JSON.parse(written['report.json']), 'check', 'findings');
    const first: unknown = Array.isArray(findings) ? findings[0] : undefined;
    const reported = pathOf(first, 'message');
    const message = typeof reported === 'string' ? reported : '';
    expect(message).toContain('tsc: src/index.ts(1,1): TS2307 cannot find ../shared/x.ts');
    expect(message).toContain('cache ~/.cache/x');
  });

  it('[portable-report] a formatter failure that names a report file is noted without the path', async () => {
    const dir = '/home/jane-doe-home/proj';
    const w = fakeWorld({
      files: {
        ...Object.fromEntries(
          Object.entries(FILES).map(([name, text]) => [`${dir}/${name}`, text]),
        ),
        [`${dir}/node_modules/.bin/oxfmt`]: '',
      },
      exec: (call) =>
        call.command.endsWith('oxfmt')
          ? { code: 2, stdout: '', stderr: `cannot parse ${dir}/be-migration/report.json` }
          : { code: 0, stdout: '', stderr: '' },
    });
    await promiseOfOp(upgrade({ ...optionsFor(dir), stages: stubs() }, w.ports, PINNED));
    const record = w.files.get(`${dir}/be-migration/upgrade.json`) ?? '';
    expect(record).toContain('cannot parse be-migration/report.json');
    expect(record).not.toContain(dir);
    expect(record).not.toContain(MARKER);
  });

  it('[portable-report] a sibling directory that only starts like the project name is not taken for the project', async () => {
    const where = await place('root');
    const written = await runIn(where, {}, { findings: [`see ${where.project}-other/file.ts`] });
    expect(written['report.json']).toContain('see ../proj-other/file.ts');
    expectNoLeak(written, where);
  });

  it('[portable-report] a failing stage keeps its message with the path made relative', async () => {
    const where = await place('root');
    const code = await promiseOfOp(
      upgrade(
        {
          ...optionsFor(where.project),
          stages: stubs({ generateError: `cannot write ${where.project}/airlocks/x.ts` }),
        },
        REAL_PORTS,
        PINNED,
      ),
    );
    const record = await readFile(join(where.project, 'be-migration', 'upgrade.json'), 'utf8');
    expect(code).toBe(7);
    expect(record).toContain('cannot write airlocks/x.ts');
    expect(record).not.toContain(where.project);
    expect(record).not.toContain(MARKER);
  });

  it('[portable-report] [regression] report.md quotes no machine path in the default and in a custom report directory', async () => {
    for (const reportDir of ['be-migration', 'out/rep']) {
      const where = await place('root');
      const reason = `see ${where.project}/scripts/x.sh`;
      const base = stubs();
      const stages: Partial<UpgradeStages> = {
        ...base,
        applyDependencies: async (_project, plan) =>
          Promise.resolve({
            changes: plan.changes,
            installCode: undefined,
            installOutput: '',
            exitCode: 0,
            tooling: [
              { kind: 'script-left', file: 'package.json', name: 'build', before: 'tsc', reason },
            ],
          }),
      };
      await promiseOfOp(
        upgrade({ ...optionsFor(where.project, { reportDir }), stages }, REAL_PORTS, PINNED),
      );
      const written = await readReportDir(where.project, reportDir);
      expectNoLeak(written, where);
      expect(written['report.md']).toContain('see scripts/x.sh');
    }
  });
});

describe('the time of a run', () => {
  it('[CP-5] the start and the end of the report are the time of the context clock', async () => {
    const where = await place('root');
    const now = Date.parse('2026-12-12T10:20:30.000Z');
    await promiseOfOp(
      upgrade({ ...optionsFor(where.project), stages: stubs() }, REAL_PORTS, {
        clock: fakeClock({ now }),
      }),
    );
    const written = await readReportDir(where.project);
    const report: unknown = JSON.parse(written['report.json']);
    expect(pathOf(report, 'startedAt')).toBe(new Date(now).toISOString());
    expect(pathOf(report, 'finishedAt')).toBe(new Date(now).toISOString());
  });

  it('[CP-6] without a context the report holds the host time taken during the call', async () => {
    const where = await place('root');
    const before = Date.now();
    await promiseOfOp(upgrade({ ...optionsFor(where.project), stages: stubs() }, REAL_PORTS));
    const after = Date.now();
    const written = await readReportDir(where.project);
    const report: unknown = JSON.parse(written['report.json']);
    for (const key of ['startedAt', 'finishedAt']) {
      const stamp = pathOf(report, key);
      expect(typeof stamp).toBe('string');
      const time = Date.parse(String(stamp));
      expect(time).toBeGreaterThanOrEqual(before);
      expect(time).toBeLessThanOrEqual(after);
    }
  });
});

describe('--deps-from and the config hash', () => {
  it('[portable-report] an absolute --deps-from directory is not written and hashes like the relative one', async () => {
    const absolute = await place('root');
    const relative = await place('root');
    const first = await runIn(absolute, { depsFrom: join(absolute.project, 'vendor') });
    const second = await runIn(relative, { depsFrom: 'vendor' });
    expectNoLeak(first, absolute);
    expectNoLeak(second, relative);
    expect(first['report.json']).toBe(second['report.json']);
  });
});

describe('the same text on every machine and on every run', () => {
  it('[portable-report] the same project in two differently named parent directories gives the same files', async () => {
    const one = await place('nested', MARKER);
    const two = await place('nested', 'john-roe-laptop');
    const message = (where: Place): string => `at ${where.project}/src/a.ts and ${where.base}/s.ts`;
    const first = await runIn(one, {}, { findings: [message(one)] });
    const second = await runIn(two, {}, { findings: [message(two)] });
    expect(first).toStrictEqual(second);
  });

  it('[portable-report] a second run writes the same text', async () => {
    const where = await place('nested');
    const choices: StubChoices = { findings: [`bad ${where.project}/src/index.ts`] };
    const first = await runIn(where, {}, choices);
    const second = await runIn(where, {}, choices);
    expect(second).toStrictEqual(first);
    expectNoLeak(first, where);
  });
});

const FAKE_DIR = '/home/jane-doe-home/proj';

function fakeProject(): FakeWorld {
  return fakeWorld({
    files: Object.fromEntries(
      Object.entries(FILES).map(([name, text]) => [`${FAKE_DIR}/${name}`, text]),
    ),
  });
}

function harnessQuoting(before: { path: string }, after: { path: string }): HarnessResult {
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
  const failing = (path: string): HarnessResult['runtime']['before'] => [
    { entry: 'lambda', proxy: true, failure: `${path}/dist/lambda.js threw` },
  ];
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
      comparison: { equal: true, differences: [], flaky: [], exitCode: 0 },
    },
    entries: {},
    bundle: { before: {}, after: {} },
    typecheck: { before: typecheck, after: typecheck },
    runtime: { before: failing(before.path), after: failing(after.path) },
    gateMisses: [],
    exitCode: 0,
  };
}

describe('what the stages and the harness see', () => {
  it('[portable-report] the harness quotes of the before and after worktree paths are not written', async () => {
    const w = fakeProject();
    const seen: string[] = [];
    const harness: UpgradeStages['harness'] = async (before, after) => {
      seen.push(before.path, after.path);
      return Promise.resolve(harnessQuoting(before, after));
    };
    await promiseOfOp(
      upgrade(
        { ...optionsFor(FAKE_DIR, { bench: true }), stages: stubs({ harness }) },
        w.ports,
        PINNED,
      ),
    );
    const written = [
      `${FAKE_DIR}/be-migration/report.json`,
      `${FAKE_DIR}/be-migration/upgrade.json`,
    ]
      .map((path) => w.files.get(path) ?? '')
      .join('\n');
    expect(seen[0]).toContain('be-before-');
    expect(seen[1]).toBe(FAKE_DIR);
    expect(written).toContain('dist/lambda.js threw');
    expect(written).not.toContain('be-before-');
    expect(written).not.toContain(FAKE_DIR);
    expect(written).not.toContain(MARKER);
  });

  it('[portable-report] the stages still get the absolute project root', async () => {
    const w = fakeProject();
    const cwds: string[] = [];
    await promiseOfOp(
      upgrade({ ...optionsFor(FAKE_DIR), stages: stubs({ cwds }) }, w.ports, PINNED),
    );
    expect(cwds).toStrictEqual([FAKE_DIR]);
  });

  it('[portable-report] the site rows and the mapping hash do not change', async () => {
    const w = fakeProject();
    const codemod: CodemodResult = {
      ...CODEMOD_OK,
      applied: [
        {
          rule: 'migrate-run',
          messageID: 'direct',
          file: 'src/index.ts',
          line: 2,
          column: 20,
          key: 'Effect.runPromise',
          message: 'run it; see `run`',
        },
      ],
    };
    await promiseOfOp(
      upgrade({ ...optionsFor(FAKE_DIR), stages: stubs({ codemod }) }, w.ports, PINNED),
    );
    const report: unknown = JSON.parse(w.files.get(`${FAKE_DIR}/be-migration/report.json`) ?? '{}');
    const hash = pathOf(report, 'tool', 'mappingsHash');
    expect(typeof hash === 'string' ? hash : '').toMatch(/^[0-9a-f]{8,}$/);
    expect(pathOf(report, 'project', 'root')).toBe('.');
    const files = pathOf(report, 'files');
    const sites: readonly unknown[] = Array.isArray(files)
      ? files.flatMap((file: unknown): readonly unknown[] => {
          const own = pathOf(file, 'sites');
          return Array.isArray(own) ? own : [];
        })
      : [];
    const site = sites[0];
    expect(pathOf(site, 'row', 'id')).toBe('Effect.runPromise');
    expect(pathOf(site, 'line')).toBe(2);
    expect(pathOf(site, 'outcome')).not.toBe('fallback');
  });
});
