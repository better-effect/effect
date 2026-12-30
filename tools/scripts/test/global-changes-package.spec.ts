import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { execPath } from 'node:process';
import { describe, expect, it } from '@rstest/core';
import { parseJson } from '@better-effect/tools-io/script-io';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { field } from './support/banned-words-workspace.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const PACKAGE = 'packages/tools/global-changes';
const PACKAGE_ROOT = path.join(REPO_ROOT, PACKAGE);
const ENTRY = `${PACKAGE}/src/main.ts`;
const OLD_SCRIPTS: readonly string[] = Object.freeze([
  'tools/scripts/global-changes.ts',
  'tools/scripts/global-changes-probe.ts',
  'tools/scripts/airlocks/global-changes-io.ts',
  'tools/scripts/check-built-globals.ts',
]);
const BUILT_GLOBALS_ARGS = '--excludeTaskDependencies --output-style=static';
const RELATIVE_SPECIFIER = /\bfrom\s+['"](\.[^'"]*)['"]/g;
const STUB_NAME = 'notImplemented';
const MAX_SOURCE_LINES = 400;
const PROCESS_TIMEOUT_MS = 60_000;

async function jsonOf(file: string): Promise<unknown> {
  const full = path.join(REPO_ROOT, file);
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

const packageSources = (): readonly string[] => sourceFiles(path.join(PACKAGE_ROOT, 'src'));

describe('global-changes package', () => {
  it('[GCP-01] the manifest is private, needs only the kernel and exports one entry (valid)', async () => {
    const data = await jsonOf(`${PACKAGE}/package.json`);
    expect(field(data, 'name')).toBe('@better-effect/tools-global-changes');
    expect(field(data, 'private')).toBe(true);
    expect(keysOf(field(data, 'dependencies'))).toStrictEqual(['@better-effect/kernel']);
    expect(keysOf(field(data, 'exports'))).toStrictEqual(['.', './package.json']);
  });

  it('[GCP-02] the Nx project has the tooling tag and runs the entry uncached after the builds it needs (valid)', async () => {
    const data = await jsonOf(`${PACKAGE}/project.json`);
    expect(field(data, 'name')).toBe('tools-global-changes');
    expect(field(data, 'tags')).toStrictEqual(['scope:tooling']);
    expect(field(data, 'implicitDependencies')).toStrictEqual(['!tools']);
    const target = field(field(data, 'targets'), 'run');
    expect(field(target, 'cache')).toBe(false);
    expect(field(target, 'dependsOn')).toStrictEqual(['^build']);
    expect(field(field(target, 'options'), 'command')).toBe(`node ${ENTRY} --packages packages`);
  });

  it('[GCP-03] the built-globals gate target runs the packaged tool without a recursive task run (valid)', async () => {
    const tools = await jsonOf('tools/project.json');
    const gate = field(field(tools, 'targets'), 'built-globals');
    expect(field(gate, 'dependsOn')).toStrictEqual([{ projects: ['packages/*'], target: 'build' }]);
    expect(field(field(gate, 'options'), 'command')).toBe('nx run tools-global-changes:run');
    expect(field(field(gate, 'options'), 'args')).toBe(BUILT_GLOBALS_ARGS);
  });

  it('[GCP-04] the entry refuses an argument with exit 2 and the usage line (invalid)', () => {
    const ran = spawnSync(execPath, [ENTRY, '--all'], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      timeout: PROCESS_TIMEOUT_MS,
    });
    expect(ran.status).toBe(2);
    expect(ran.stderr).toContain(
      'usage: check-built-globals.ts --packages <folder of the packages>',
    );
  });

  it('[GCP-05] the four old files under tools/scripts do not exist and the project config names none of them (invalid)', () => {
    expect(OLD_SCRIPTS.filter((file) => existsSync(path.join(REPO_ROOT, file)))).toStrictEqual([]);
    const config = readFileSync(path.join(REPO_ROOT, 'tools/project.json'), 'utf8');
    expect(OLD_SCRIPTS.filter((file) => config.includes(file))).toStrictEqual([]);
  });

  it('[GCP-06] [regression] no source of the package imports a path that leaves the package', () => {
    const files = packageSources();
    expect(files.length).toBeGreaterThan(0);
    const leaving = files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(RELATIVE_SPECIFIER)]
        .map((match) => path.resolve(path.dirname(file), match[1] ?? ''))
        .filter((target) => path.relative(PACKAGE_ROOT, target).startsWith('..')),
    );
    expect(leaving).toStrictEqual([]);
  });

  it('[GCP-07] no source of the package names notImplemented (exceptional)', () => {
    const stubs = packageSources().filter((file) => readFileSync(file, 'utf8').includes(STUB_NAME));
    expect(stubs.map((file) => path.relative(PACKAGE_ROOT, file))).toStrictEqual([]);
  });

  it('[GCP-08] [regression] no source file of the package is over 400 lines', () => {
    const files = packageSources();
    expect(files.length).toBeGreaterThan(0);
    const long = files.filter(
      (file) => readFileSync(file, 'utf8').split('\n').length > MAX_SOURCE_LINES,
    );
    expect(long.map((file) => path.relative(PACKAGE_ROOT, file))).toStrictEqual([]);
  });
});
