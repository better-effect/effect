import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io/script-io';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { field } from './support/banned-words-workspace.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const PACKAGE_ROOT = path.join(REPO_ROOT, 'packages/tools/clean-room');
const OLD_SCRIPT = path.join(REPO_ROOT, 'tools/scripts/clean-room-check.ts');
const OLD_CONFIG = path.join(REPO_ROOT, 'tools/scripts/clean-room-jscpd.json');
const RELATIVE_SPECIFIER = /\bfrom\s+['"](\.[^'"]*)['"]/g;
const STUB_NAME = 'notImplemented';
const MAX_SOURCE_LINES = 400;
const REMOVED_TEXTS: readonly string[] = ['CleanRoomExit', 'args[index]'];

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

function lineCount(file: string): number {
  return readFileSync(file, 'utf8').split('\n').length;
}

describe('clean-room package', () => {
  it('[CRP-01] [regression] the manifest is private and lists only the kernel, the entry package, the tools io package and jscpd (valid)', async () => {
    const data = await readManifest(PACKAGE_ROOT, 'package.json');
    expect(field(data, 'name')).toBe('@better-effect/tools-clean-room');
    expect(field(data, 'private')).toBe(true);
    expect(keysOf(field(data, 'dependencies'))).toStrictEqual([
      '@better-effect/kernel',
      '@better-effect/tools-entry',
      '@better-effect/tools-io',
      'jscpd',
    ]);
    expect(keysOf(field(data, 'exports'))).toStrictEqual(['.', './package.json']);
  });

  it('[CRP-02] the Nx project has the tooling tag, a run target that builds dependencies first, and the tools target builds them itself and calls it without a recursive task run (valid)', async () => {
    const data = await readManifest(PACKAGE_ROOT, 'project.json');
    expect(field(data, 'name')).toBe('tools-clean-room');
    expect(field(data, 'tags')).toStrictEqual(['scope:tooling']);
    const target = field(field(data, 'targets'), 'run');
    expect(field(target, 'dependsOn')).toStrictEqual(['^build']);
    expect(field(field(target, 'options'), 'command')).toBe(
      'node packages/tools/clean-room/src/main.ts --upstream ai-plans/upstream/effect-src --size .jscpd.json packages tools ze-factory',
    );
    const tools = await readManifest(path.join(REPO_ROOT, 'tools'), 'project.json');
    const gate = field(field(tools, 'targets'), 'clean-room');
    expect(field(gate, 'dependsOn')).toStrictEqual([
      { projects: ['kernel', 'core'], target: 'build' },
    ]);
    expect(field(field(gate, 'options'), 'command')).toBe('nx run tools-clean-room:run');
    expect(field(field(gate, 'options'), 'args')).toBe(
      '--excludeTaskDependencies --output-style=static',
    );
  });

  it('[CRP-03] the old script and its jscpd config under tools/scripts do not exist (invalid)', () => {
    expect(existsSync(OLD_SCRIPT)).toBe(false);
    expect(existsSync(OLD_CONFIG)).toBe(false);
  });

  it('[CRP-04] [regression] no source of the package imports a path that leaves the package', () => {
    const files = sourceFiles(path.join(PACKAGE_ROOT, 'src'));
    expect(files.length).toBeGreaterThan(0);
    const leaving = files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(RELATIVE_SPECIFIER)]
        .map((match) => path.resolve(path.dirname(file), match[1] ?? ''))
        .filter((target) => path.relative(PACKAGE_ROOT, target).startsWith('..')),
    );
    expect(leaving).toStrictEqual([]);
  });

  it('[CRP-05] no source of the package names notImplemented (exceptional)', () => {
    const stubs = sourceFiles(path.join(PACKAGE_ROOT, 'src')).filter((file) =>
      readFileSync(file, 'utf8').includes(STUB_NAME),
    );
    expect(stubs.map((file) => path.relative(PACKAGE_ROOT, file))).toStrictEqual([]);
  });

  it('[CRP-06] jscpd resolves from the package folder and no source file is over 400 lines (valid)', () => {
    expect(existsSync(path.join(PACKAGE_ROOT, 'node_modules/jscpd/package.json'))).toBe(true);
    const fromPackage = createRequire(path.join(PACKAGE_ROOT, 'package.json'));
    const manifest = fromPackage.resolve('jscpd/package.json');
    expect(manifest.endsWith(path.join('jscpd', 'package.json'))).toBe(true);
    const long = sourceFiles(path.join(PACKAGE_ROOT, 'src')).filter(
      (file) => lineCount(file) > MAX_SOURCE_LINES,
    );
    expect(long.map((file) => path.relative(PACKAGE_ROOT, file))).toStrictEqual([]);
  });

  it('[CRP-07] the entry is one runTool call and no argument loop or exit class is left', () => {
    const statements = readFileSync(path.join(PACKAGE_ROOT, 'src/main.ts'), 'utf8')
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('import '));
    expect(statements).toStrictEqual(['runTool(checkCleanRoom, EXIT_CODES);']);
    const left = sourceFiles(path.join(PACKAGE_ROOT, 'src')).filter((file) => {
      const text = readFileSync(file, 'utf8');
      return REMOVED_TEXTS.some((removed) => text.includes(removed));
    });
    expect(left.map((file) => path.relative(PACKAGE_ROOT, file))).toStrictEqual([]);
  });
});
