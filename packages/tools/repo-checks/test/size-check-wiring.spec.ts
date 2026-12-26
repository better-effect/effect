import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';
import { REPOSITORY_ROOT } from '../src/index.ts';

const ENTRY = 'packages/tools/release-checks/src/main.ts';
const BUDGETS = 'tools/config/size/size-budgets.json';
const SIZE_SOURCES: readonly string[] = Object.freeze([
  `{workspaceRoot}/${ENTRY}`,
  '{workspaceRoot}/packages/tools/release-checks/src/size-check.ts',
  '{workspaceRoot}/packages/tools/release-checks/src/size-check-error.ts',
  '{workspaceRoot}/packages/tools/release-checks/src/airlocks/size-check-io.ts',
]);
const FIRST_BUILDS = Object.freeze({ projects: ['core', 'kernel'], target: 'build' });
const MIN_SIZE_PROJECTS = 7;

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function readJSON(file: string): unknown {
  const parsed: unknown = JSON.parse(readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8'));
  return parsed;
}

const sizeDefaults = (): unknown => field(field(readJSON('nx.json'), 'targetDefaults'), 'size');

function sizeTargets(): readonly { readonly folder: string; readonly size: unknown }[] {
  const found = readdirSync(path.join(REPOSITORY_ROOT, 'packages'))
    .filter((folder) => existsSync(path.join(REPOSITORY_ROOT, 'packages', folder, 'project.json')))
    .flatMap((folder) => {
      const size = field(field(readJSON(`packages/${folder}/project.json`), 'targets'), 'size');
      return size === undefined ? [] : [{ folder, size }];
    });
  expect(found.length).toBeGreaterThanOrEqual(MIN_SIZE_PROJECTS);
  return found;
}

describe('size check wiring', () => {
  it('[SZ-11] [regression] the size cache key covers the compressor version', () => {
    expect(listOf(field(sizeDefaults(), 'inputs'))).toContain('{workspaceRoot}/pnpm-lock.yaml');
  });

  it('[SZ-19] every size target runs the entry of the package without a source condition', () => {
    const targets = sizeTargets();
    expect(
      targets.map(({ folder, size }) => ({
        folder,
        command: field(field(size, 'options'), 'command'),
      })),
    ).toStrictEqual(targets.map(({ folder }) => ({ folder, command: `node ${ENTRY} ${folder}` })));
  });

  it('[SZ-20] the size cache key covers every source file the script loads', () => {
    const listed = listOf(field(sizeDefaults(), 'inputs'));
    expect(SIZE_SOURCES.filter((source) => !listed.includes(source))).toStrictEqual([]);
  });

  it('[SZ-28] every size target gets the budgets file and the cache key covers it', () => {
    const defaults = sizeDefaults();
    expect(field(defaults, 'options')).toStrictEqual({ args: `--budgets ${BUDGETS}` });
    expect(existsSync(path.join(REPOSITORY_ROOT, BUDGETS))).toBe(true);
    expect(listOf(field(defaults, 'inputs'))).toContain(`{workspaceRoot}/${BUDGETS}`);
    expect(
      sizeTargets()
        .filter(({ size }) => field(field(size, 'options'), 'args') !== undefined)
        .map(({ folder }) => folder),
    ).toStrictEqual([]);
  });

  it('[SZ-29] the own input list of kit names the same sources and budgets file', () => {
    const kit = field(field(readJSON('packages/kit/project.json'), 'targets'), 'size');
    const listed = listOf(field(kit, 'inputs'));
    expect(
      [...SIZE_SOURCES, `{workspaceRoot}/${BUDGETS}`].filter((input) => !listed.includes(input)),
    ).toStrictEqual([]);
  });

  it('[SZ-32] every size target builds core and kernel first', () => {
    const inherited = field(sizeDefaults(), 'dependsOn');
    expect(
      sizeTargets()
        .filter(
          ({ size }) =>
            !listOf(field(size, 'dependsOn') ?? inherited).some((entry) =>
              isDeepStrictEqual(entry, FIRST_BUILDS),
            ),
        )
        .map(({ folder }) => folder),
    ).toStrictEqual([]);
  });
});
