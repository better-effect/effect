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
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { layoutArgs, renderPackage } from '@better-effect/tools-new-package';
import type { PackageOptions } from '@better-effect/tools-new-package';
import { isRecord } from '@better-effect/kernel/guards';
import { nxRunArgs } from '../src/index.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const PACKAGES_DIR = path.join(ROOT, 'packages');
const CONFIG_NAME = 'rslib.config.ts';
const DEFINITION = 'tools/rslib/lowered-using.json';
const JSON_IMPORT = `import loweredUsing from '../../${DEFINITION}' with { type: 'json' };`;
const READ_PATTERNS = [/readFileSync/, /JSON\.parse/, / as /];
const MARKER = '// workaround: #917';
const RSLIB_BIN = path.join(ROOT, 'node_modules/@rslib/core/bin/rslib.js');
const PROBE_DIR = 'packages/probe';
const LIB_CONFIG = 'tsconfig.lib.json';
const OTHER_BUILD_CONFIG = /^tsconfig\.(?!lib\.|spec\.).+\.json$/;
const KERNEL_REFERENCE = { path: '../kernel/tsconfig.lib.json' };
const LIB_CONFIG_FIXTURE = {
  extends: '../../tsconfig.base.json',
  compilerOptions: { rootDir: 'src', outDir: 'out-tsc/lib', composite: true },
  include: ['src/**/*.ts'],
  exclude: ['src/**/*.spec.ts'],
};
const CHILD_TIMEOUT_MS = 60_000;

const PROBE = [
  'const failing = (label: string): Disposable => ({',
  '  [Symbol.dispose](): void {',
  '    throw new Error(label);',
  '  },',
  '});',
  'const failingAsync = (label: string): AsyncDisposable => ({',
  '  [Symbol.asyncDispose]: (): Promise<void> => Promise.reject(new Error(label)),',
  '});',
  'const passing = (): Disposable => ({ [Symbol.dispose](): void {} });',
  'const throwing = (failure: Error): Disposable => ({',
  '  [Symbol.dispose](): void {',
  '    throw failure;',
  '  },',
  '});',
  "export const disposalFailure: Error = new Error('disposal');",
  "export const bodyFailure: Error = new Error('body');",
  'export function twoDisposals(): void {',
  "  using first = failing('first');",
  "  using last = failing('last');",
  '  void first;',
  '  void last;',
  '}',
  'export async function twoAsyncDisposals(): Promise<void> {',
  "  await using first = failingAsync('first');",
  "  await using last = failingAsync('last');",
  '  void first;',
  '  void last;',
  '}',
  'export function bodyAndDisposal(): void {',
  "  using resource = failing('disposal');",
  '  void resource;',
  "  throw new Error('body');",
  '}',
  'export function oneDisposal(): void {',
  '  using resource = throwing(disposalFailure);',
  '  void resource;',
  '}',
  'export function bodyOnly(): void {',
  '  using resource = passing();',
  '  void resource;',
  '  throw bodyFailure;',
  '}',
  '',
].join('\n');

type ProbeName =
  | 'twoDisposals'
  | 'twoAsyncDisposals'
  | 'bodyAndDisposal'
  | 'oneDisposal'
  | 'bodyOnly';
type Delivery = 'thrown' | 'rejected';
type HostClass = 'kept' | 'deleted';

const HIDDEN = { writable: true, configurable: true, enumerable: false };

const combinedByHost = (
  delivery: Delivery,
  error: string,
  suppressed: string,
): Readonly<Record<string, unknown>> => ({
  delivery,
  hostClass: true,
  name: 'SuppressedError',
  error,
  suppressed,
});

const COMBINED_WITHOUT_HOST = {
  hostClass: false,
  constructedBy: 'Error',
  name: 'SuppressedError',
  error: 'first',
  suppressed: 'last',
  keys: [],
  json: '{}',
  descriptors: { error: HIDDEN, suppressed: HIDDEN, name: HIDDEN },
};

