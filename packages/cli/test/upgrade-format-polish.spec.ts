import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import type { FileChange, PolishGit, PolishHarness } from '../src/polish.ts';
import type { Ports } from '../src/ports.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions, UpgradePolish, UpgradeStages } from '../src/upgrade.ts';
import { REAL_OXFMT_TEST_TIMEOUT_MS, cleanupProjects, readFileText } from './support/project.ts';
import {
  BOOM,
  FAKE_BASE,
  INSTALLED,
  RECORD,
  expectFormatCheckPasses,
  fakeStages,
  formatCheck,
  formattedArgs,
  formatterWorld,
  inSrc,
  oxfmtProject,
  projectPorts,
  realStages,
  record,
  sourceTree,
  withFindings,
} from './support/upgrade-format.ts';
import type { StageChoices } from './support/upgrade-format.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

interface RoundScript {
  readonly file: string;
  readonly findingsAfter: number;
}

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
    version: async () => Promise.resolve('1'),
    fix: async ({ round }) => {
      log.push('fix');
      const step = script[round - 1];
      if (step === undefined) return Promise.reject(new Error(`no round ${String(round)}`));
      pending = [{ file: step.file, before: 'a', after: 'b' }];
      state.findings = step.findingsAfter;
      return Promise.resolve();
    },
  };
  const git: PolishGit = {
    head: async () => Promise.resolve('abc1234'),
    changes: async () => Promise.resolve(pending),
    commit: async () => {
      pending = [];
      return Promise.resolve('sha');
    },
    discard: async () => {
      pending = [];
      return Promise.resolve();
    },
  };
  return { harness, git };
}

const POLISH_CHOICES: StageChoices = {
  codemodChanged: ['src/index.ts'],
  generated: [],
  install: INSTALLED,
};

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
  it('[upgrade-format-polish] [regression] formats the kept round files after the loop and before the next check', async () => {
    const log: string[] = [];
    const state = { findings: 3 };
    const w = formatterWorld(log, ['oxfmt']);
    w.files.set(inSrc('src/policies.ts'), 'export const network = {} as const;\n');
    const polish = scriptedPolish(log, state, [{ file: 'src/polished.ts', findingsAfter: 0 }]);
    const code = await valueOfOp(
      upgrade({ ...FAKE_BASE, stages: fakeStages(log, state, POLISH_CHOICES), polish }, w.ports),
    );
    expect(code).toBe(ExitCode.OK);
    expect(formattedArgs(w)).toContainEqual([inSrc('src/polished.ts')]);
    expect(log.slice(log.lastIndexOf('fix'), log.lastIndexOf('fix') + 4)).toStrictEqual([
      'fix',
      'check',
      'format',
      'check',
    ]);
    expect(formattedArgs(w)[1]).toStrictEqual([inSrc('src/polished.ts')]);
    expect(formattedArgs(w).flat()).not.toContain(inSrc('src/keep.ts'));
  });

  it('[PL-09] [DL-96] [upgrade-format-polish] [regression] does not format the files of a discarded round', async () => {
    const log: string[] = [];
    const state = { findings: 3 };
    const w = formatterWorld(log, ['oxfmt']);
    w.files.set(inSrc('src/policies.ts'), 'export const network = {} as const;\n');
    const polish = scriptedPolish(log, state, MIXED_SCRIPT);
    const code = await valueOfOp(
      upgrade({ ...FAKE_BASE, stages: fakeStages(log, state, NO_EARLIER_CHANGE), polish }, w.ports),
    );
    expect(log.filter((entry) => entry === 'fix')).toHaveLength(MIXED_SCRIPT.length);
    expect(code).toBe(ExitCode.FINDINGS);
    expect(sourceCalls(w)).toStrictEqual([KEPT_FILES]);
    for (const file of DISCARDED_FILES) expect(formattedArgs(w).flat()).not.toContain(file);
  });

  it('[PL-09] [DL-96] [upgrade-format-polish] [regression] a failed check after the loop formats no file of a discarded round', async () => {
    const log: string[] = [];
    const state = { findings: 3 };
    const w = formatterWorld(log, ['oxfmt']);
    w.files.set(inSrc('src/policies.ts'), 'export const network = {} as const;\n');
    const polish = scriptedPolish(log, state, MIXED_SCRIPT);
    const check: UpgradeStages['check'] = async () => {
      log.push('check');
      return log.includes('format')
        ? Promise.reject(new Error('boom'))
        : Promise.resolve(withFindings(state.findings));
    };
    const stages = { ...fakeStages(log, state, NO_EARLIER_CHANGE), check };
    const code = await valueOfOp(upgrade({ ...FAKE_BASE, stages, polish }, w.ports));
    expect(code).toBe(ExitCode.INTERNAL);
    const calls = formattedArgs(w);
    expect(calls).toHaveLength(3);
    expect(calls[0]).toStrictEqual(KEPT_FILES);
    expect(calls[1]).toStrictEqual(KEPT_FILES);
    expect(calls[2]).toStrictEqual([RECORD]);
    for (const file of DISCARDED_FILES) expect(calls.flat()).not.toContain(file);
  });

  it('[upgrade-format-polish] [regression] notes a failing formatter after the loop and keeps the exit code', async () => {
    const log: string[] = [];
    const state = { findings: 3 };
    const w = formatterWorld(log, ['oxfmt'], BOOM);
    w.files.set(inSrc('src/policies.ts'), 'export const network = {} as const;\n');
    const polish = scriptedPolish(log, state, [{ file: 'src/polished.ts', findingsAfter: 0 }]);
    const choices: StageChoices = { ...POLISH_CHOICES, codemodChanged: [] };
    const code = await valueOfOp(
      upgrade({ ...FAKE_BASE, stages: fakeStages(log, state, choices), polish }, w.ports),
    );
    expect(code).toBe(ExitCode.OK);
    expect(formattedArgs(w)[0]).toStrictEqual([inSrc('src/polished.ts')]);
    const notes = record(w).notes.join('\n');
    expect(notes).toContain('oxfmt');
    expect(notes).toContain('boom');
  });
});

