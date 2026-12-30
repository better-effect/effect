import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io/script-io';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { field } from './support/banned-words-workspace.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const PACKAGE = 'packages/tools/package-check';
const PACKAGE_ROOT = path.join(REPO_ROOT, PACKAGE);
const SOURCE_ROOT = path.join(PACKAGE_ROOT, 'src');
const OLD_SCRIPTS: readonly string[] = Object.freeze([
  'tools/scripts/package-check.ts',
  'tools/scripts/package-check-private.ts',
]);
const OLD_INPUT = '{projectRoot}/scripts/package-check';
const SCRIPTS_PATH = 'tools/scripts';
const RELATIVE_SPECIFIER = /\bfrom\s+['"](\.[^'"]*)['"]/g;
const STUB_NAME = 'notImplemented';

async function jsonOf(file: string): Promise<unknown> {
  const full = path.join(REPO_ROOT, file);
  return existsSync(full) ? assertOk(await parseJson(readFileSync(full, 'utf8'), file)) : undefined;
}

function keysOf(value: unknown): readonly string[] {
  return typeof value === 'object' && value !== null ? Object.keys(value).toSorted() : [];
}

function packageSources(): readonly string[] {
  if (!existsSync(SOURCE_ROOT)) {
    return [];
  }
  return readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' })
    .filter((entry) => entry.endsWith('.ts'))
    .map((entry) => path.join(SOURCE_ROOT, entry));
}

describe('package-check package', () => {
  it('[PCP-01] [regression] the manifest is private, needs only the kernel and tools-io and exports one entry (valid)', async () => {
    const data = await jsonOf(`${PACKAGE}/package.json`);
    expect(field(data, 'name')).toBe('@better-effect/tools-package-check');
    expect(field(data, 'private')).toBe(true);
    expect(keysOf(field(data, 'dependencies'))).toStrictEqual([
      '@better-effect/kernel',
      '@better-effect/tools-io',
    ]);
    expect(keysOf(field(data, 'exports'))).toStrictEqual(['.', './package.json']);
  });

  it('[PCP-02] [regression] the Nx project has the tooling tag and only a lint target (valid)', async () => {
    const data = await jsonOf(`${PACKAGE}/project.json`);
    expect(field(data, 'name')).toBe('tools-package-check');
    expect(field(data, 'tags')).toStrictEqual(['scope:tooling']);
    expect(field(data, 'implicitDependencies')).toStrictEqual(['!tools']);
    expect(keysOf(field(data, 'targets'))).toStrictEqual(['lint']);
  });

  it('[PCP-03] the two old files under tools/scripts do not exist and the project config names no old input (invalid)', () => {
    expect(OLD_SCRIPTS.filter((file) => existsSync(path.join(REPO_ROOT, file)))).toStrictEqual([]);
    const config = readFileSync(path.join(REPO_ROOT, 'tools/project.json'), 'utf8');
    expect(config.includes(OLD_INPUT)).toBe(false);
  });

  it('[PCP-04] [regression] no source of the package imports a path that leaves the package or names tools/scripts', () => {
    const files = packageSources();
    expect(files.length).toBeGreaterThan(0);
    const texts = files.map((file) => ({ file, text: readFileSync(file, 'utf8') }));
    const leaving = texts.flatMap(({ file, text }) =>
      [...text.matchAll(RELATIVE_SPECIFIER)]
        .map((match) => path.resolve(path.dirname(file), match[1] ?? ''))
        .filter((target) => path.relative(PACKAGE_ROOT, target).startsWith('..')),
    );
    expect(leaving).toStrictEqual([]);
    expect(
      texts.filter(({ text }) => text.includes(SCRIPTS_PATH)).map(({ file }) => file),
    ).toStrictEqual([]);
  });

  it('[PCP-05] no source of the package names notImplemented (exceptional)', () => {
    const stubs = packageSources().filter((file) => readFileSync(file, 'utf8').includes(STUB_NAME));
    expect(stubs.map((file) => path.relative(PACKAGE_ROOT, file))).toStrictEqual([]);
  });
});
