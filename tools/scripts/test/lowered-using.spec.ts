/*
Feature: Lowered using declarations
  As a user of a published package
  I want a `using` or `await using` declaration lowered by our build to keep working when two disposals fail
  So that I get both failures, not a `ReferenceError` from the build helper

  The probe is a source file with `using` and `await using` declarations, built with the `rslib.config.ts` of a package into a temporary workspace outside the repository.
  The workspace links the `node_modules` of the repository and holds copies of `tsconfig.base.json`, of the `tsconfig.lib.json` of `packages/core` and, when it exists, of the definition file `tools/rslib/lowered-using.json`.
  Every call runs the built file in a child Node process.
  The probe has two kinds of resource. A failing resource throws an `Error` with its label as the message from `[Symbol.dispose]`, or rejects with it from `[Symbol.asyncDispose]`. A passing resource does nothing.
  In a nested pair the resource declared last is disposed first.
  The probe functions are:
  `twoDisposals`: `using` a failing resource labelled "first", then `using` a failing resource labelled "last";
  `twoAsyncDisposals`: the same two with `await using`;
  `bodyAndDisposal`: `using` a failing resource labelled "disposal", then the body throws an `Error` "body";
  `oneDisposal`: `using` a resource whose disposal throws the exported `Error` `disposalFailure` (message "disposal"), and nothing else fails;
  `bodyOnly`: `using` a passing resource, then the body throws the exported `Error` `bodyFailure` (message "body").
  A call "throws" when the invocation itself throws, and "rejects" when the invocation returns a promise that then rejects.

  @tools @build @PC-113 @DL-37
  Scenario: [LU-01] two failing disposals of `using` give both failures (valid)
    Given the probe built with the config of `packages/core`
    When `twoDisposals` is called
    Then the call throws an instance of the host `SuppressedError` whose `error` is the failure "first" and whose `suppressed` is the failure "last"

  @tools @build @PC-113 @DL-37
  Scenario: [LU-02] two failing disposals of `await using` give both failures (valid)
    Given the probe built with the config of `packages/core`
    When `twoAsyncDisposals` is called
    Then the call returns a promise that rejects with an instance of the host `SuppressedError` whose `error` is the failure "first" and whose `suppressed` is the failure "last"

  @tools @build @PC-113
  Scenario: [LU-03] a failing body and a failing disposal give both failures (valid)
    Given the probe built with the config of `packages/core`
    When `bodyAndDisposal` is called
    Then the call throws an instance of the host `SuppressedError` whose `error` is the failure "disposal" and whose `suppressed` is the failure "body"

  @tools @build @PC-113 @Q86
  Scenario: [LU-04] [regression] a single failure stays the original error (edge)
    Given the probe built with the config of `packages/core`
    When `oneDisposal` is called, and separately `bodyOnly`
    Then the first call throws the object `disposalFailure` itself and the second the object `bodyFailure` itself, neither wrapped in nor replaced by another error

  @tools @build @PC-046
  Scenario: [LU-05] a runtime without a global `SuppressedError` gets a plain error of the same shape (exceptional)
    Given the probe built with the config of `packages/core`
    And a child process that deletes the global `SuppressedError` before it imports the built file
    When `twoDisposals` is called, and separately `twoAsyncDisposals`
    Then the first call throws and the second returns a promise that rejects
    And each failure is an `Error` whose `name` is "SuppressedError", whose `error` is the failure "first" and whose `suppressed` is the failure "last"
    And `Object.keys` of it is empty and `JSON.stringify` of it is "{}"
    And `error`, `suppressed` and `name` are own properties that are writable, configurable and not enumerable

  @tools @build @PC-113
  Scenario: [LU-06] a generated package lowers `using` the same way (valid)
    Given the probe built with the `rslib.config.ts` that the package generator renders for a new package of kind "package"
    When `twoDisposals` is called
    Then the call throws an instance of the host `SuppressedError` whose `error` is the failure "first" and whose `suppressed` is the failure "last"

  @tools @build
  Scenario: [LU-07] every package config uses the one definition file (valid)
    Given every directory of `packages` that holds an `rslib.config.ts`, found at run time, among them `core`
    And the definition file `tools/rslib/lowered-using.json` exists
    When each config is imported
    Then its `source.define` equals the content of the definition file

  @tools @build
  Scenario: [LU-08] a change of the definition file invalidates cached results (valid)
    Given `nx.json`
    Then its `namedInputs.sharedGlobals` lists the definition file, named from the workspace root

Unit tests are generated from this BDD description.
*/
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
import { renderPackage } from '../new-package.ts';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const PACKAGES_DIR = path.join(ROOT, 'packages');
const CONFIG_NAME = 'rslib.config.ts';
const DEFINITION = 'tools/rslib/lowered-using.json';
const RSLIB_BIN = path.join(ROOT, 'node_modules/@rslib/core/bin/rslib.js');
const PROBE_DIR = 'packages/probe';
const LIB_CONFIG = 'tsconfig.lib.json';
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
/** The invocation threw, or it returned a promise that rejected. */
type Delivery = 'thrown' | 'rejected';
type HostClass = 'kept' | 'deleted';

const HIDDEN = { writable: true, configurable: true, enumerable: false };

/** What the host class reports for the failures of two resources or of a body and a resource. */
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

/** What the stand-in reports in a runtime without the host class. */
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

/** The standard output of a Node child that must succeed. */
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
    throw new Error([reason, run.stdout, run.stderr].join('\n'));
  }
  return run.stdout;
}

const evaluate = (script: string, cwd: string): unknown => {
  const parsed: unknown = JSON.parse(node(['--input-type=module', '--eval', script], cwd));
  return parsed;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function parseRecord(config: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(config);
  } catch (error) {
    throw new Error(`${LIB_CONFIG} is not valid JSON`, { cause: error });
  }
  if (!isRecord(parsed)) {
    throw new Error(`${LIB_CONFIG} is not a JSON object`);
  }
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

/** Builds the probe with the given config text in a new workspace and returns the built file. */
function buildProbe(config: string, libConfig: string = coreLibConfig()): string {
  const workspace = mkdtempSync(path.join(tmpdir(), 'lowered-using-'));
  tempDirs.push(workspace);
  const probe = path.join(workspace, PROBE_DIR);
  mkdirSync(path.join(probe, 'src'), { recursive: true });
  symlinkSync(path.join(ROOT, 'node_modules'), path.join(workspace, 'node_modules'), 'dir');
  copyFileSync(path.join(ROOT, 'tsconfig.base.json'), path.join(workspace, 'tsconfig.base.json'));
  writeFileSync(path.join(probe, LIB_CONFIG), probeLibConfig(libConfig));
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

/** Calls one function of the built probe in a child process and describes what it threw. */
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

function renderedConfig(): string {
  const files = renderPackage({ name: 'probe', kind: 'package', peers: [], description: '' });
  const config = files.find((file) => file.path === `${PROBE_DIR}/${CONFIG_NAME}`);
  if (config === undefined) {
    throw new Error(`the generator renders no ${CONFIG_NAME}`);
  }
  return config.content;
}

const readJson = (file: string): unknown => {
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
    const definition = readJson(DEFINITION);
    expect(evaluate(script, ROOT)).toEqual(
      Object.fromEntries(folders.map((folder) => [folder, definition])),
    );
  });

  it('[LU-08] is a shared input of every cached target', () => {
    const sharedGlobals: unknown = expect.arrayContaining([`{workspaceRoot}/${DEFINITION}`]);
    expect(readJson('nx.json')).toMatchObject({ namedInputs: { sharedGlobals } });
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
