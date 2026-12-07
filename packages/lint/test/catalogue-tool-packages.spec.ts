import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../src/catalogue.ts';
import { BORROWED_ROWS } from '../src/catalogue/borrowed.ts';
import { GLOB_ORDER } from '../src/catalogue/globs.ts';
import type { InternalSetting, RuleRow } from '../src/repo/rule-blocks.ts';

const SRC_GLOB = 'packages/*/src/**/*.ts';
const TOOL_SRC_GLOB = 'packages/tools/*/src/**/*.ts';
const TOOL_AIRLOCKS = 'packages/tools/*/src/airlocks';
const KERNEL_DIR = 'packages/kernel';
const SCRIPT_AIRLOCKS = 'tools/scripts/airlocks';
const TOOL_PACKAGES = 'packages/tools/**';
const TOOLING_GLOBS: readonly string[] = ['packages/cli/**', 'packages/lint/**'];
const TOOL_PREFIX = 'packages/tools';
const OLD_SCRIPT = 'tools/scripts/release-version.ts';
const KEPT_DEBT: readonly string[] = [
  'tools/scripts/lint-parity.ts',
  'packages/cli/src/codemod.ts',
];
const EDGE_ROWS: readonly string[] = ['airlock-at-edges', 'unwrap-at-edges'];
const ROOT_GATE_ROWS: readonly string[] = [
  'no-console',
  'import/no-extraneous-dependencies',
  'node/no-unpublished-import',
  'no-duplicate-error-name',
];

const rowOf = (id: string): RuleRow | undefined =>
  [...BORROWED_ROWS, ...CATALOGUE].find((candidate) => candidate.id === id);

const settingsOf = (id: string, gate: InternalSetting['gate']): readonly InternalSetting[] =>
  (rowOf(id)?.internal ?? []).filter((setting) => setting.gate === gate);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null;

function allowDirsOf(setting: InternalSetting): readonly string[] {
  const first = setting.options?.[0];
  const dirs = isRecord(first) ? first['allowDirs'] : undefined;
  return Array.isArray(dirs) ? dirs.filter((dir): dir is string => typeof dir === 'string') : [];
}

const missingFrom = (expected: readonly string[], actual: readonly string[]): readonly string[] =>
  expected.filter((item) => !actual.includes(item));

const globsOf = (settings: readonly InternalSetting[]): readonly string[] =>
  settings.flatMap((setting) => setting.files ?? []);

const orderOf = (globs: readonly string[]): number =>
  GLOB_ORDER.findIndex((known) => JSON.stringify(known) === JSON.stringify(globs));

describe('[catalogue-tool-packages] tool packages under packages/tools are linted like sources', () => {
  for (const id of EDGE_ROWS) {
    it(`[CTP-01] ${id} accepts a call under a tool package and keeps the kernel and the script border`, () => {
      const changed = settingsOf(id, 'changed');
      expect(changed.length, id).toBeGreaterThan(0);
      const dirs = changed.flatMap(allowDirsOf);
      expect(missingFrom([TOOL_AIRLOCKS, KERNEL_DIR, SCRIPT_AIRLOCKS], dirs), id).toEqual([]);
    });
  }

  it('[CTP-02] the source rules cover the tool package sources and the runtime rules skip them like cli and lint', () => {
    const weakmap = settingsOf('no-weakmap-side-table', 'changed').filter(
      (setting) => setting.level === 'error',
    );
    expect(missingFrom([SRC_GLOB, TOOL_SRC_GLOB], globsOf(weakmap))).toEqual([]);
    const runtimeOff = settingsOf('core-mcwa-only', 'changed').filter(
      (setting) => setting.level === 'off' && setting.files !== undefined,
    );
    expect(missingFrom([...TOOLING_GLOBS, TOOL_PACKAGES], globsOf(runtimeOff))).toEqual([]);
  });

  it('[CTP-03] [regression] the root gate rows name no tool package glob', () => {
    for (const id of ROOT_GATE_ROWS) {
      const named = globsOf(settingsOf(id, 'root')).filter((glob) => glob.startsWith(TOOL_PREFIX));
      expect(named, id).toEqual([]);
    }
  });

  it('[CTP-04] the generic error debt no longer lists the moved release script', () => {
    const globs = globsOf(settingsOf('no-generic-error', 'root'));
    expect(globs).not.toContain(OLD_SCRIPT);
    expect(missingFrom(KEPT_DEBT, globs)).toEqual([]);
  });

  it('[CTP-05] the glob order puts the tool package sources after the sources and before the tooling packages', () => {
    const sources = orderOf([SRC_GLOB]);
    const toolSources = orderOf([SRC_GLOB, TOOL_SRC_GLOB]);
    const tooling = GLOB_ORDER.findIndex((known) => known.includes(TOOLING_GLOBS[0] ?? ''));
    expect(sources).toBeGreaterThanOrEqual(0);
    expect(tooling).toBeGreaterThanOrEqual(0);
    expect(toolSources).toBeGreaterThan(sources);
    expect(toolSources).toBeLessThan(tooling);
  });
});
