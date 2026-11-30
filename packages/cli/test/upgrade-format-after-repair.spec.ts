/*
Feature: upgrade leaves every file it wrote in the project's own format (T-1392)
  As a developer whose project gates on its formatter check
  I want every file that better-effect upgrade writes or changes to come out formatted by my formatter
  So that the project's format check passes on the upgrade output with no hand formatting

  Background:
    Given the formatter is found the way the codemod finds it: the project's oxfmt in node_modules/.bin, else its prettier only with a prettier config, else none
    And the report files are report.json, report.md and upgrade.json in the report directory

  Scenario: the real oxfmt leaves nothing for the format check after an upgrade that repaired and generated
    Given a project whose tree passes its own oxfmt check
    And a codemod that rewrites src/index.ts to import ./migrated/log.ts, the real generate stage and a repair that appends one long line to src/index.ts
    When upgrade runs
    Then the exit code is 0
    And src/migrated/log.ts was generated
    And the project's oxfmt check passes on the whole tree

  Scenario: a second upgrade changes nothing and still passes the format check
    Given the project of the scenario above after one upgrade
    When upgrade runs again
    Then no source file changed
    And the project's oxfmt check passes on the whole tree

  Scenario: the formatter gets the union of the changed files once, before check, and then the report files
    Given a project with an oxfmt and an untouched file src/keep.ts
    And a codemod that changed src/index.ts, a generate that wrote src/migrated/log.ts and a repair that changed src/repaired.ts
    When upgrade runs
    Then the first formatter run gets exactly src/index.ts, src/migrated/log.ts and src/repaired.ts
    And it runs after repair and before check
    And the later formatter runs get exactly report.json, report.md and upgrade.json of the report directory
    And src/keep.ts is never given to the formatter

  Scenario: a custom report directory is formatted where the reports are
    Given --report-dir out/rep and a project with an oxfmt
    When upgrade runs
    Then the report files given to the formatter are under out/rep

  Scenario: a prettier without a prettier config is not used
    Given a project with only a prettier in node_modules/.bin and no prettier config
    When upgrade runs
    Then no formatter process starts

  Scenario: a project without a formatter keeps the text the stages wrote
    Given a project with no formatter
    When upgrade runs
    Then no formatter process starts, the exit code is 0 and report.json is the plain JSON text

  Scenario: a failing formatter keeps the text and is noted, not fatal
    Given a project whose oxfmt exits 2 with "boom" on stderr
    When upgrade runs
    Then the exit code is still 0
    And upgrade.json notes name the formatter and "boom"
    And report.json is still the plain JSON text

  Scenario: when no stage changed a source file only the report files are formatted
    Given a project with an oxfmt and a codemod, generate and repair that change nothing
    When upgrade runs
    Then every formatter run gets only report files

Unit tests are generated from this BDD description.
*/
import { chmod, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import type { CodemodResult } from '../src/codemod.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { CheckResult, GeneratedFile } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradeRecord, UpgradeStages } from '../src/upgrade.ts';
import { fakeWorld } from './support/fake-ports.ts';
import type { ExecCall, FakeWorld } from './support/fake-ports.ts';
import {
  PACKAGES_DIR,
  cleanupProjects,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const CLEAN_CHECK: CheckResult = {
  findings: [],
  warnings: [],
  clean: true,
  progress: { files: 1, filesWithEffect: 0 },
  exitCode: 0,
};

const OK: ExecResult = { code: 0, stdout: '', stderr: '' };

/** What the fake stages change; every list is project-relative. */
interface StageChoices {
  readonly codemodChanged: readonly string[];
  readonly generated: readonly GeneratedFile[];
  readonly repairChanged: readonly string[];
}

function codemodResult(changedFiles: readonly string[]): CodemodResult {
  return { passes: 1, changedFiles, residual: [], maxPassesReached: false, errors: [] };
}

function repairResult(
  changedFiles: readonly string[],
): Awaited<ReturnType<UpgradeStages['repair']>> {
  return { rounds: 1, changedFiles, remaining: [], unknownFailureSites: [], exitCode: 0 };
}

/** Stages that change nothing on disk by themselves; `log` records the stage order. */
function quietStages(log: string[]): Partial<UpgradeStages> {
  return {
    compose: () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: () =>
      Promise.resolve({ changes: [], installCode: undefined, installOutput: '', exitCode: 0 }),
    check: () => {
      log.push('check');
      return Promise.resolve(CLEAN_CHECK);
    },
  };
}

/** Fake stages that report the given changes without writing them. */
function reportingStages(log: string[], choices: StageChoices): Partial<UpgradeStages> {
  return {
    ...quietStages(log),
    codemod: () => {
      log.push('codemod');
      return Promise.resolve(codemodResult(choices.codemodChanged));
    },
    generate: () => {
      log.push('generate');
      return Promise.resolve(choices.generated);
    },
    repair: () => {
      log.push('repair');
      return Promise.resolve(repairResult(choices.repairChanged));
    },
  };
}

const CWD = '/work/app';
const OXFMT = `${CWD}/node_modules/.bin/oxfmt`;

const FAKE_FILES: Readonly<Record<string, string>> = {
  [`${CWD}/package.json`]: JSON.stringify({ name: 'app', dependencies: { effect: '3.0.0' } }),
  [`${CWD}/pnpm-lock.yaml`]: 'lockfileVersion: 9\n',
  [`${CWD}/tsconfig.json`]: '{}',
  [`${CWD}/src/index.ts`]: 'export const x = 1;\n',
  [`${CWD}/src/repaired.ts`]: 'export const r = 1;\n',
  [`${CWD}/src/keep.ts`]: 'export const k = 1;\n',
  [`${CWD}/src/migrated/log.ts`]: 'export const l = 1;\n',
};

const ALL_CHANGES: StageChoices = {
  codemodChanged: ['src/index.ts'],
  generated: [{ module: 'src/migrated/log.ts', path: 'src/migrated/log.ts', status: 'written' }],
  repairChanged: ['src/repaired.ts'],
};

const NO_CHANGES: StageChoices = { codemodChanged: [], generated: [], repairChanged: [] };

const FAKE_BASE: UpgradeOptions = {
  cwd: CWD,
  install: false,
  bench: false,
  gate: false,
  reportDir: 'be-migration',
  timeout: 'wait-for-cleanup',
  importStyle: 'packages',
  allowNodeMismatch: false,
  nodeVersion: 'v24.0.0',
};

function reportFiles(dir: string): readonly string[] {
  return ['report.json', 'report.md', 'upgrade.json'].map((name) => `${CWD}/${dir}/${name}`);
}

/** A fake world whose `bins` exist in node_modules/.bin; formatter processes log `format` and answer `answer`. */
function formatterWorld(
  log: string[],
  bins: readonly string[],
  answer: ExecResult = OK,
  extra: Readonly<Record<string, string>> = {},
): FakeWorld {
  const files: Record<string, string> = { ...FAKE_FILES, ...extra };
  for (const bin of bins) files[`${CWD}/node_modules/.bin/${bin}`] = '';
  return fakeWorld({
    files,
    exec: (call) => {
      if (!call.command.startsWith(`${CWD}/node_modules/.bin/`)) return OK;
      log.push('format');
      return answer;
    },
  });
}

function formatterCalls(w: FakeWorld): readonly ExecCall[] {
  return w.execCalls.filter((call) => call.command.startsWith(`${CWD}/node_modules/.bin/`));
}

function record(w: FakeWorld, dir = 'be-migration'): UpgradeRecord {
  const text = w.files.get(`${CWD}/${dir}/upgrade.json`);
  if (text === undefined) throw new Error('no upgrade.json written');
  return JSON.parse(text) as UpgradeRecord;
}

function isPlainJson(text: string | undefined): boolean {
  if (text === undefined) return false;
  return text === `${JSON.stringify(JSON.parse(text), null, 2)}\n`;
}

const sorted = (paths: readonly string[]): readonly string[] => paths.toSorted();

describe('[upgrade-format] with fake ports', () => {
  it('[upgrade-format] formats the union of changed files once before check, then the report files', async () => {
    const log: string[] = [];
    const w = formatterWorld(log, ['oxfmt']);
    const code = await upgrade(
      { ...FAKE_BASE, stages: reportingStages(log, ALL_CHANGES) },
      w.ports,
    );
    expect(code).toBe(0);
    const calls = formatterCalls(w);
    expect(calls[0]?.command).toBe(OXFMT);
    expect(sorted(calls[0]?.args ?? [])).toEqual(
      sorted([`${CWD}/src/index.ts`, `${CWD}/src/migrated/log.ts`, `${CWD}/src/repaired.ts`]),
    );
    expect(log.slice(log.indexOf('repair'), log.indexOf('check') + 1)).toEqual([
      'repair',
      'format',
      'check',
    ]);
    expect(sorted(calls.slice(1).flatMap((call) => call.args))).toEqual(
      sorted(reportFiles('be-migration')),
    );
    expect(calls.flatMap((call) => call.args)).not.toContain(`${CWD}/src/keep.ts`);
  });

  it('[upgrade-format] formats the report files under a custom report directory', async () => {
    const log: string[] = [];
    const w = formatterWorld(log, ['oxfmt']);
    const options = { ...FAKE_BASE, reportDir: 'out/rep' };
    expect(await upgrade({ ...options, stages: reportingStages(log, ALL_CHANGES) }, w.ports)).toBe(
      0,
    );
    expect(
      sorted(
        formatterCalls(w)
          .slice(1)
          .flatMap((call) => call.args),
      ),
    ).toEqual(sorted(reportFiles('out/rep')));
  });

  it('[upgrade-format] does not use a prettier without a prettier config', async () => {
    const log: string[] = [];
    const w = formatterWorld(log, ['prettier']);
    expect(
      await upgrade({ ...FAKE_BASE, stages: reportingStages(log, ALL_CHANGES) }, w.ports),
    ).toBe(0);
    expect(formatterCalls(w)).toEqual([]);
  });

  it('[upgrade-format] keeps the written text when the project has no formatter', async () => {
    const log: string[] = [];
    const w = formatterWorld(log, []);
    expect(
      await upgrade({ ...FAKE_BASE, stages: reportingStages(log, ALL_CHANGES) }, w.ports),
    ).toBe(0);
    expect(formatterCalls(w)).toEqual([]);
    expect(isPlainJson(w.files.get(`${CWD}/be-migration/report.json`))).toBe(true);
  });

  it('[upgrade-format] notes a failing formatter, keeps the text and keeps the exit code', async () => {
    const log: string[] = [];
    const w = formatterWorld(log, ['oxfmt'], { code: 2, stdout: '', stderr: 'boom\n' });
    expect(
      await upgrade({ ...FAKE_BASE, stages: reportingStages(log, ALL_CHANGES) }, w.ports),
    ).toBe(0);
    const notes = record(w).notes.join('\n');
    expect(notes).toContain('oxfmt');
    expect(notes).toContain('boom');
    expect(isPlainJson(w.files.get(`${CWD}/be-migration/report.json`))).toBe(true);
  });

  it('[upgrade-format] formats only the report files when no stage changed a source file', async () => {
    const log: string[] = [];
    const w = formatterWorld(log, ['oxfmt']);
    expect(await upgrade({ ...FAKE_BASE, stages: reportingStages(log, NO_CHANGES) }, w.ports)).toBe(
      0,
    );
    const calls = formatterCalls(w);
    expect(calls.length).toBeGreaterThan(0);
    const reports = reportFiles('be-migration');
    expect(calls.flatMap((call) => call.args).every((path) => reports.includes(path))).toBe(true);
  });
});

/** The workspace's own oxfmt, run through a wrapper so the project finds it in node_modules/.bin. */
const WORKSPACE_OXFMT = join(PACKAGES_DIR, '..', 'node_modules', '.bin', 'oxfmt');

const OXFMT_CONFIG = `${JSON.stringify(
  { printWidth: 100, singleQuote: true, ignorePatterns: ['pnpm-lock.yaml'] },
  null,
  2,
)}\n`;

const MIGRATED =
  "import { consoleLogger } from './migrated/log.ts';\n\nexport const log = consoleLogger();\n";

/** One line that repair appends, far wider than the print width. */
const REPAIR_LINE =
  "export type Logged = ReturnType<typeof consoleLogger>['debug'] | ReturnType<typeof consoleLogger>['info'] | ReturnType<typeof consoleLogger>['warn'];\n";

/** Fake codemod and repair that write real files, once each; the generate stage is the real one. */
function writingStages(dir: string, ports: Ports): Partial<UpgradeStages> {
  const index = join(dir, 'src', 'index.ts');
  return {
    ...quietStages([]),
    codemod: async () => {
      const text = await ports.fs.readText(index);
      if (!text.includes("from 'effect'")) return codemodResult([]);
      await ports.fs.writeText(index, MIGRATED);
      return codemodResult(['src/index.ts']);
    },
    repair: async () => {
      const text = await ports.fs.readText(index);
      if (text.includes('Logged')) return repairResult([]);
      await ports.fs.writeText(index, `${text}${REPAIR_LINE}`);
      return repairResult(['src/index.ts']);
    },
  };
}

async function oxfmtProject(): Promise<string> {
  const dir = await makeProject({
    'package.json': JSON.stringify({ name: 'sample', dependencies: { effect: '3.0.0' } }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    '.oxfmtrc.json': OXFMT_CONFIG,
    'src/index.ts': "import { Effect } from 'effect';\n\nexport const x = Effect.succeed(1);\n",
    'node_modules/.bin/oxfmt': `#!/bin/sh\nexec "${WORKSPACE_OXFMT}" "$@"\n`,
  });
  await chmod(join(dir, 'node_modules', '.bin', 'oxfmt'), 0o755);
  // Given: the original tree passes its own format check.
  await realPorts.exec.run(join(dir, 'node_modules', '.bin', 'oxfmt'), [], dir);
  return dir;
}

function formatCheck(dir: string): Promise<ExecResult> {
  return realPorts.exec.run(join(dir, 'node_modules', '.bin', 'oxfmt'), ['--check'], dir);
}

function projectPorts(): Ports {
  return {
    ...realPorts,
    git: { isClean: () => Promise.resolve(true), headSha: () => Promise.resolve('abc1234') },
    clock: { nowMs: () => 1_000 },
  };
}

/** Every file of the project outside node_modules and the report directory, by path. */
async function sourceTree(dir: string): Promise<ReadonlyMap<string, string>> {
  const tree = new Map<string, string>();
  for (const path of await readdir(dir, { recursive: true })) {
    if (path.startsWith('node_modules') || path.startsWith('be-migration')) continue;
    if (!(await stat(join(dir, path))).isFile()) continue;
    tree.set(path, await readFileText(dir, path));
  }
  return tree;
}

function realOptions(dir: string, ports: Ports): UpgradeOptions {
  return { ...FAKE_BASE, cwd: dir, stages: writingStages(dir, ports) };
}

describe('[upgrade-format] with the real oxfmt', () => {
  it('[upgrade-format] the format check passes after an upgrade that repaired and generated', async () => {
    const dir = await oxfmtProject();
    expect((await formatCheck(dir)).code).toBe(0);
    const ports = projectPorts();
    expect(await upgrade(realOptions(dir, ports), ports)).toBe(0);
    expect(await readFileText(dir, 'src/migrated/log.ts')).toContain('consoleLogger');
    expect(await readFileText(dir, 'src/index.ts')).toContain('Logged');
    const checked = await formatCheck(dir);
    expect(`${checked.stdout}${checked.stderr}`).not.toMatch(/src\/|be-migration\//);
    expect(checked.code).toBe(0);
  }, 60_000);

  it('[upgrade-format] a second upgrade changes no source file and still passes the format check', async () => {
    const dir = await oxfmtProject();
    const ports = projectPorts();
    await upgrade(realOptions(dir, ports), ports);
    const first = await sourceTree(dir);
    expect(await upgrade(realOptions(dir, ports), ports)).toBe(0);
    expect(await sourceTree(dir)).toEqual(first);
    expect((await formatCheck(dir)).code).toBe(0);
  }, 60_000);
});
