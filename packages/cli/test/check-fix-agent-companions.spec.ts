import { describe, expect, it } from '@rstest/core';
import {
  AIRLOCK_RULE,
  companionLine,
  companionsOf,
  neededBy,
} from '../src/check/fix-agent-companions.ts';
import type { CheckFinding, ProjectInfo } from '../src/types.ts';
import { fakeWorld } from './support/fake-ports.ts';

const ROOT = '/repo';
const SPEC_CONFIG = 'tsconfig.spec.json';
const HELPER = 'packages/kernel/test/support/classifying-airlock.ts';

const PROJECT: ProjectInfo = {
  cwd: ROOT,
  tsconfig: 'tsconfig.json',
  packageJson: {},
  bundlerEntries: [],
  importStyle: 'packages',
  extension: '.ts',
};

const finding = (rule: string, file = 'test/a.spec.ts'): CheckFinding => ({
  rule,
  file,
  line: 3,
  message: 'finding',
});

const AIRLOCK_FINDING = finding(AIRLOCK_RULE);

const OTHER_FINDING = finding('@better-effect/no-effect-imports');

const GIT_FOLDER_ENTRY = [`${ROOT}/.git/HEAD`, 'ref: refs/heads/main'] as const;

const GIT_FILE_ENTRY = [`${ROOT}/.git`, 'gitdir: /elsewhere/.git/worktrees/linked'] as const;

const worldWith = (gitEntry: readonly [string, string], names: readonly string[]) =>
  fakeWorld({
    files: Object.fromEntries([
      gitEntry,
      ...names.map((name) => [`${ROOT}/${name}`, '{}'] as const),
    ]),
  });

const world = (...names: readonly string[]) => worldWith(GIT_FOLDER_ENTRY, names);

describe('the companion files of a rule', () => {
  it('[AGC-01] an airlock finding returns the project config and the kernel helper when both exist', async () => {
    const { ports } = world(SPEC_CONFIG, HELPER);
    expect(await companionsOf([AIRLOCK_FINDING], PROJECT, ports)).toStrictEqual([
      HELPER,
      SPEC_CONFIG,
    ]);
  });

  it('[AGC-01] a repository root whose .git entry is a file of a linked worktree still finds the kernel helper', async () => {
    const { ports } = worldWith(GIT_FILE_ENTRY, [SPEC_CONFIG, HELPER]);
    expect(await companionsOf([AIRLOCK_FINDING], PROJECT, ports)).toStrictEqual([
      HELPER,
      SPEC_CONFIG,
    ]);
  });

  it('[AGC-01] the same companion for two findings of one rule is returned once', async () => {
    const { ports } = world(SPEC_CONFIG, HELPER);
    const findings = [AIRLOCK_FINDING, finding(AIRLOCK_RULE, 'test/b.spec.ts')];
    expect(await companionsOf(findings, PROJECT, ports)).toStrictEqual([HELPER, SPEC_CONFIG]);
  });

  it('[AGC-02] a finding of another rule returns no companion', async () => {
    const { ports } = world(SPEC_CONFIG, HELPER);
    expect(await companionsOf([OTHER_FINDING], PROJECT, ports)).toStrictEqual([]);
  });

  it('[AGC-02] no findings return no companion', async () => {
    const { ports } = world(SPEC_CONFIG, HELPER);
    expect(await companionsOf([], PROJECT, ports)).toStrictEqual([]);
  });

  it('[AGC-03] a missing project config leaves only the kernel helper', async () => {
    const { ports } = world(HELPER);
    expect(await companionsOf([AIRLOCK_FINDING], PROJECT, ports)).toStrictEqual([HELPER]);
  });

  it('[AGC-03] a project with neither file returns no companion', async () => {
    const { ports } = world();
    expect(await companionsOf([AIRLOCK_FINDING], PROJECT, ports)).toStrictEqual([]);
  });

  it('[AGC-04] a companion path names the rule that needs it', () => {
    for (const path of [SPEC_CONFIG, HELPER]) {
      expect(neededBy(path, [AIRLOCK_FINDING])).toBe(AIRLOCK_RULE);
    }
  });

  it('[AGC-04] a file that no rule maps names no rule', () => {
    expect(neededBy('src/other.ts', [AIRLOCK_FINDING])).toBeUndefined();
  });

  it('[AGC-04] a companion path of a rule with no finding names no rule', () => {
    expect(neededBy(SPEC_CONFIG, [OTHER_FINDING])).toBeUndefined();
    expect(neededBy(SPEC_CONFIG, [])).toBeUndefined();
  });

  it('[AGC-05] the line prints the sorted paths', () => {
    expect(companionLine([SPEC_CONFIG, HELPER])).toBe(
      `check --fix: this batch may also change: ${HELPER}, ${SPEC_CONFIG}`,
    );
  });

  it('[AGC-05] the line for one path has no separator', () => {
    expect(companionLine([SPEC_CONFIG])).toBe(
      `check --fix: this batch may also change: ${SPEC_CONFIG}`,
    );
  });
});
