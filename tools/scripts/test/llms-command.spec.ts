import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { panic, settleSync } from '@better-effect/kernel';
import { isRecordOrArray as isRecord } from '@better-effect/kernel/guards';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { ManifestError, buildManifest, main, renderLlms } from '../llms.ts';
import { createFixtureRoot, removeFixtureRoots } from './support/lint-api-root.ts';
import type { FixturePackage } from './support/lint-api-root.ts';

const GUIDE = 'docs/agent-guide/llms-migration.txt';
const GUIDE_TEXT = '# Migrating\r\nkeep every byte: é\n';
const RELEASE_FILES = ['api-manifest.json', 'llms-migration.txt', 'llms.txt'];
const DEFAULT_OUT = 'dist/llms';
const KERNEL = '@better-effect/kernel';
const KERNEL_SOURCE = 'export const DEFAULT_HOOKS = { run: (): number => 1 };\n';
const NO_LISTED_PACKAGE = `llms: no published package is left to list; the internal packages (${KERNEL}) are left out`;
const NOTE =
  'note: @better-effect/alpha DEFAULT_HOOKS has no static value; the manifest marks it computed';
const GUIDE_MISSING = `${GUIDE} not found: llms.txt links to it`;
const VERSION_CLASH =
  'published packages have different versions: @better-effect/alpha 0.1.0, @better-effect/beta 0.2.0; one release has one version (Q93.2)';

const SHADOW = [
  'const Object = { freeze: (value: { readonly size: number }) => ({ size: value.size * 2 }) };',
  'export const DOUBLED = Object.freeze({ size: 3 });',
  '',
].join('\n');

const LOCAL_PROXY = [
  'const Proxy = class {',
  '  readonly size = 4;',
  '  constructor(_target: object, _handler: object) {}',
  '};',
  'export const FAKE = new Proxy({ size: 1 }, { set: (): boolean => false });',
  '',
].join('\n');

const valueIndex = (limit: number): string =>
  [
    'const BASE = { start: 2 } as const;',
    'const WRITES = { set: (): boolean => false };',
    `export const LIMITS: { readonly size: number } = Object.freeze({ size: ${String(limit)} });`,
    'export const STEPS = [...[1, 2], BASE.start, -1] satisfies readonly number[];',
    'export const SEALED = new Proxy(Object.freeze({ size: 1 }), WRITES);',
    'export const VIEW = new Proxy({ size: 1 }, { get: (): number => 2 });',
    'export const DEFAULT_HOOKS = { run: (): number => 1 };',
    'export const STAMP = Date.now();',
    "export { DOUBLED } from './shadow.ts';",
    "export { FAKE } from './proxy.ts';",
    '',
  ].join('\n');

const tempDirs: string[] = [];

afterEach(() => {
  removeFixtureRoots();
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  rs.restoreAllMocks();
});

function readRecord(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isRecord(parsed)) return panic(new TypeError(`${file} is not a JSON object`));
  return parsed;
}

function outFolder(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'llms-out-'));
  tempDirs.push(dir);
  return path.join(dir, 'out');
}

function versioned(source: string, version: string | undefined): FixturePackage {
  return { files: { 'src/index.ts': source }, fields: version === undefined ? {} : { version } };
}

const ONE = 'export function one(): number {\n  return 1;\n}\n';

function alphaAt(version: string | undefined): string {
  return createFixtureRoot({ alpha: versioned(ONE, version) });
}

function clashRoot(): string {
  return createFixtureRoot({ alpha: versioned(ONE, '0.1.0'), beta: versioned(ONE, '0.2.0') });
}

function writeGuide(root: string): string {
  mkdirSync(path.join(root, path.dirname(GUIDE)), { recursive: true });
  writeFileSync(path.join(root, GUIDE), GUIDE_TEXT);
  return root;
}

function valueRoot(limit = 10): string {
  return createFixtureRoot({
    alpha: {
      files: {
        'src/index.ts': valueIndex(limit),
        'src/shadow.ts': SHADOW,
        'src/proxy.ts': LOCAL_PROXY,
      },
      fields: { version: '0.1.0' },
    },
  });
}

function captureConsole(): { readonly out: () => string[]; readonly all: () => string } {
  const out: string[] = [];
  const all: string[] = [];
  const capture = (method: 'log' | 'error', targets: readonly string[][]): void => {
    rs.spyOn(console, method).mockImplementation((...parts: unknown[]) => {
      for (const target of targets) target.push(parts.join(' '));
    });
  };
  capture('log', [out, all]);
  capture('error', [all]);
  return { out: () => out.join('\n').split('\n'), all: () => all.join('\n') };
}

function errorOf(run: () => unknown): unknown {
  const settled = settleSync(run);
  return settled.kind === 'defect' ? settled.defect : undefined;
}

