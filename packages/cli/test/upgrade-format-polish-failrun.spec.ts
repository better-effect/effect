import { chmod, readdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import type { CodemodResult } from '../src/codemod.ts';
import { ExitCode } from '../src/exit-codes.ts';
import type { FileChange, PolishGit, PolishHarness } from '../src/polish.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import type { CheckResult, GeneratedFile } from '../src/types.ts';
import { upgrade } from '../src/upgrade.ts';
import type {
  UpgradeOptions,
  UpgradePolish,
  UpgradeRecord,
  UpgradeStages,
} from '../src/upgrade.ts';
import { fakeWorld } from './support/fake-ports.ts';
import type { ExecCall, FakeWorld } from './support/fake-ports.ts';
import {
  OXFMT_WRAPPER,
  REAL_OXFMT_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const OK: ExecResult = { code: 0, stdout: '', stderr: '' };
const BOOM: ExecResult = { code: 2, stdout: '', stderr: 'boom\n' };

function withFindings(count: number): CheckResult {
  return {
    findings: Array.from({ length: count }, (_, i) => ({
      rule: 'CK-01',
      file: 'src/index.ts',
      line: i + 1,
      message: 'left',
    })),
    warnings: [],
    clean: count === 0,
    progress: { files: 1, filesWithEffect: count },
    exitCode: count === 0 ? 0 : 1,
  };
}

function codemodResult(changedFiles: readonly string[]): CodemodResult {
  return { passes: 1, changedFiles, residual: [], maxPassesReached: false, errors: [] };
}

function repairResult(): Awaited<ReturnType<UpgradeStages['repair']>> {
  return { rounds: 0, changedFiles: [], remaining: [], unknownFailureSites: [], exitCode: 0 };
}

type Applied = Awaited<ReturnType<UpgradeStages['applyDependencies']>>;

const INSTALLED: Applied = { changes: [], installCode: undefined, installOutput: '', exitCode: 0 };
const INSTALL_FAILED: Applied = {
  changes: [],
  installCode: 1,
  installOutput: 'registry down',
  exitCode: ExitCode.INTERNAL,
};

/** What the fake stages report; nothing is written by them. */
interface StageChoices {
  readonly codemodChanged: readonly string[];
  readonly generated: readonly GeneratedFile[];
  readonly install: Applied;
}

/** Fake stages; `check` reads the findings left from `state` and logs `check`. */
function fakeStages(
  log: string[],
  state: { findings: number },
  choices: StageChoices,
): Partial<UpgradeStages> {
  return {
    codemod: () => Promise.resolve(codemodResult(choices.codemodChanged)),
    compose: () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    generate: () => Promise.resolve(choices.generated),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: () => Promise.resolve(choices.install),
    repair: () => Promise.resolve(repairResult()),
    check: () => {
      log.push('check');
      return Promise.resolve(withFindings(state.findings));
    },
  };
}

/** One scripted polish round: the file the harness edits and the findings left after it. */
interface RoundScript {
  readonly file: string;
  readonly findingsAfter: number;
}

/** A harness that follows `script` round by round and a git that commits and discards in memory. */
function scriptedPolish(
  log: string[],
  state: { findings: number },
  script: readonly RoundScript[],
): UpgradePolish {
  let pending: readonly FileChange[] = [];
  const harness: PolishHarness = {
    name: 'codex',
    promptFile: 'p.md',
    promptHash: 'h',
    version: () => Promise.resolve('1'),
    fix: ({ round }) => {
      log.push('fix');
      const step = script[round - 1];
      if (step === undefined) return Promise.reject(new Error(`no round ${String(round)}`));
      pending = [{ file: step.file, before: 'a', after: 'b' }];
      state.findings = step.findingsAfter;
      return Promise.resolve();
    },
  };
  const git: PolishGit = {
    head: () => Promise.resolve('abc1234'),
    changes: () => Promise.resolve(pending),
    commit: () => {
      pending = [];
      return Promise.resolve('sha');
    },
    discard: () => {
      pending = [];
      return Promise.resolve();
    },
  };
  return { harness, git };
}

const CWD = '/work/app';
const BIN = `${CWD}/node_modules/.bin/`;

const FAKE_FILES: Readonly<Record<string, string>> = {
  [`${CWD}/package.json`]: JSON.stringify({ name: 'app', dependencies: { effect: '3.0.0' } }),
  [`${CWD}/pnpm-lock.yaml`]: 'lockfileVersion: 9\n',
  [`${CWD}/tsconfig.json`]: '{}',
  [`${CWD}/src/index.ts`]: 'export const x = 1;\n',
  [`${CWD}/src/keep.ts`]: 'export const k = 1;\n',
  [`${CWD}/src/polished.ts`]: 'export const p = 1;\n',
  [`${CWD}/src/a.ts`]: 'export const a = 1;\n',
  [`${CWD}/src/b.ts`]: 'export const b = 1;\n',
  [`${CWD}/src/c.ts`]: 'export const c = 1;\n',
  [`${CWD}/src/d.ts`]: 'export const d = 1;\n',
  [`${CWD}/src/e.ts`]: 'export const e = 1;\n',
  [`${CWD}/src/f.ts`]: 'export const f = 1;\n',
  [`${CWD}/src/migrated/log.ts`]: 'export const l = 1;\n',
};

const POLISH_CHOICES: StageChoices = {
  codemodChanged: ['src/index.ts'],
  generated: [],
  install: INSTALLED,
};

const FAILING_CHOICES: StageChoices = {
  codemodChanged: ['src/index.ts'],
  generated: [{ module: 'src/migrated/log.ts', path: 'src/migrated/log.ts', status: 'written' }],
  install: INSTALL_FAILED,
};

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

const RECORD = `${CWD}/be-migration/upgrade.json`;

/** A fake world whose `bins` exist in node_modules/.bin; formatter processes log `format` and answer `answer`. */
function formatterWorld(
  log: string[],
  bins: readonly string[],
  answer: ExecResult = OK,
): FakeWorld {
  const files: Record<string, string> = { ...FAKE_FILES };
  for (const bin of bins) files[`${BIN}${bin}`] = '';
  return fakeWorld({
    files,
    exec: (call) => {
      if (!call.command.startsWith(BIN)) return OK;
      log.push('format');
      return answer;
    },
  });
}

function formatterCalls(w: FakeWorld): readonly ExecCall[] {
  return w.execCalls.filter((call) => call.command.startsWith(BIN));
}

function formattedArgs(w: FakeWorld): readonly (readonly string[])[] {
  return formatterCalls(w).map((call) => call.args.toSorted());
}

function record(w: FakeWorld): UpgradeRecord {
  const text = w.files.get(RECORD);
  if (text === undefined) throw new Error('no upgrade.json written');
  return JSON.parse(text) as UpgradeRecord;
}

function isPlainJson(text: string | undefined): boolean {
  if (text === undefined) return false;
  return text === `${JSON.stringify(JSON.parse(text), null, 2)}\n`;
}

const inSrc = (file: string): string => `${CWD}/${file}`;

const MIXED_SCRIPT: readonly RoundScript[] = [
  { file: 'src/a.ts', findingsAfter: 2 },
  { file: 'src/b.ts', findingsAfter: 2 },
  { file: 'src/c.ts', findingsAfter: 1 },
  { file: 'src/d.ts', findingsAfter: 1 },
  { file: 'src/e.ts', findingsAfter: 1 },
  { file: 'src/f.ts', findingsAfter: 1 },
];
const KEPT_FILES = [inSrc('src/a.ts'), inSrc('src/c.ts')];
const DISCARDED_FILES = ['src/b.ts', 'src/d.ts', 'src/e.ts', 'src/f.ts'].map(inSrc);
const NO_EARLIER_CHANGE: StageChoices = { ...POLISH_CHOICES, codemodChanged: [] };

function sourceCalls(w: FakeWorld): readonly (readonly string[])[] {
  return formattedArgs(w).filter((args) => args.some((arg) => arg.startsWith(inSrc('src/'))));
}

describe('[upgrade-format-polish] polish rounds with fake ports', () => {
  it('[upgrade-format-polish] formats the kept round files after the loop and before the next check', async () => {
    const log: string[] = [];
    const state = { findings: 3 };
    const w = formatterWorld(log, ['oxfmt']);
    const polish = scriptedPolish(log, state, [{ file: 'src/polished.ts', findingsAfter: 0 }]);
    const code = await upgrade(
      { ...FAKE_BASE, stages: fakeStages(log, state, POLISH_CHOICES), polish },
      w.ports,
    );
    expect(code).toBe(ExitCode.OK);
    expect(formattedArgs(w)).toContainEqual([inSrc('src/polished.ts')]);
    expect(log.slice(log.lastIndexOf('fix'), log.lastIndexOf('fix') + 4)).toEqual([
      'fix',
      'check',
      'format',
      'check',
    ]);
    expect(formattedArgs(w)[1]).toEqual([inSrc('src/polished.ts')]);
    expect(formattedArgs(w).flat()).not.toContain(inSrc('src/keep.ts'));
  });

  it('[PL-09] [DL-96] [upgrade-format-polish] does not format the files of a discarded round', async () => {
    const log: string[] = [];
    const state = { findings: 3 };
    const w = formatterWorld(log, ['oxfmt']);
    const polish = scriptedPolish(log, state, MIXED_SCRIPT);
    const code = await upgrade(
      { ...FAKE_BASE, stages: fakeStages(log, state, NO_EARLIER_CHANGE), polish },
      w.ports,
    );
    expect(log.filter((entry) => entry === 'fix')).toHaveLength(MIXED_SCRIPT.length);
    expect(code).toBe(ExitCode.FINDINGS);
    expect(sourceCalls(w)).toEqual([KEPT_FILES]);
    for (const file of DISCARDED_FILES) expect(formattedArgs(w).flat()).not.toContain(file);
  });

  it('[PL-09] [DL-96] [upgrade-format-polish] a failed check after the loop formats no file of a discarded round', async () => {
    const log: string[] = [];
    const state = { findings: 3 };
    const w = formatterWorld(log, ['oxfmt']);
    const polish = scriptedPolish(log, state, MIXED_SCRIPT);
    const check: UpgradeStages['check'] = () => {
      log.push('check');
      return log.includes('format')
        ? Promise.reject(new Error('boom'))
        : Promise.resolve(withFindings(state.findings));
    };
    const stages = { ...fakeStages(log, state, NO_EARLIER_CHANGE), check };
    const code = await upgrade({ ...FAKE_BASE, stages, polish }, w.ports);
    expect(code).toBe(ExitCode.INTERNAL);
    const calls = formattedArgs(w);
    expect(calls).toHaveLength(3);
    expect(calls[0]).toEqual(KEPT_FILES);
    expect(calls[1]).toEqual(KEPT_FILES);
    expect(calls[2]).toEqual([RECORD]);
    for (const file of DISCARDED_FILES) expect(calls.flat()).not.toContain(file);
  });

  it('[upgrade-format-polish] notes a failing formatter after the loop and keeps the exit code', async () => {
    const log: string[] = [];
    const state = { findings: 3 };
    const w = formatterWorld(log, ['oxfmt'], BOOM);
    const polish = scriptedPolish(log, state, [{ file: 'src/polished.ts', findingsAfter: 0 }]);
    const choices: StageChoices = { ...POLISH_CHOICES, codemodChanged: [] };
    const code = await upgrade(
      { ...FAKE_BASE, stages: fakeStages(log, state, choices), polish },
      w.ports,
    );
    expect(code).toBe(ExitCode.OK);
    expect(formattedArgs(w)[0]).toEqual([inSrc('src/polished.ts')]);
    const notes = record(w).notes.join('\n');
    expect(notes).toContain('oxfmt');
    expect(notes).toContain('boom');
  });
});

describe('[upgrade-format-failrun] a failed run with fake ports', () => {
  it('[upgrade-format-failrun] formats the written files, then upgrade.json after it was written', async () => {
    const log: string[] = [];
    const w = formatterWorld(log, ['oxfmt']);
    const code = await upgrade(
      { ...FAKE_BASE, stages: fakeStages(log, { findings: 0 }, FAILING_CHOICES) },
      w.ports,
    );
    expect(code).toBe(ExitCode.INTERNAL);
    const args = formattedArgs(w);
    expect(args).toContainEqual([inSrc('src/index.ts'), inSrc('src/migrated/log.ts')]);
    expect(args.at(-1)).toEqual([RECORD]);
    expect(w.writes.lastIndexOf(RECORD)).toBeGreaterThanOrEqual(0);
    expect(args.flat()).not.toContain(inSrc('src/keep.ts'));
  });

  it('[upgrade-format-failrun] keeps the exit code and notes a failing formatter', async () => {
    const log: string[] = [];
    const w = formatterWorld(log, ['oxfmt'], BOOM);
    const choices: StageChoices = { ...FAILING_CHOICES, generated: [] };
    const code = await upgrade(
      { ...FAKE_BASE, stages: fakeStages(log, { findings: 0 }, choices) },
      w.ports,
    );
    expect(code).toBe(ExitCode.INTERNAL);
    const notes = record(w).notes.join('\n');
    expect(notes).toContain('install failed');
    expect(notes).toContain('oxfmt');
    expect(notes).toContain('boom');
  });

  it('[upgrade-format-failrun] starts no formatter and keeps the plain record without a formatter', async () => {
    const log: string[] = [];
    const w = formatterWorld(log, []);
    const code = await upgrade(
      { ...FAKE_BASE, stages: fakeStages(log, { findings: 0 }, FAILING_CHOICES) },
      w.ports,
    );
    expect(code).toBe(ExitCode.INTERNAL);
    expect(formatterCalls(w)).toEqual([]);
    expect(isPlainJson(w.files.get(RECORD))).toBe(true);
  });
});

const OXFMT_CONFIG = `${JSON.stringify(
  { printWidth: 100, singleQuote: true, ignorePatterns: ['pnpm-lock.yaml'] },
  null,
  2,
)}\n`;

const MIGRATED =
  "import { consoleLogger } from './migrated/log.ts';\n\nexport const log = consoleLogger();\n";

/** What the polish harness writes: one line far wider than the print width. */
const POLISHED =
  "export type Polished = { readonly first: 'a'; readonly second: 'b'; readonly third: 'c'; readonly fourth: 'd'; readonly fifth: 'e' };\n";

async function oxfmtProject(): Promise<string> {
  const dir = await makeProject({
    'package.json': JSON.stringify({ name: 'sample', dependencies: { effect: '3.0.0' } }),
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    '.oxfmtrc.json': OXFMT_CONFIG,
    'src/index.ts': "import { Effect } from 'effect';\n\nexport const x = Effect.succeed(1);\n",
    'node_modules/.bin/oxfmt': OXFMT_WRAPPER,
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

/** A codemod that migrates src/index.ts once; generate stays the real one. */
function realStages(dir: string, ports: Ports, install: Applied): Partial<UpgradeStages> {
  const index = join(dir, 'src', 'index.ts');
  const polished = join(dir, 'src', 'polished.ts');
  return {
    codemod: async () => {
      const text = await ports.fs.readText(index);
      if (!text.includes("from 'effect'")) return codemodResult([]);
      await ports.fs.writeText(index, MIGRATED);
      return codemodResult(['src/index.ts']);
    },
    compose: () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
    planDependencies: () => ({ packageJsonPath: 'package.json', changes: [], install: false }),
    applyDependencies: () => Promise.resolve(install),
    repair: () => Promise.resolve(repairResult()),
    check: async () => withFindings((await ports.fs.exists(polished)) ? 0 : 1),
  };
}

/** A harness that writes src/polished.ts in round 1, and a git that only remembers it. */
function realPolish(dir: string): UpgradePolish {
  let pending: readonly FileChange[] = [];
  const harness: PolishHarness = {
    name: 'codex',
    promptFile: 'p.md',
    promptHash: 'h',
    version: () => Promise.resolve('1'),
    fix: async () => {
      await writeFile(join(dir, 'src', 'polished.ts'), POLISHED);
      pending = [{ file: 'src/polished.ts', after: POLISHED }];
    },
  };
  const git: PolishGit = {
    head: () => Promise.resolve('abc1234'),
    changes: () => Promise.resolve(pending),
    commit: () => {
      pending = [];
      return Promise.resolve('sha');
    },
    discard: () => Promise.resolve(),
  };
  return { harness, git };
}

function polishOptions(dir: string, ports: Ports): UpgradeOptions {
  return {
    ...FAKE_BASE,
    cwd: dir,
    stages: realStages(dir, ports, INSTALLED),
    polish: realPolish(dir),
  };
}

function failingOptions(dir: string, ports: Ports): UpgradeOptions {
  return { ...FAKE_BASE, cwd: dir, stages: realStages(dir, ports, INSTALL_FAILED) };
}

async function expectFormatCheckPasses(dir: string): Promise<void> {
  const checked = await formatCheck(dir);
  expect(`${checked.stdout}${checked.stderr}`).not.toMatch(/src\/|be-migration\//);
  expect(checked.code).toBe(0);
}

describe('[upgrade-format-polish] with the real oxfmt', () => {
  it(
    '[upgrade-format-polish] the format check passes after a polish round',
    async () => {
      const dir = await oxfmtProject();
      expect((await formatCheck(dir)).code).toBe(0);
      const ports = projectPorts();
      expect(await upgrade(polishOptions(dir, ports), ports)).toBe(ExitCode.OK);
      expect(await readFileText(dir, 'src/polished.ts')).toContain('Polished');
      await expectFormatCheckPasses(dir);
    },
    REAL_OXFMT_TEST_TIMEOUT_MS,
  );

  it(
    '[upgrade-format-polish] a second upgrade after a polish run changes nothing',
    async () => {
      const dir = await oxfmtProject();
      const ports = projectPorts();
      await upgrade(polishOptions(dir, ports), ports);
      const first = await sourceTree(dir);
      expect(await upgrade(polishOptions(dir, ports), ports)).toBe(ExitCode.OK);
      expect(await sourceTree(dir)).toEqual(first);
      await expectFormatCheckPasses(dir);
    },
    REAL_OXFMT_TEST_TIMEOUT_MS,
  );
});

describe('[upgrade-format-failrun] with the real oxfmt', () => {
  it(
    '[upgrade-format-failrun] the format check passes after a failed run',
    async () => {
      const dir = await oxfmtProject();
      expect((await formatCheck(dir)).code).toBe(0);
      const ports = projectPorts();
      expect(await upgrade(failingOptions(dir, ports), ports)).toBe(ExitCode.INTERNAL);
      expect(await readFileText(dir, 'src/migrated/log.ts')).toContain('consoleLogger');
      await expectFormatCheckPasses(dir);
    },
    REAL_OXFMT_TEST_TIMEOUT_MS,
  );

  it(
    '[upgrade-format-failrun] a second failed run changes nothing',
    async () => {
      const dir = await oxfmtProject();
      const ports = projectPorts();
      await upgrade(failingOptions(dir, ports), ports);
      const first = await sourceTree(dir);
      expect(await upgrade(failingOptions(dir, ports), ports)).toBe(ExitCode.INTERNAL);
      expect(await sourceTree(dir)).toEqual(first);
      await expectFormatCheckPasses(dir);
    },
    REAL_OXFMT_TEST_TIMEOUT_MS,
  );
});