const POLISHED =
  "export type Polished = { readonly first: 'a'; readonly second: 'b'; readonly third: 'c'; readonly fourth: 'd'; readonly fifth: 'e' };\n";

function realPolish(dir: string): UpgradePolish {
  let pending: readonly FileChange[] = [];
  const harness: PolishHarness = {
    name: 'codex',
    promptFile: 'p.md',
    promptHash: 'h',
    version: async () => Promise.resolve('1'),
    fix: async () => {
      await writeFile(join(dir, 'src', 'polished.ts'), POLISHED);
      pending = [{ file: 'src/polished.ts', after: POLISHED }];
    },
  };
  const git: PolishGit = {
    head: async () => Promise.resolve('abc1234'),
    changes: async () => Promise.resolve(pending),
    commit: async () => {
      pending = [];
      return Promise.resolve('sha');
    },
    discard: async () => Promise.resolve(),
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

describe('[upgrade-format-polish] with the real oxfmt', () => {
  it(
    '[upgrade-format-polish] the format check passes after a polish round',
    async () => {
      const dir = await oxfmtProject();
      expect((await formatCheck(dir)).code).toBe(0);
      const ports = projectPorts();
      expect(await valueOfOp(upgrade(polishOptions(dir, ports), ports))).toBe(ExitCode.OK);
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
      await valueOfOp(upgrade(polishOptions(dir, ports), ports));
      const first = await sourceTree(dir);
      expect(await valueOfOp(upgrade(polishOptions(dir, ports), ports))).toBe(ExitCode.OK);
      expect(await sourceTree(dir)).toStrictEqual(first);
      await expectFormatCheckPasses(dir);
    },
    REAL_OXFMT_TEST_TIMEOUT_MS,
  );
});
