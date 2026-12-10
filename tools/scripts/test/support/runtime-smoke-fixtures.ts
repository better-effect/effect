import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeEach } from '@rstest/core';
import { smokeRuntime } from '../../runtime-smoke.ts';
import type { Runtime, SmokeOptions, SmokeReport } from '../../runtime-smoke.ts';

const LOG_VARIABLE = 'SMOKE_FIXTURE_LOG';
export const NODE: Runtime = { command: process.execPath, args: [], blocking: true };

export interface PackageFixture {
  readonly dir: string;
  readonly manifest: Readonly<Record<string, unknown>>;
  readonly files: Readonly<Record<string, string>>;
}

export interface LogLine {
  readonly label: string;
  readonly pid: string;
  readonly file: string;
}

export interface SmokeHarness {
  readonly scratch: () => string;
  readonly makeRoot: (
    packages: readonly PackageFixture[],
    rootFiles?: Readonly<Record<string, string>>,
  ) => string;
}

const writeTree = (base: string, files: Readonly<Record<string, string>>): void => {
  for (const [relative, text] of Object.entries(files)) {
    const target = path.join(base, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
};

export const installSmokeHarness = (): SmokeHarness => {
  const fixtureFolders: string[] = [];

  const scratch = (): string => {
    const folder = realpathSync(mkdtempSync(path.join(tmpdir(), 'runtime-smoke-spec-')));
    fixtureFolders.push(folder);
    return folder;
  };

  const makeRoot = (
    packages: readonly PackageFixture[],
    rootFiles: Readonly<Record<string, string>> = {},
  ): string => {
    const root = scratch();
    writeTree(root, rootFiles);
    for (const pkg of packages) {
      const base = path.join(root, 'packages', pkg.dir);
      writeTree(base, pkg.files);
      writeFileSync(path.join(base, 'package.json'), JSON.stringify(pkg.manifest));
    }
    return root;
  };

  beforeEach(() => {
    const file = path.join(scratch(), 'import.log');
    writeFileSync(file, '');
    process.env[LOG_VARIABLE] = file;
  });

  afterEach(() => {
    Reflect.deleteProperty(process.env, LOG_VARIABLE);
  });

  afterAll(() => {
    for (const folder of fixtureFolders) {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  return { scratch, makeRoot };
};

export const logged = (label: string, body = ''): string =>
  [
    "import { appendFileSync } from 'node:fs';",
    `appendFileSync(process.env.${LOG_VARIABLE}, '${label} ' + process.pid + ' ' + import.meta.url + '\\n');`,
    body,
  ].join('\n');

export const exportsOf = (target: string): Readonly<Record<string, unknown>> => ({
  '.': { import: target, default: target },
});

export const manifestOf = (
  name: string,
  extra: Readonly<Record<string, unknown>> = {},
): Readonly<Record<string, unknown>> => ({
  name,
  version: '0.0.0',
  type: 'module',
  files: ['dist'],
  exports: exportsOf('./dist/index.js'),
  ...extra,
});

const FAKE_CORE = [
  'export const op = (...args) => (typeof args[0] === "function" ? args[0] : (body) => body);',
  'export const run = async (target) => ({ kind: "ok", value: await target({}) });',
].join('\n');

export const coreWith = (source: string = FAKE_CORE): PackageFixture => ({
  dir: 'core',
  manifest: manifestOf('@better-effect/core'),
  files: { 'dist/index.js': logged('core', source) },
});

export const packageOf = (
  dir: string,
  source: string,
  extra: Readonly<Record<string, unknown>> = {},
  files: Readonly<Record<string, string>> = {},
): PackageFixture => ({
  dir,
  manifest: manifestOf(`@fixture/${dir}`, extra),
  files: { 'dist/index.js': source, ...files },
});

export const goodPackage = (dir: string): PackageFixture => packageOf(dir, logged(dir));

export const outputOf = (report: SmokeReport): string => report.lines.join('\n');

export const lineNaming = (report: SmokeReport, text: string): readonly string[] =>
  report.lines.filter((line) => line.includes(text));

export const readLog = (): readonly LogLine[] => {
  const file = process.env[LOG_VARIABLE] ?? '';
  const text = readFileSync(file, 'utf8');
  return text
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const [label = '', pid = '', url = ''] = line.split(' ');
      return { label, pid, file: fileURLToPath(url) };
    });
};

export const smoke = (
  root: string,
  runtime: Runtime = NODE,
  options: SmokeOptions = {},
  name = 'bun',
): SmokeReport => smokeRuntime(name, runtime, root, { timeoutMs: 20_000, ...options });
