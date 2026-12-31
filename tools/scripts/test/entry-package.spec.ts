import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io/script-io';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { field } from './support/banned-words-workspace.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const PACKAGE_ROOT = path.join(REPO_ROOT, 'packages/tools/entry');
const MAX_SOURCE_LINES = 400;
const KERNEL = '@better-effect/kernel';
const MODULE_SPECIFIER = /\b(?:from|import)\s+['"]([^'"]+)['"]/g;
const TOP_LEVEL_AWAIT = /^(?:export )?(?:const \w+ = )?await\b/m;

async function readManifest(root: string, file: string): Promise<unknown> {
  const full = path.join(root, file);
  return existsSync(full) ? assertOk(await parseJson(readFileSync(full, 'utf8'), file)) : undefined;
}

function keysOf(value: unknown): readonly string[] {
  return typeof value === 'object' && value !== null ? Object.keys(value).toSorted() : [];
}

function sourceFiles(directory: string): readonly string[] {
  if (!existsSync(directory)) {
    return [];
  }
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(full);
    }
    return entry.name.endsWith('.ts') ? [full] : [];
  });
}

function isAllowedSpecifier(specifier: string): boolean {
  return specifier === KERNEL || specifier.startsWith('node:') || specifier.startsWith('./');
}

describe('entry package', () => {
  it('[TEP-01] the manifest is private and depends only on the kernel (valid)', async () => {
    const data = await readManifest(PACKAGE_ROOT, 'package.json');
    expect(field(data, 'name')).toBe('@better-effect/tools-entry');
    expect(field(data, 'private')).toBe(true);
    expect(keysOf(field(data, 'dependencies'))).toStrictEqual([KERNEL]);
    expect(keysOf(field(data, 'exports'))).toStrictEqual(['.', './package.json']);
  });

  it('[TEP-02] the Nx project has the tooling tag, no run target and leaves out tools (valid)', async () => {
    const data = await readManifest(PACKAGE_ROOT, 'project.json');
    expect(field(data, 'name')).toBe('tools-entry');
    expect(field(data, 'tags')).toStrictEqual(['scope:tooling']);
    expect(field(data, 'implicitDependencies')).toStrictEqual(['!tools']);
    expect(field(field(data, 'targets'), 'run')).toBeUndefined();
  });

  it('[TEP-03] tsconfig.lib.json references only the kernel (valid)', async () => {
    const data = await readManifest(PACKAGE_ROOT, 'tsconfig.lib.json');
    const references = field(data, 'references');
    const paths = Array.isArray(references) ? references.map((entry) => field(entry, 'path')) : [];
    expect(paths).toStrictEqual(['../../kernel/tsconfig.lib.json']);
  });

  it('[TEP-04] tools/tsconfig.lib.json references the package (invalid when missing)', async () => {
    const data = await readManifest(REPO_ROOT, 'tools/tsconfig.lib.json');
    const references = field(data, 'references');
    const paths = Array.isArray(references) ? references.map((entry) => field(entry, 'path')) : [];
    expect(paths).toContain('../packages/tools/entry/tsconfig.lib.json');
  });

  it('[TEP-05] [regression] sources import only the kernel, node: modules and package files', () => {
    const files = sourceFiles(path.join(PACKAGE_ROOT, 'src'));
    expect(files.length).toBeGreaterThan(0);
    const foreign = files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(MODULE_SPECIFIER)]
        .map((match) => match[1] ?? '')
        .filter((specifier) => !isAllowedSpecifier(specifier)),
    );
    expect(foreign).toStrictEqual([]);
  });

  it('[TEP-06] [regression] no source file is over 400 lines and none starts a top-level await (exceptional)', () => {
    const files = sourceFiles(path.join(PACKAGE_ROOT, 'src'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      expect(text.split('\n').length).toBeLessThanOrEqual(MAX_SOURCE_LINES);
      expect(TOP_LEVEL_AWAIT.test(text)).toBe(false);
    }
  });
});
