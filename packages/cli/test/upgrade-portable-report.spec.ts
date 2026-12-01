/*
BDD: ai-plans/bdd/cli/upgrade-portable-report.feature.md (copied here; the spec is generated from it)

Feature: the upgrade writes no absolute local path into the files it produces
  As a developer who commits be-migration/ to a shared repository
  I want report.json, report.md and upgrade.json to hold only project-relative paths
  So that the commit does not leak my user name or machine layout, and the same run gives the same text on every machine

  Background:
    Given a project in a directory whose name holds a personal marker ("jane-doe-home")
    And the stages see the real absolute path, because they need it to read and write files

  @T-1418
  Scenario: a project at the git root records "." as its root
    Given the project directory holds the .git entry
    When upgrade runs
    Then report.json project.root is "."

  @T-1418
  Scenario: a project nested in a git repository records its path from the git root
    Given the git root is two levels above the project ("repo", project "lambda/router")
    When upgrade runs
    Then report.json project.root is "lambda/router", with "/" separators

  @T-1418
  Scenario: a project outside any git repository records "."
    Given no directory above the project holds a .git entry
    When upgrade runs
    Then report.json project.root is "."

  @T-1418
  Scenario: no written file holds the absolute project path or the marker
    Given a check finding, a stage failure note and a tool message that quote absolute paths of the project, of its parent and of the home directory, and a formatter that fails naming a report file
    When upgrade runs
    Then no file under the report directory contains the absolute project path, the absolute parent path, the real temp directory path or the marker
    And the quoted messages are still there, with the project path made relative

  @T-1418
  Scenario: the --deps-from directory is written relative to the project
    Given --deps-from names an absolute directory below the project, and a second run names the same directory as a relative path
    When upgrade runs in each
    Then no written file holds the absolute directory, and the config hash is the same in both

  @T-1418
  Scenario: the before worktree path of the harness is not written
    Given the harness is on and its result quotes the before and the after worktree paths
    When upgrade runs
    Then report.json and upgrade.json hold neither path, and not the random worktree name

  @T-1418
  Scenario: the same project in two different directories gives the same files
    Given the same project content under two differently named parent directories
    When upgrade runs in each
    Then report.json, report.md and upgrade.json are identical byte for byte, config hash included

  @T-1418
  Scenario: a second run writes the same text
    Given a finished upgrade of a project and a fixed clock
    When upgrade runs again
    Then report.json, report.md and upgrade.json are byte-identical to the first run

  @T-1418
  Scenario: a failing stage keeps its message with the path made relative
    Given a stage that throws an error naming "<project>/airlocks/x.ts"
    When upgrade runs
    Then the exit code is 7 and upgrade.json notes the message with "airlocks/x.ts" and without the project path

  @T-1418
  Scenario: the stages still get the absolute project root
    When upgrade runs
    Then the codemod stage gets the absolute project directory as cwd

  @T-1418
  Scenario: a sibling directory that only starts like the project name is not taken for the project
    Given a message that names "<project>-other/file.ts"
    When upgrade runs
    Then the message is written as "../proj-other/file.ts", relative to the project

  @T-1418
  Scenario: a report written to a custom report directory is relative too
    Given --report-dir out/rep
    When upgrade runs
    Then out/rep/report.json project.root is "." and holds no absolute path

  @T-1418
  Scenario: the site rows and the mapping hash do not change
    Given a codemod that rewrote one site
    When upgrade runs
    Then report.json lists that site with its file, line and outcome, and the same tool.mappingsHash as before

Unit tests are generated from this BDD description.
*/
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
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

const MARKER = 'jane-doe-home';
const tops: string[] = [];

