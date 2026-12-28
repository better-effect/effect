import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const PACKAGES_DIR = path.join(ROOT, 'packages');
const CORE_DIR = path.join(PACKAGES_DIR, 'core');
const CONFIG_NAME = 'rslib.config.ts';
const LIB_CONFIG = 'tsconfig.lib.json';
const BASE_CONFIG = 'tsconfig.base.json';
const DEFINITION = 'tools/rslib/lowered-using.json';
const PROBE_DIR = 'packages/probe';
const COPIED_CONFIG = /^tsconfig\.(?!lib\.|spec\.).+\.json$/;
const TYPECHECK_BIN = path.join(ROOT, 'node_modules/typescript-7/bin/tsc');
const DECLARATION_BIN = path.join(ROOT, 'node_modules/typescript/bin/tsc');
const RSLIB_BIN = path.join(ROOT, 'node_modules/@rslib/core/bin/rslib.js');
const CHILD_TIMEOUT_MS = 60_000;
const SUITE_TIMEOUT_MS = 240_000;

type Snapshot = readonly (readonly [string, string])[];

function node(args: readonly string[], cwd: string): string {
  const run = spawnSync(process.execPath, args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, NODE_ENV: 'production' },
    timeout: CHILD_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  if (run.status !== 0) {
    const reason = run.error?.message ?? `exit ${String(run.status)}`;
    assert.fail([reason, run.stdout, run.stderr].join('\n'));
  }
  return run.stdout;
}

function parseRecord(text: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text);
  assert(isRecord(parsed), 'expected a JSON object');
  return parsed;
}

function makeProbe(workspace: string): string {
  const probe = path.join(workspace, PROBE_DIR);
  mkdirSync(path.join(probe, 'src'), { recursive: true });
  mkdirSync(path.dirname(path.join(workspace, DEFINITION)), { recursive: true });
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(workspace, 'node_modules'), 'dir');
  copyFileSync(path.join(ROOT, BASE_CONFIG), path.join(workspace, BASE_CONFIG));
  copyFileSync(path.join(ROOT, DEFINITION), path.join(workspace, DEFINITION));
  const lib = parseRecord(readFileSync(path.join(CORE_DIR, LIB_CONFIG), 'utf8'));
  const unreferenced = Object.entries(lib).filter(([key]) => key !== 'references');
  writeFileSync(path.join(probe, LIB_CONFIG), JSON.stringify(Object.fromEntries(unreferenced)));
  const copied = readdirSync(CORE_DIR).filter((name) => COPIED_CONFIG.test(name));
  for (const name of [CONFIG_NAME, ...copied]) {
    copyFileSync(path.join(CORE_DIR, name), path.join(probe, name));
  }
  writeFileSync(path.join(probe, 'package.json'), JSON.stringify({ type: 'module' }));
  writeFileSync(path.join(probe, 'src/index.ts'), 'export const probe: number = 1;\n');
  return probe;
}

function snapshot(folder: string): Snapshot {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry): readonly [string, string] => {
      const file = path.join(entry.parentPath, entry.name);
      const written = String(statSync(file, { bigint: true }).mtimeNs);
      return [path.relative(folder, file), `${written}\n${readFileSync(file, 'utf8')}`];
    })
    .toSorted(([left], [right]) => left.localeCompare(right));
}

const declarations = (files: Snapshot): Snapshot =>
  files.filter(([name]) => name.endsWith('.d.ts'));

const configOf = (folder: string): string => path.join(PACKAGES_DIR, folder, CONFIG_NAME);

function namedConfigs(folders: readonly string[]): Readonly<Record<string, unknown>> {
  const urls = folders.map((folder) => [folder, pathToFileURL(configOf(folder)).href]);
  const script = [
    'const found = {};',
    `for (const [folder, url] of ${JSON.stringify(urls)}) {`,
    '  found[folder] = (await import(url)).default.source?.tsconfigPath ?? null;',
    '}',
    'process.stdout.write(JSON.stringify(found));',
  ].join('\n');
  return parseRecord(node(['--input-type=module', '--eval', script], ROOT));
}

function buildInfoOf(folder: string, config: unknown): Readonly<Record<string, unknown>> {
  assert(typeof config === 'string', `${folder} names no compiler config`);
  const cwd = path.join(PACKAGES_DIR, folder);
  const shown = parseRecord(node([DECLARATION_BIN, '--showConfig', '--project', config], cwd));
  const options = shown['compilerOptions'];
  assert(isRecord(options), `${folder} has no compiler options`);
  const file = options['tsBuildInfoFile'];
  return {
    file: file === undefined || file === './' ? null : file,
    incremental: options['composite'] === true || options['incremental'] === true,
  };
}

describe('the build of a package beside its type check output', () => {
  let workspace = '';
  let probe = '';
  let checked: Snapshot = [];
  let built: Snapshot = [];
  let rechecked: Snapshot = [];

  beforeAll(() => {
    workspace = mkdtempSync(path.join(tmpdir(), 'declaration-build-'));
    probe = makeProbe(workspace);
    const output = path.join(probe, 'out-tsc');
    const typecheck = [TYPECHECK_BIN, '--build', LIB_CONFIG, '--emitDeclarationOnly'];
    node(typecheck, probe);
    checked = snapshot(output);
    node([RSLIB_BIN, 'build'], probe);
    built = snapshot(output);
    node(typecheck, probe);
    rechecked = snapshot(output);
  }, SUITE_TIMEOUT_MS);

  afterAll(() => {
    if (workspace !== '') rmSync(workspace, { recursive: true, force: true });
  });

  it('[DTS-01] changes, adds and removes no file of the type check', () => {
    expect(declarations(checked)).not.toHaveLength(0);
    expect(built).toStrictEqual(checked);
  });

  it('[DTS-02] leaves a later type check no declaration file to write again', () => {
    expect(declarations(checked)).not.toHaveLength(0);
    expect(declarations(rechecked)).toStrictEqual(declarations(checked));
  });

  it('[DTS-03] [regression] writes the declarations to dist', () => {
    expect(readFileSync(path.join(probe, 'dist/index.d.ts'), 'utf8')).toContain('probe');
  });
});

describe('the compiler config of the declaration step', () => {
  it(
    '[DTS-04] names no build info file in any package that rslib builds',
    () => {
      const folders = readdirSync(PACKAGES_DIR).filter((folder) => existsSync(configOf(folder)));
      expect(folders).toContain('core');
      const named = namedConfigs(folders);
      const found = folders.map((folder) => [folder, buildInfoOf(folder, named[folder])]);
      const none = { file: null, incremental: false };
      expect(Object.fromEntries(found)).toStrictEqual(
        Object.fromEntries(folders.map((folder) => [folder, none])),
      );
    },
    SUITE_TIMEOUT_MS,
  );
});