const tempDirs: string[] = [];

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

const evaluate = (script: string, cwd: string): unknown => {
  const parsed: unknown = JSON.parse(node(['--input-type=module', '--eval', script], cwd));
  return parsed;
};

function parseRecord(config: string): Record<string, unknown> {
  let parsed: unknown;
  assert.doesNotThrow(() => {
    parsed = JSON.parse(config);
  }, `${LIB_CONFIG} is not valid JSON`);
  assert(isRecord(parsed), `${LIB_CONFIG} is not a JSON object`);
  return parsed;
}

const withReferences = (config: string): string =>
  JSON.stringify({ ...parseRecord(config), references: [KERNEL_REFERENCE] });

const coreLibConfig = (): string =>
  readFileSync(path.join(PACKAGES_DIR, 'core', LIB_CONFIG), 'utf8');

function probeLibConfig(config: string): string {
  const fields = Object.entries(parseRecord(config)).filter(([key]) => key !== 'references');
  return JSON.stringify(Object.fromEntries(fields), null, 2);
}

function probeBaseConfig(): string {
  const base = readFileSync(path.join(ROOT, 'tsconfig.base.json'), 'utf8');
  const fields = Object.entries(parseRecord(base)).filter(([key]) => key !== 'files');
  return JSON.stringify(Object.fromEntries(fields), null, 2);
}

function buildProbe(config: string, libConfig: string = coreLibConfig()): string {
  const workspace = mkdtempSync(path.join(tmpdir(), 'lowered-using-'));
  tempDirs.push(workspace);
  const probe = path.join(workspace, PROBE_DIR);
  mkdirSync(path.join(probe, 'src'), { recursive: true });
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(workspace, 'node_modules'), 'dir');
  writeFileSync(path.join(workspace, 'tsconfig.base.json'), probeBaseConfig());
  writeFileSync(path.join(probe, LIB_CONFIG), probeLibConfig(libConfig));
  const core = path.join(PACKAGES_DIR, 'core');
  for (const name of readdirSync(core).filter((file) => OTHER_BUILD_CONFIG.test(file))) {
    copyFileSync(path.join(core, name), path.join(probe, name));
  }
  if (existsSync(path.join(ROOT, DEFINITION))) {
    mkdirSync(path.dirname(path.join(workspace, DEFINITION)), { recursive: true });
    copyFileSync(path.join(ROOT, DEFINITION), path.join(workspace, DEFINITION));
  }
  writeFileSync(path.join(probe, 'package.json'), JSON.stringify({ type: 'module' }));
  writeFileSync(path.join(probe, CONFIG_NAME), config);
  writeFileSync(path.join(probe, 'src/index.ts'), PROBE);
  node([RSLIB_BIN, 'build'], probe);
  return path.join(probe, 'dist/index.js');
}

function call(built: string, name: ProbeName, host: HostClass = 'kept'): unknown {
  const script = [
    host === 'deleted' ? 'delete globalThis.SuppressedError;' : '',
    'const Host = globalThis.SuppressedError;',
    `const probe = await import(${JSON.stringify(pathToFileURL(built).href)});`,
    'const flags = (target, key) => {',
    '  const found = Object.getOwnPropertyDescriptor(target, key);',
    '  if (found === undefined) return null;',
    '  const { writable, configurable, enumerable } = found;',
    '  return { writable, configurable, enumerable };',
    '};',
    "let outcome = { delivery: 'returned' };",
    "let delivery = 'thrown';",
    'try {',
    `  const returned = probe[${JSON.stringify(name)}]();`,
    "  delivery = 'rejected';",
    '  await returned;',
    '} catch (thrown) {',
    '  outcome = {',
    '    delivery,',
    '    sameAs: Object.keys(probe).find((key) => probe[key] === thrown) ?? null,',
    '    hostClass: Host !== undefined && thrown instanceof Host,',
    '    constructedBy: thrown.constructor.name,',
    '    name: thrown.name,',
    '    message: thrown.message,',
    '    error: thrown.error?.message,',
    '    suppressed: thrown.suppressed?.message,',
    '    keys: Object.keys(thrown),',
    '    json: JSON.stringify(thrown),',
    "    descriptors: Object.fromEntries(['error', 'suppressed', 'name'].map((key) => [key, flags(thrown, key)])),",
    '  };',
    '}',
    'process.stdout.write(JSON.stringify(outcome));',
  ].join('\n');
  return evaluate(script, path.dirname(built));
}