describe('llms command', () => {
  it('[LL-06] the command writes the three files of a release and prints their paths (valid)', () => {
    const root = writeGuide(valueRoot());
    const out = outFolder();
    const printed = captureConsole();
    expect(main(['--out', out], { root })).toBe(0);
    const folder = path.join(out, '0.1.0');
    expect(readdirSync(folder).toSorted()).toEqual(RELEASE_FILES);
    const manifest = buildManifest(root);
    expect(readRecord(path.join(folder, 'api-manifest.json'))).toEqual(manifest);
    expect(readFileSync(path.join(folder, 'llms.txt'), 'utf8')).toBe(renderLlms(manifest));
    expect(readFileSync(path.join(folder, 'llms-migration.txt'), 'utf8')).toBe(GUIDE_TEXT);
    const lines = printed.out();
    expect(lines.slice(0, 3).toSorted()).toEqual(
      RELEASE_FILES.map((file) => path.join(folder, file)),
    );
    expect(lines.slice(3)).toEqual([NOTE]);
    expect(main([], { root })).toBe(0);
    expect(readdirSync(path.join(root, DEFAULT_OUT, '0.1.0')).toSorted()).toEqual(RELEASE_FILES);
  });

  const usable = (): string => writeGuide(alphaAt('0.1.0'));
  const usage = '--out <dir>';
  const bad = (label: string): string =>
    `@better-effect/alpha: package.json has no valid release version (found ${label})`;
  const refused: readonly (readonly [
    string,
    () => string,
    (out: string) => readonly string[],
    readonly string[],
  ])[] = [
    ['--out with no value', usable, () => ['--out'], [usage]],
    ['an unknown flag', usable, () => ['--fast'], ['--fast', usage]],
    ['two versions', () => writeGuide(clashRoot()), (out) => ['--out', out], [VERSION_CLASH]],
    ['no version', () => writeGuide(alphaAt(undefined)), (out) => ['--out', out], [bad('none')]],
    [
      'version 00.1.0',
      () => writeGuide(alphaAt('00.1.0')),
      (out) => ['--out', out],
      [bad('"00.1.0"')],
    ],
    [
      'version 0.1.0-alpha.03',
      () => writeGuide(alphaAt('0.1.0-alpha.03')),
      (out) => ['--out', out],
      [bad('"0.1.0-alpha.03"')],
    ],
  ];

  for (const [label, build, args, fragments] of refused) {
    it(`[LL-07] a wrong argument or version writes nothing (invalid): ${label}`, () => {
      const root = build();
      const out = outFolder();
      const printed = captureConsole();
      expect(main(args(out), { root })).toBe(2);
      for (const fragment of fragments) expect(printed.all()).toContain(fragment);
      expect(existsSync(out)).toBe(false);
      expect(existsSync(path.join(root, 'dist'))).toBe(false);
    });
  }

  it('[LL-08] a missing migration guide writes nothing (exceptional)', () => {
    const root = alphaAt('0.1.0');
    const out = outFolder();
    const printed = captureConsole();
    expect(main(['--out', out], { root })).toBe(2);
    expect(printed.all()).toContain(GUIDE_MISSING);
    expect(existsSync(out)).toBe(false);
  });

  it('[LL-13] the internal kernel is left out of the manifest, llms.txt and the printed lines (valid)', () => {
    const withKernel = writeGuide(
      createFixtureRoot({
        alpha: versioned(ONE, '0.1.0'),
        kernel: versioned(KERNEL_SOURCE, '0.1.0'),
      }),
    );
    const manifest = buildManifest(withKernel);
    expect(manifest.packages).toEqual(
      buildManifest(createFixtureRoot({ alpha: versioned(ONE, '0.1.0') })).packages,
    );
    expect(renderLlms(manifest)).not.toContain(KERNEL);
    const out = outFolder();
    const printed = captureConsole();
    expect(main(['--out', out], { root: withKernel })).toBe(0);
    for (const file of ['api-manifest.json', 'llms.txt']) {
      expect(readFileSync(path.join(out, '0.1.0', file), 'utf8')).not.toContain('kernel');
    }
    expect(printed.all()).not.toContain('kernel');
  });

  it('[LL-15] a root whose only published package is the kernel fails and writes nothing (exceptional)', () => {
    const root = writeGuide(createFixtureRoot({ kernel: versioned(KERNEL_SOURCE, '0.1.0') }));
    const error = errorOf(() => buildManifest(root));
    expect(error).toBeInstanceOf(ManifestError);
    expect(error).toMatchObject({ message: NO_LISTED_PACKAGE });
    const out = outFolder();
    const printed = captureConsole();
    expect(main(['--out', out], { root })).toBe(2);
    expect(printed.all()).toContain(NO_LISTED_PACKAGE);
    expect(existsSync(out)).toBe(false);
    expect(existsSync(path.join(root, 'dist'))).toBe(false);
  });
});
