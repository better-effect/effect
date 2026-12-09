import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import { NAME_CLASS_EXEMPT } from '../src/catalogue/globs.ts';
import { rootBlocks } from '../src/repo/repo-configs.ts';
import { HOST_NAMES, REPO_ROOT, rulesFromBlocks } from './support/effective-rules.ts';

const KERNEL_FILE = 'packages/kernel/src/named-error.ts';
const RULE = '@better-effect/no-name-class-mismatch';
const STILL_EXEMPT = ['packages/cli/src/**', 'tools/scripts/**'];
const TEST_FILES = ['**/test/**', '**/*.spec.ts'];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const asList = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

const stringsOf = (value: unknown): readonly string[] =>
  asList(value).filter((entry) => typeof entry === 'string');

const readOxlintConfig = (): Readonly<Record<string, unknown>> => {
  const parsed: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, '.oxlintrc.json'), 'utf8'));
  return isRecord(parsed) ? parsed : {};
};

describe('[name-class-exempt][DL-368] the kernel base-class file is not exempt in config', () => {
  it('[NX-01] the exempt list names only the cli sources and tool scripts', () => {
    expect(NAME_CLASS_EXEMPT).toStrictEqual(STILL_EXEMPT);
  });

  it('[NX-02] the oxlint root config reports the rule on the kernel named-error file', () => {
    expect(rulesFromBlocks(rootBlocks('oxlint'), KERNEL_FILE)[RULE]).toBe('error');
  });

  it('[NX-03] [regression] a cli source and tool script still have the rule off', () => {
    const files = ['packages/cli/src/index.ts', 'tools/scripts/check-boundaries.ts'];
    const levels = files.map((file) => rulesFromBlocks(rootBlocks('oxlint'), file)[RULE]);
    expect(levels).toStrictEqual([undefined, undefined]);
  });

  it('[NX-04] the checked-in oxlint config has no override that names the kernel file', () => {
    const overrides = asList(readOxlintConfig()['overrides']);
    const named = overrides.some(
      (entry) => isRecord(entry) && stringsOf(entry['files']).includes(KERNEL_FILE),
    );
    expect(named).toBe(false);
  });

  it('[NX-05] the oxlint override that turns the rule off lists only cli and tool files', () => {
    const overrides = asList(readOxlintConfig()['overrides']);
    const override = overrides.find((entry) => {
      if (!isRecord(entry) || !isRecord(entry['rules'])) return false;
      return (
        entry['rules'][RULE] === 'off' &&
        JSON.stringify(stringsOf(entry['files'])) !== JSON.stringify(TEST_FILES)
      );
    });
    expect(isRecord(override) ? stringsOf(override['files']) : []).toStrictEqual(STILL_EXEMPT);
  });

  it('[NX-06] the catalogue row has no setting that lists the kernel file', () => {
    const row = CATALOGUE.find((candidate) => candidate.id === 'no-name-class-mismatch');
    const named = row?.internal.some((setting) => setting.files?.includes(KERNEL_FILE)) ?? false;
    expect(named).toBe(false);
  });

  it('[NX-07] [regression] the test files still have the rule off', () => {
    const files = ['packages/kernel/test/airlock.spec.ts', 'packages/lint/test/a.spec.ts'];
    const levels = files.map((file) => rulesFromBlocks(rootBlocks('oxlint'), file)[RULE]);
    expect(levels).toStrictEqual([undefined, undefined]);
  });

  it('[NX-08] [regression] another kernel source file still has the rule on', () => {
    expect(rulesFromBlocks(rootBlocks('oxlint'), 'packages/kernel/src/scope.ts')[RULE]).toBe(
      'error',
    );
  });

  it('[NX-09] no root config host turns the rule off for a block naming the kernel file', () => {
    const named = HOST_NAMES.flatMap((host) => rootBlocks(host)).some(
      (block) => block.rules[RULE] === 'off' && block.files?.includes(KERNEL_FILE) === true,
    );
    expect(named).toBe(false);
  });
});