afterAll(async () => {
  await Promise.all(tops.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const FILES: Readonly<Record<string, string>> = {
  'package.json': JSON.stringify({ name: 'app', engines: { node: '>=20' } }),
  'pnpm-lock.yaml': 'lockfileVersion: 9\n',
  'tsconfig.json': FIXTURE_TSCONFIG,
  'src/index.ts': 'export const x = 1;\n',
};

type Layout = 'root' | 'nested' | 'none';

interface Place {
  /** Temp directory as `mkdtemp` made it. */
  readonly top: string;
  /** Its resolved path (macOS `/var` is `/private/var`). */
  readonly realTop: string;
  /** The parent of the repo or project; its name is the personal marker. */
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
    codemod: (options) => {
      choices.cwds?.push(options.cwd);
      return Promise.resolve(choices.codemod ?? CODEMOD_OK);
    },
    compose: () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    generate: () =>
      choices.generateError === undefined
        ? Promise.resolve([])
        : Promise.reject(new Error(choices.generateError)),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: (_project, plan) =>
      Promise.resolve({
        changes: plan.changes,
        installCode: undefined,
        installOutput: '',
        exitCode: 0,
      }),
    repair: () =>
      Promise.resolve({
        rounds: 1,
        changedFiles: [],
        remaining: [],
        unknownFailureSites: [],
        exitCode: 0,
      }),
    check: () => Promise.resolve(checkWith(choices.findings ?? [])),
    ...(choices.harness === undefined ? {} : { harness: choices.harness }),
  };
}

const REAL_PORTS: Ports = {
  ...realPorts,
  git: { isClean: () => Promise.resolve(true), headSha: () => Promise.resolve('abc1234') },
  clock: { nowMs: () => 1_000 },
};

function optionsFor(cwd: string, more: Partial<UpgradeOptions> = {}): UpgradeOptions {
  return {
    cwd,
    install: false,
    bench: false,
    gate: false,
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
    NAMES.map((name) => readFile(join(project, dir, name), 'utf8')),
  );
  return { 'report.json': json ?? '', 'report.md': markdown ?? '', 'upgrade.json': record ?? '' };
}

function rootOf(written: Written): string | undefined {
  const report = JSON.parse(written['report.json']) as { project: { root?: string } };
  return report.project.root;
}

async function runIn(
  where: Place,
  more: Partial<UpgradeOptions> = {},
  choices: StubChoices = {},
): Promise<Written> {
  await upgrade({ ...optionsFor(where.project, more), stages: stubs(choices) }, REAL_PORTS);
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
    const report = JSON.parse(written['report.json']) as {
      check: { findings: { message: string }[] };
    };
    const message = report.check.findings[0]?.message ?? '';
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
    await upgrade({ ...optionsFor(dir), stages: stubs() }, w.ports);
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
    const code = await upgrade(
      {
        ...optionsFor(where.project),
        stages: stubs({ generateError: `cannot write ${where.project}/airlocks/x.ts` }),
      },
      REAL_PORTS,
    );
    const record = await readFile(join(where.project, 'be-migration', 'upgrade.json'), 'utf8');
    expect(code).toBe(7);
    expect(record).toContain('cannot write airlocks/x.ts');
    expect(record).not.toContain(where.project);
    expect(record).not.toContain(MARKER);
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
    expect(first).toEqual(second);
  });

  it('[portable-report] a second run writes the same text', async () => {
    const where = await place('nested');
    const choices: StubChoices = { findings: [`bad ${where.project}/src/index.ts`] };
    const first = await runIn(where, {}, choices);
    const second = await runIn(where, {}, choices);
    expect(second).toEqual(first);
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
    const harness: UpgradeStages['harness'] = (before, after) => {
      seen.push(before.path, after.path);
      return Promise.resolve(harnessQuoting(before, after));
    };
    await upgrade(
      { ...optionsFor(FAKE_DIR, { bench: true }), stages: stubs({ harness }) },
      w.ports,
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
    await upgrade({ ...optionsFor(FAKE_DIR), stages: stubs({ cwds }) }, w.ports);
    expect(cwds).toEqual([FAKE_DIR]);
  });

  it('[portable-report] the site rows and the mapping hash do not change', async () => {
    const w = fakeProject();
    const codemod: CodemodResult = {
      ...CODEMOD_OK,
      applied: [
        {
          rule: 'migrate-run',
          messageId: 'direct',
          file: 'src/index.ts',
          line: 2,
          column: 20,
          key: 'Effect.runPromise',
          message: 'run it; see `run`',
        },
      ],
    };
    await upgrade({ ...optionsFor(FAKE_DIR), stages: stubs({ codemod }) }, w.ports);
    const report = JSON.parse(w.files.get(`${FAKE_DIR}/be-migration/report.json`) ?? '{}') as {
      tool: { mappingsHash: string };
      project: { root: string };
      files: { file: string; sites: { line: number; outcome: string; row: { id: string } }[] }[];
    };
    expect(report.tool.mappingsHash).toMatch(/^[0-9a-f]{8,}$/);
    expect(report.project.root).toBe('.');
    const site = report.files.flatMap((file) => file.sites)[0];
    expect(site?.row.id).toBe('Effect.runPromise');
    expect(site?.line).toBe(2);
    expect(site?.outcome).not.toBe('fallback');
  });
});