const configOf = (folder: string): string => path.join(PACKAGES_DIR, folder, CONFIG_NAME);

const linesBelowMarker = (config: string): readonly (string | undefined)[] => {
  const lines = config.split('\n');
  return lines.flatMap((line, index) => (line === MARKER ? [lines[index + 1]] : []));
};

function renderedConfig(overrides: Partial<PackageOptions> = {}): string {
  const parsed = layoutArgs(nxRunArgs('packages/tools/new-package'));
  if (parsed === undefined) {
    assert.fail('the run target of new-package names no layout');
  }
  const files = renderPackage({
    name: 'probe',
    kind: 'package',
    peers: [],
    description: '',
    layout: parsed.layout,
    ...overrides,
  });
  const config = files.find((file) => file.path === `${PROBE_DIR}/${CONFIG_NAME}`);
  if (config === undefined) {
    assert.fail(`the generator renders no ${CONFIG_NAME}`);
  }
  return config.content;
}

const readJSON = (file: string): unknown => {
  const parsed: unknown = JSON.parse(readFileSync(path.join(ROOT, file), 'utf8'));
  return parsed;
};

afterAll(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('lowered using declarations, built with the config of packages/core', () => {
  let built = '';
  beforeAll(() => {
    built = buildProbe(readFileSync(configOf('core'), 'utf8'));
  }, CHILD_TIMEOUT_MS);

  it('[LU-01] gives both failures of two failing disposals', () => {
    expect(call(built, 'twoDisposals')).toMatchObject(combinedByHost('thrown', 'first', 'last'));
  });

  it('[LU-02] rejects with both failures of two failing asynchronous disposals', () => {
    expect(call(built, 'twoAsyncDisposals')).toMatchObject(
      combinedByHost('rejected', 'first', 'last'),
    );
  });

  it('[LU-03] gives both failures of a failing body and a failing disposal', () => {
    expect(call(built, 'bodyAndDisposal')).toMatchObject(
      combinedByHost('thrown', 'disposal', 'body'),
    );
  });

  it('[LU-04] [regression] keeps a single failure as the original error', () => {
    const original = { delivery: 'thrown', hostClass: false, name: 'Error' };
    expect(call(built, 'oneDisposal')).toMatchObject({ ...original, sameAs: 'disposalFailure' });
    expect(call(built, 'bodyOnly')).toMatchObject({ ...original, sameAs: 'bodyFailure' });
  });

  it('[LU-05] gives a plain error of the same shape without a global SuppressedError', () => {
    expect(call(built, 'twoDisposals', 'deleted')).toMatchObject({
      ...COMBINED_WITHOUT_HOST,
      delivery: 'thrown',
    });
    expect(call(built, 'twoAsyncDisposals', 'deleted')).toMatchObject({
      ...COMBINED_WITHOUT_HOST,
      delivery: 'rejected',
    });
  });
});

describe('the one definition of the lowered helper name', () => {
  it('[LU-06] lowers using the same way in a generated package', () => {
    const built = buildProbe(renderedConfig());
    expect(call(built, 'twoDisposals')).toMatchObject(combinedByHost('thrown', 'first', 'last'));
  });

  it('[LU-07] is passed to the build by every package config', () => {
    const folders = readdirSync(PACKAGES_DIR).filter((folder) => existsSync(configOf(folder)));
    expect(folders).toContain('core');
    expect(existsSync(path.join(ROOT, DEFINITION))).toBe(true);
    const urls = folders.map((folder) => [folder, pathToFileURL(configOf(folder)).href]);
    const script = [
      'const found = {};',
      `for (const [folder, url] of ${JSON.stringify(urls)}) {`,
      '  found[folder] = (await import(url)).default.source?.define ?? null;',
      '}',
      'process.stdout.write(JSON.stringify(found));',
    ].join('\n');
    const definition = readJSON(DEFINITION);
    expect(evaluate(script, ROOT)).toEqual(
      Object.fromEntries(folders.map((folder) => [folder, definition])),
    );
  });

  it('[LU-08] is a shared input of every cached target', () => {
    const sharedGlobals: unknown = expect.arrayContaining([`{workspaceRoot}/${DEFINITION}`]);
    expect(readJSON('nx.json')).toMatchObject({ namedInputs: { sharedGlobals } });
  });

  it('[LU-13] is read by the generated config through a JSON import and nothing else', () => {
    const config = renderedConfig();
    expect(config).toContain(JSON_IMPORT);
    expect(config).toContain('define: loweredUsing');
    for (const pattern of READ_PATTERNS) {
      expect(config).not.toMatch(pattern);
    }
  });

  it('[LU-14] is imported by every package config next to the opt-out in its project', () => {
    const folders = readdirSync(PACKAGES_DIR).filter((folder) => existsSync(configOf(folder)));
    expect(folders).toContain('core');
    for (const folder of folders) {
      const config = readFileSync(configOf(folder), 'utf8');
      expect(config, folder).toContain(JSON_IMPORT);
      for (const pattern of READ_PATTERNS) {
        expect(config, folder).not.toMatch(pattern);
      }
      expect(readJSON(`packages/${folder}/project.json`), folder).toMatchObject({
        implicitDependencies: ['!tools'],
      });
    }
  });
});

describe('the marker of the lowered helper workaround', () => {
  it('[LU-15] stands once, directly above the JSON import, in every package config', () => {
    const folders = readdirSync(PACKAGES_DIR).filter((folder) => existsSync(configOf(folder)));
    expect(folders).toContain('core');
    const found = folders.map((folder) => [
      folder,
      linesBelowMarker(readFileSync(configOf(folder), 'utf8')),
    ]);
    expect(found).toEqual(folders.map((folder) => [folder, [JSON_IMPORT]]));
  });

  it('[LU-16] stands once, directly above the JSON import, in a generated package of every kind', () => {
    for (const kind of ['core', 'package', 'plugin', 'kit'] as const) {
      const config = renderedConfig({ kind, peers: kind === 'kit' ? ['core'] : [] });
      expect(linesBelowMarker(config), kind).toEqual([JSON_IMPORT]);
    }
  });
});

describe('the lib config copied into the probe workspace', () => {
  it('[LU-09] builds the probe when the core lib config has project references', () => {
    const built = buildProbe(renderedConfig(), withReferences(coreLibConfig()));
    expect(call(built, 'twoDisposals')).toMatchObject(combinedByHost('thrown', 'first', 'last'));
  });

  it('[LU-10] drops the project references and keeps every other field', () => {
    const copied = probeLibConfig(withReferences(JSON.stringify(LIB_CONFIG_FIXTURE)));
    expect(JSON.parse(copied)).toEqual(LIB_CONFIG_FIXTURE);
  });

  it('[LU-11] [regression] keeps every field of a lib config without references', () => {
    const copied = probeLibConfig(JSON.stringify(LIB_CONFIG_FIXTURE));
    expect(JSON.parse(copied)).toEqual(LIB_CONFIG_FIXTURE);
  });

  it('[LU-12] refuses a lib config that is not a JSON object', () => {
    expect(() => probeLibConfig('{ not json')).toThrow('tsconfig.lib.json is not valid JSON');
    expect(() => probeLibConfig('[]')).toThrow('tsconfig.lib.json is not a JSON object');
    expect(() => probeLibConfig('null')).toThrow('tsconfig.lib.json is not a JSON object');
  });
});
