import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { layoutArgs } from '@better-effect/tools-new-package';
import { nxRunArgs, REPOSITORY_ROOT } from '../src/index.ts';

const NEW_PACKAGE = 'packages/tools/new-package';
const ENTRY = `${NEW_PACKAGE}/src/main.ts`;
const MAX_LINES = 400;
const SIZE_CHECK_FILES = [
  '{workspaceRoot}/packages/core/package.json',
  '{workspaceRoot}/packages/core/src/**/*',
  '{workspaceRoot}/packages/kernel/package.json',
  '{workspaceRoot}/packages/kernel/src/**/*',
  '{workspaceRoot}/tools/scripts/size-check.ts',
  '{workspaceRoot}/tools/scripts/size-check-error.ts',
  '{workspaceRoot}/tools/scripts/airlocks/size-check-io.ts',
  '{workspaceRoot}/packages/tools/io/src/**/*',
  '{workspaceRoot}/tools/scripts/size-budgets.json',
  '{workspaceRoot}/pnpm-lock.yaml',
] as const;

const inRepository = (file: string): string => path.join(REPOSITORY_ROOT, file);

function child(value: unknown, key: string): Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return unreachable(`expected an object before "${key}"`);
  }
  const next: unknown = Object.fromEntries(Object.entries(value))[key];
  return typeof next === 'object' && next !== null && !Array.isArray(next)
    ? Object.fromEntries(Object.entries(next))
    : {};
}

function parseObject(text: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return unreachable('expected a JSON object');
  }
  return Object.fromEntries(Object.entries(parsed));
}

function lineCount(file: string): number {
  return readFileSync(file, 'utf8').trimEnd().split('\n').length;
}

describe('[new-package-target] the generator of new packages in this repository', () => {
  it('[NPL-01] every repository file that the run target of new-package names exists', () => {
    expect(readFileSync(inRepository(`${NEW_PACKAGE}/project.json`), 'utf8')).toContain(
      `"command": "node ${ENTRY} `,
    );
    const parsed =
      layoutArgs(nxRunArgs(NEW_PACKAGE)) ??
      unreachable('the run target of new-package names no layout');
    expect(parsed.rest).toStrictEqual([]);
    const named = [ENTRY, ...Object.values({ ...parsed.layout })];
    expect(named).toHaveLength(6);
    expect(named.filter((file) => !existsSync(inRepository(file)))).toStrictEqual([]);
  });

  it('[NPL-02] [regression] every module of the generator has at most 400 lines', () => {
    const source = inRepository(`${NEW_PACKAGE}/src`);
    const modules = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((file) =>
      file.endsWith('.ts'),
    );
    expect(modules).toContain('new-package.ts');
    const long = modules.filter((file) => lineCount(path.join(source, file)) > MAX_LINES);
    expect(long).toStrictEqual([]);
  });

  it('[NPL-03] the shared size input matches the workspace defaults and the committed kit target', () => {
    const nx = parseObject(readFileSync(inRepository('nx.json'), 'utf8'));
    const kit = parseObject(readFileSync(inRepository('packages/kit/project.json'), 'utf8'));
    const namedInputs = child(nx, 'namedInputs');
    const sizeDefaults = child(child(nx, 'targetDefaults'), 'size');
    const kitSize = child(child(kit, 'targets'), 'size');

    expect(namedInputs['sizeCheckFiles']).toStrictEqual(SIZE_CHECK_FILES);
    expect(sizeDefaults['inputs']).toStrictEqual(['production', ...SIZE_CHECK_FILES]);
    expect(kitSize['inputs']).toStrictEqual(['production', '^production', 'sizeCheckFiles']);
  });
});
