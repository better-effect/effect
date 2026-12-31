import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io/script-io';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { field } from './support/banned-words-workspace.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const PACKAGE_ROOT = path.join(REPO_ROOT, 'packages/tools/banned-words');
const OLD_SCRIPT = path.join(REPO_ROOT, 'tools/scripts/banned-words.ts');
const RELATIVE_SPECIFIER = /\bfrom\s+['"](\.[^'"]*)['"]/g;
const STUB_NAME = 'notImplemented';
const REMOVED_TEXTS: readonly string[] = ['process.exitCode', 'args[index]'];

async function manifest(file: string): Promise<unknown> {
  const full = path.join(PACKAGE_ROOT, file);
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

describe('banned-words package', () => {
  it('[BWP-01] [regression] the manifest is private and lists only the kernel, the entry package, the tools io package and typescript (valid)', async () => {
    const data = await manifest('package.json');
    expect(field(data, 'name')).toBe('@better-effect/tools-banned-words');
    expect(field(data, 'private')).toBe(true);
    expect(keysOf(field(data, 'dependencies'))).toStrictEqual([
      '@better-effect/kernel',
      '@better-effect/tools-entry',
      '@better-effect/tools-io',
      'typescript',
    ]);
    expect(keysOf(field(data, 'exports'))).toStrictEqual(['.', './package.json']);
  });

  it('[BWP-02] the Nx project has the tooling tag and a run target that builds dependencies first (valid)', async () => {
    const data = await manifest('project.json');
    expect(field(data, 'name')).toBe('tools-banned-words');
    expect(field(data, 'tags')).toStrictEqual(['scope:tooling']);
    const target = field(field(data, 'targets'), 'run');
    expect(field(target, 'dependsOn')).toStrictEqual(['^build']);
    expect(field(field(target, 'options'), 'command')).toMatch(
      /^node packages\/tools\/banned-words\/src\/main\.ts --packages /u,
    );
  });

  it('[BWP-03] the old script under tools/scripts does not exist (invalid)', () => {
    expect(existsSync(OLD_SCRIPT)).toBe(false);
  });

  it('[BWP-04] [regression] no source of the package imports a path that leaves the package', () => {
    const files = sourceFiles(path.join(PACKAGE_ROOT, 'src'));
    expect(files.length).toBeGreaterThan(0);
    const leaving = files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(RELATIVE_SPECIFIER)]
        .map((match) => path.resolve(path.dirname(file), match[1] ?? ''))
        .filter((target) => path.relative(PACKAGE_ROOT, target).startsWith('..')),
    );
    expect(leaving).toStrictEqual([]);
  });

  it('[BWP-05] no source of the package names notImplemented (exceptional)', () => {
    const stubs = sourceFiles(path.join(PACKAGE_ROOT, 'src')).filter((file) =>
      readFileSync(file, 'utf8').includes(STUB_NAME),
    );
    expect(stubs.map((file) => path.relative(PACKAGE_ROOT, file))).toStrictEqual([]);
  });

  it('[BWP-06] the entry is one runTool call and no argument loop or exit class is left', () => {
    const statements = readFileSync(path.join(PACKAGE_ROOT, 'src/main.ts'), 'utf8')
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('import '));
    expect(statements).toStrictEqual(['runTool(checkBannedWords, EXIT_CODES);']);
    const left = sourceFiles(path.join(PACKAGE_ROOT, 'src')).filter((file) => {
      const text = readFileSync(file, 'utf8');
      return REMOVED_TEXTS.some((removed) => text.includes(removed));
    });
    expect(left.map((file) => path.relative(PACKAGE_ROOT, file))).toStrictEqual([]);
  });
});
