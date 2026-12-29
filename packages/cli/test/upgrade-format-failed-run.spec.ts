import { afterAll, describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import type { Ports } from '../src/ports.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeOptions } from '../src/upgrade.ts';
import { REAL_OXFMT_TEST_TIMEOUT_MS, cleanupProjects, readFileText } from './support/project.ts';
import {
  BOOM,
  FAKE_BASE,
  INSTALL_FAILED,
  RECORD,
  expectFormatCheckPasses,
  fakeStages,
  formatCheck,
  formattedArgs,
  formatterCalls,
  formatterWorld,
  inSrc,
  oxfmtProject,
  projectPorts,
  realStages,
  record,
  sourceTree,
} from './support/upgrade-format.ts';
import type { StageChoices } from './support/upgrade-format.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const FAILING_CHOICES: StageChoices = {
  codemodChanged: ['src/index.ts'],
  generated: [
    { module: 'src/migrated/log.ts', path: 'src/migrated/log.ts', status: 'written' },
    { module: 'airlocks/policies.ts', path: 'src/policies.ts', status: 'written' },
  ],
  install: INSTALL_FAILED,
};

function isPlainJSON(text: string | undefined): boolean {
  if (text === undefined) return false;
  return text === `${JSON.stringify(JSON.parse(text), null, 2)}\n`;
}

describe('[upgrade-format-failrun] a failed run with fake ports', () => {
  it('[upgrade-format-failrun] [regression] formats the written files, then upgrade.json after it was written', async () => {
    const log: string[] = [];
    const w = formatterWorld(log, ['oxfmt']);
    w.files.set(inSrc('src/policies.ts'), 'export const network = {} as const;\n');
    const code = await valueOfOp(
      upgrade({ ...FAKE_BASE, stages: fakeStages(log, { findings: 0 }, FAILING_CHOICES) }, w.ports),
    );
    expect(code).toBe(ExitCode.INTERNAL);
    const args = formattedArgs(w);
    expect(args).toContainEqual([
      inSrc('src/index.ts'),
      inSrc('src/migrated/log.ts'),
      inSrc('src/policies.ts'),
    ]);
    expect(args.at(-1)).toStrictEqual([RECORD]);
    expect(w.writes.lastIndexOf(RECORD)).toBeGreaterThanOrEqual(0);
    expect(args.flat()).not.toContain(inSrc('src/keep.ts'));
  });

  it('[upgrade-format-failrun] keeps the exit code and notes a failing formatter', async () => {
    const log: string[] = [];
    const w = formatterWorld(log, ['oxfmt'], BOOM);
    const choices: StageChoices = { ...FAILING_CHOICES, generated: [] };
    const code = await valueOfOp(
      upgrade({ ...FAKE_BASE, stages: fakeStages(log, { findings: 0 }, choices) }, w.ports),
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
    const code = await valueOfOp(
      upgrade({ ...FAKE_BASE, stages: fakeStages(log, { findings: 0 }, FAILING_CHOICES) }, w.ports),
    );
    expect(code).toBe(ExitCode.INTERNAL);
    expect(formatterCalls(w)).toStrictEqual([]);
    expect(isPlainJSON(w.files.get(RECORD))).toBe(true);
  });
});

function failingOptions(dir: string, ports: Ports): UpgradeOptions {
  return { ...FAKE_BASE, cwd: dir, stages: realStages(dir, ports, INSTALL_FAILED) };
}

describe('[upgrade-format-failrun] with the real oxfmt', () => {
  it(
    '[upgrade-format-failrun] the format check passes after a failed run',
    async () => {
      const dir = await oxfmtProject();
      expect((await formatCheck(dir)).code).toBe(0);
      const ports = projectPorts();
      expect(await valueOfOp(upgrade(failingOptions(dir, ports), ports))).toBe(ExitCode.INTERNAL);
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
      await valueOfOp(upgrade(failingOptions(dir, ports), ports));
      const first = await sourceTree(dir);
      expect(await valueOfOp(upgrade(failingOptions(dir, ports), ports))).toBe(ExitCode.INTERNAL);
      expect(await sourceTree(dir)).toStrictEqual(first);
      await expectFormatCheckPasses(dir);
    },
    REAL_OXFMT_TEST_TIMEOUT_MS,
  );
});
