import { describe, expect, it } from '@rstest/core';
import { version } from 'node:process';
import type { CodemodResult } from '../src/codemod.ts';
import { ExitCode } from '../src/exit-codes.ts';
import type { Ports } from '../src/ports.ts';
import { upgrade } from '../src/upgrade.ts';
import type { UpgradeStages } from '../src/upgrade.ts';
import {
  FAKE_BASE,
  INSTALLED,
  INSTALL_FAILED,
  RECORD,
  fakeStages,
  formatterWorld,
  record,
} from './support/upgrade-format.ts';
import type { StageChoices } from './support/upgrade-format.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';

const CHOICES: StageChoices = {
  codemodChanged: ['src/index.ts'],
  generated: [],
  install: INSTALLED,
};

const SEMANTICS_NOTE =
  'semantics: timeout=wait-for-cleanup, airlockTransient=preserve (recorded; the migrate rules take no option yet)';
const RESTORE_NOTE =
  'Source files were rewritten and kept. To return to the original tree run `git restore .` and `git clean -fd` (or `git checkout .`).';
const THROUGH_DEPS = ['preflight', 'codemod', 'compose', 'generate', 'deps'];
const QUIET_STAGE = 'init';

const quietInit = async () =>
  Promise.resolve({ detections: [], airlocks: [], changedFiles: [], lines: [] });

function codemodWithError(): CodemodResult {
  return {
    passes: 1,
    changedFiles: ['src/index.ts'],
    residual: [],
    maxPassesReached: false,
    errors: [{ file: 'src/index.ts', message: 'disk full' }],
  };
}

function repairWithTypeError(): Awaited<ReturnType<UpgradeStages['repair']>> {
  return {
    rounds: 0,
    changedFiles: [],
    remaining: [{ file: 'src/index.ts', line: 1, column: 1, code: 2322, message: 'left' }],
    unknownFailureSites: [],
    exitCode: ExitCode.TYPE_ERRORS,
  };
}

function stagesWith(overrides: Partial<UpgradeStages>, choices: StageChoices = CHOICES) {
  return { ...fakeStages([], { findings: 0 }, choices), init: quietInit, ...overrides };
}

function storedStages(w: FakeWorld): readonly unknown[] {
  const parsed: unknown = JSON.parse(String(w.files.get(RECORD)));
  if (typeof parsed !== 'object' || parsed === null || !('stages' in parsed)) {
    return ['upgrade.json has no stages'];
  }
  return Array.isArray(parsed.stages)
    ? parsed.stages.filter((stage) => stage !== QUIET_STAGE)
    : ['upgrade.json has no stages list'];
}

describe('upgrade failure record', () => {
  it('[UF-997-1] [regression] files the codemod cannot write end the run after the codemod stage', async () => {
    const w = formatterWorld([], []);
    const code = await valueOfOp(
      upgrade(
        {
          ...FAKE_BASE,
          stages: stagesWith({ codemod: async () => Promise.resolve(codemodWithError()) }),
        },
        w.ports,
      ),
    );
    const written = record(w);
    expect(code).toBe(ExitCode.INTERNAL);
    expect(storedStages(w)).toStrictEqual(['preflight', 'codemod']);
    expect(written.notes).toStrictEqual([
      SEMANTICS_NOTE,
      'codemod could not write: src/index.ts (disk full)',
      RESTORE_NOTE,
    ]);
    expect(written.filesRewritten).toBe(true);
  });

  it('[UF-997-2] [regression] a failed install ends the run after the deps stage', async () => {
    const w = formatterWorld([], []);
    const code = await valueOfOp(
      upgrade(
        { ...FAKE_BASE, stages: stagesWith({}, { ...CHOICES, install: INSTALL_FAILED }) },
        w.ports,
      ),
    );
    const written = record(w);
    expect(code).toBe(ExitCode.INTERNAL);
    expect(storedStages(w)).toStrictEqual(THROUGH_DEPS);
    expect(written.notes).toStrictEqual([
      SEMANTICS_NOTE,
      'install failed: registry down',
      RESTORE_NOTE,
    ]);
  });

  it('[UF-997-3] a stage that throws outranks the type errors that repair reported', async () => {
    const w = formatterWorld([], []);
    const stages = stagesWith({
      repair: async () => Promise.resolve(repairWithTypeError()),
      check: async () => Promise.reject(new Error('boom in check')),
    });
    const code = await valueOfOp(upgrade({ ...FAKE_BASE, stages }, w.ports));
    expect(code).toBe(ExitCode.INTERNAL);
    expect(storedStages(w)).toStrictEqual([...THROUGH_DEPS, 'lintConfig', 'repair', 'check']);
  });

  it('[UF-997-4] [regression] a stage that throws removes the before worktree once', async () => {
    const w = formatterWorld([], []);
    const stages = stagesWith({ repair: async () => Promise.reject(new Error('boom in repair')) });
    const code = await valueOfOp(upgrade({ ...FAKE_BASE, bench: true, stages }, w.ports));
    const removals = w.execCalls.filter(
      (call) => call.args.includes('worktree') && call.args.includes('remove'),
    );
    expect(code).toBe(ExitCode.INTERNAL);
    expect(storedStages(w).slice(0, 2)).toStrictEqual(['preflight', 'worktree']);
    expect(removals).toHaveLength(1);
  });

  it('[UF-997-5] [regression] a record that cannot be written keeps the exit code', async () => {
    const w = formatterWorld([], []);
    const ports: Ports = {
      ...w.ports,
      fs: {
        ...w.ports.fs,
        rename: async (from, to) =>
          to === RECORD ? Promise.reject(new Error('disk full')) : w.ports.fs.rename(from, to),
      },
    };
    const stages = stagesWith({ repair: async () => Promise.reject(new Error('boom in repair')) });
    const code = await valueOfOp(upgrade({ ...FAKE_BASE, stages }, ports));
    expect(code).toBe(ExitCode.INTERNAL);
    expect(w.files.has(RECORD)).toBe(false);
  });

  it('[UF-997-6] [regression] a run that fails inside preflight records the running Node version', async () => {
    const w = formatterWorld([], []);
    const { nodeVersion, ...withoutVersion } = FAKE_BASE;
    const stages = stagesWith({
      preflight: async () => Promise.reject(new Error('boom in preflight')),
    });
    const code = await valueOfOp(upgrade({ ...withoutVersion, stages }, w.ports));
    const written = record(w);
    expect(nodeVersion).toBeDefined();
    expect(code).toBe(ExitCode.INTERNAL);
    expect(storedStages(w)).toStrictEqual([]);
    expect(written.notes).toStrictEqual(['boom in preflight']);
    expect(written.filesRewritten).toBe(false);
    expect(written.node).toStrictEqual({ version, mismatch: false, allowed: false });
  });
});
