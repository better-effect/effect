import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { CATALOGUE } from '../../../../packages/lint/src/catalogue.ts';
import { BORROWED_ROWS } from '../../../../packages/lint/src/catalogue/borrowed.ts';
import {
  SCOPE_ORDER,
  expandOptions,
  expandScope,
} from '../../../../packages/lint/src/catalogue/scopes.ts';
import { findBorder, isInBorder } from '../../../../packages/lint/src/kit/airlock-border.ts';
import type { InternalSetting, RuleRow } from '../../../../packages/lint/src/repo/rule-blocks.ts';
import { REPO_SCOPES } from './repo-scopes.ts';

const SRC_GLOB = 'packages/*/src/**/*.ts';
const TOOL_SRC_GLOB = 'packages/tools/*/src/**/*.ts';
const AI_SDLC_TOOL_SRC_GLOB = 'packages/ai-sdlc/tools/*/src/**/*.ts';
const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const TOOL_AIRLOCK_FILE = 'packages/tools/io/src/airlocks/io.ts';
const TOOL_SOURCE_FILE = 'packages/tools/release-version/src/release.ts';
const KERNEL_DIR = 'packages/kernel';
const SCRIPT_AIRLOCKS = 'tools/scripts/airlocks';
const TOOL_PACKAGES = 'packages/tools/**';
const TOOLING_GLOBS: readonly string[] = ['packages/cli/**', 'packages/lint/**'];
const TOOL_PREFIX = 'packages/tools';
const OLD_SCRIPT = 'tools/scripts/release-version.ts';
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

function dirsOf(setting: InternalSetting, option: string): readonly string[] {
  const first = expandOptions(setting.options?.[0], REPO_SCOPES);
  const dirs = isRecord(first) ? first[option] : undefined;
  return Array.isArray(dirs) ? dirs.filter((dir): dir is string => typeof dir === 'string') : [];
}

const isAccepted = (file: string, airlockDirs: readonly string[]): boolean =>
  isInBorder(file, ROOT, findBorder(file, ROOT, airlockDirs));

const missingFrom = (expected: readonly string[], actual: readonly string[]): readonly string[] =>
  expected.filter((item) => !actual.includes(item));

const globsOf = (settings: readonly InternalSetting[]): readonly string[] =>
  settings.flatMap((setting) => expandScope(setting.files ?? [], REPO_SCOPES));

const GLOB_ORDER: readonly (readonly string[])[] = SCOPE_ORDER.map((scope) =>
  expandScope(scope, REPO_SCOPES),
);

const orderOf = (globs: readonly string[]): number =>
  GLOB_ORDER.findIndex((known) => JSON.stringify(known) === JSON.stringify(globs));

describe('[catalogue-tool-packages] tool packages under packages/tools are linted like sources', () => {
  for (const id of EDGE_ROWS) {
    it(`[CTP-01] ${id} accepts a call under a tool package and keeps the kernel and the script border`, () => {
      const changed = settingsOf(id, 'changed');
      expect(changed.length, id).toBeGreaterThan(0);
      const allowDirs = changed.flatMap((setting) => dirsOf(setting, 'allowDirs'));
      const airlockDirs = changed.flatMap((setting) => dirsOf(setting, 'airlockDirs'));
      expect(missingFrom([KERNEL_DIR], allowDirs), id).toStrictEqual([]);
      expect(missingFrom([SCRIPT_AIRLOCKS], airlockDirs), id).toStrictEqual([]);
      expect(isAccepted(TOOL_AIRLOCK_FILE, airlockDirs), id).toBe(true);
      expect(isAccepted(TOOL_SOURCE_FILE, airlockDirs), id).toBe(false);
    });
  }

  it('[CTP-02] the source rules cover the tool package sources and the runtime rules skip them like cli and lint', () => {
    const weakmap = settingsOf('no-weakmap-side-table', 'changed').filter(
      (setting) => setting.level === 'error',
    );
    expect(missingFrom([SRC_GLOB, TOOL_SRC_GLOB], globsOf(weakmap))).toStrictEqual([]);
    const runtimeOff = settingsOf('core-mcwa-only', 'changed').filter(
      (setting) => setting.level === 'off' && setting.files !== undefined,
    );
    expect(missingFrom([...TOOLING_GLOBS, TOOL_PACKAGES], globsOf(runtimeOff))).toStrictEqual([]);
  });

  it('[CTP-03] [regression] the root gate rows name no tool package glob', () => {
    for (const id of ROOT_GATE_ROWS) {
      const named = globsOf(settingsOf(id, 'root')).filter((glob) => glob.startsWith(TOOL_PREFIX));
      expect(named, id).toStrictEqual([]);
    }
  });

  it('[CTP-04] the generic error debt no longer lists the moved release script', () => {
    const settings = settingsOf('no-generic-error', 'root');
    expect(settings.length).toBeGreaterThan(0);
    expect(globsOf(settings)).not.toContain(OLD_SCRIPT);
  });

  it('[CTP-05] the glob order puts the tool package sources after the sources and before the tooling packages', () => {
    const sources = orderOf([SRC_GLOB]);
    const toolSources = orderOf([SRC_GLOB, TOOL_SRC_GLOB, AI_SDLC_TOOL_SRC_GLOB]);
    const tooling = GLOB_ORDER.findIndex((known) => known.includes(TOOLING_GLOBS[0] ?? ''));
    expect(sources).toBeGreaterThanOrEqual(0);
    expect(tooling).toBeGreaterThanOrEqual(0);
    expect(toolSources).toBeGreaterThan(sources);
    expect(toolSources).toBeLessThan(tooling);
  });
});
