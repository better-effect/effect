import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { afterAll, beforeAll, describe, expect, it } from '@rstest/core';
import { isRecord } from '@better-effect/kernel/guards';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const GATE_PACKAGE = 'typescript-7';
const API_PACKAGE = 'typescript';
const GATE_BIN = 'node_modules/typescript-7/bin/tsc';
const BUILD_INFO_CHECK =
  '--conditions=@better-effect/source --import=./packages/tools/build-info-check/src/main.ts';
const GATE_VERSION = '7.0.2';
const API_VERSION = '6.0.3';
const GATE_SPEC = `npm:${API_PACKAGE}@${GATE_VERSION}`;
const APPLICATION = 'application';
const APPLICATION_NAME = 'website';
const APPLICATION_TYPECHECK = 'astro check';
const TS7_ONLY_CODE = 'TS5102';
const DEPRECATED_OPTION_CODE = 'TS5101';
const TYPE_ERROR_CODE = 'TS2322';
const SOURCE_FILE = 'index.ts';
const PROCESS_TIMEOUT_MS = 60_000;
const API_CHAIN: readonly string[] = Object.freeze([
  'typescript-eslint',
  '@typescript-eslint/parser',
  '@typescript-eslint/typescript-estree',
]);
const API_ORIGINS: readonly string[] = Object.freeze(['package.json', 'packages/cli/package.json']);
const OPTIONS = Object.freeze({
  composite: true,
  declaration: true,
  emitDeclarationOnly: true,
  outDir: 'out',
});

type JSONValue = Readonly<Record<string, unknown>>;

function field(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

function read(relative: string): string {
  return readFileSync(path.join(REPO_ROOT, relative), 'utf8');
}

function readJSON(file: string): unknown {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function catalog(): ReadonlyMap<string, string> {
  const block = /^catalog:\n((?: {2}.*\n)+)/m.exec(read('pnpm-workspace.yaml'))?.[1] ?? '';
  const entries = [...block.matchAll(/^ {2}'?([^':\n]+)'?: *'?([^'\n]+?)'?$/gm)];
  return new Map(entries.map(([, name = '', version = '']) => [name, version]));
}

const temporary: string[] = [];

function temporaryFolder(): string {
  const folder = mkdtempSync(path.join(tmpdir(), 'typescript-pins-'));
  temporary.push(folder);
  return folder;
}

interface Built {
  readonly status: number | null;
  readonly output: string;
}

function build(compiler: string, source: string, extra: JSONValue = {}): Built {
  const folder = temporaryFolder();
  writeFileSync(path.join(folder, SOURCE_FILE), source);
  writeFileSync(
    path.join(folder, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { ...OPTIONS, ...extra }, files: [SOURCE_FILE] }),
  );
  const result = spawnSync(execPath, [compiler, '--build', folder, '--pretty', 'false'], {
    cwd: folder,
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const gateCompiler = (): string => path.join(REPO_ROOT, GATE_BIN);

const apiCompiler = (): string =>
  createRequire(path.join(REPO_ROOT, 'package.json')).resolve('typescript/bin/tsc');

function compilerApiFrom(origin: string): readonly unknown[] {
  const start = createRequire(path.join(REPO_ROOT, origin));
  let through = start;
  for (const name of API_CHAIN) through = createRequire(through.resolve(name));
  return [start, through].map((requireFrom) => {
    const loaded: unknown = requireFrom(API_PACKAGE);
    return [field(loaded, 'version'), typeof field(loaded, 'createProgram')];
  });
}

afterAll(() => {
  for (const folder of temporary) rmSync(folder, { recursive: true, force: true });
});

describe('[typescript-pins] the gate compiler and the compiler API', () => {
  it('[TP-01] the catalog pins both compilers exactly and the root lists both', () => {
    const pins = catalog();
    expect([pins.get(GATE_PACKAGE), pins.get(API_PACKAGE)]).toEqual([GATE_SPEC, API_VERSION]);
    const manifest = readJSON(path.join(REPO_ROOT, 'package.json'));
    const development = field(manifest, 'devDependencies');
    expect([field(development, GATE_PACKAGE), field(development, API_PACKAGE)]).toEqual([
      'catalog:',
      'catalog:',
    ]);
  });

  it(
    '[TP-03] [regression] typescript-eslint, the cli and the root load the catalog compiler API',
    () => {
      const version = catalog().get(API_PACKAGE);
      for (const origin of API_ORIGINS) {
        expect(compilerApiFrom(origin), origin).toEqual([
          [version, 'function'],
          [version, 'function'],
        ]);
      }
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[TP-04] an option removed in TypeScript 7 fails the gate compiler and not the API compiler',
    () => {
      const source = 'export const answer = 42;\n';
      const gate = build(gateCompiler(), source, { baseUrl: '.' });
      expect(gate.output).toContain(TS7_ONLY_CODE);
      expect(gate.status).not.toBe(0);
      const api = build(apiCompiler(), source, { baseUrl: '.', ignoreDeprecations: '6.0' });
      expect(api.status, api.output).toBe(0);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[TP-08] the API compiler reports an option that TypeScript 7 removes when the config does not accept the deprecation',
    () => {
      const api = build(apiCompiler(), 'export const ready = true;\n', { baseUrl: '.' });
      expect(api.output).toContain(DEPRECATED_OPTION_CODE);
      expect(api.status).not.toBe(0);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[TP-05] a type error reaches the developer with its code and file from the gate compiler',
    () => {
      const gate = build(gateCompiler(), "export const n: number = 'x';\n");
      expect(gate.output).toContain(TYPE_ERROR_CODE);
      expect(gate.output).toContain(SOURCE_FILE);
      expect(gate.status).not.toBe(0);
    },
    PROCESS_TIMEOUT_MS,
  );

  it('[TP-06] the toolchain file names both pins and no other TypeScript', () => {
    const line =
      /^# Toolchain.*\n\n(.+)$/m.exec(read('ai-sdlc/repository/setup/toolchain.md'))?.[1] ?? '';
    const named = [...line.matchAll(/TypeScript (\d[\w.]*)/g)].map(([, version]) =>
      String(version),
    );
    const pins = catalog();
    expect(named.toSorted()).toEqual(
      [String(pins.get(API_PACKAGE)), String(pins.get(GATE_PACKAGE)?.split('@').at(-1))].toSorted(),
    );
  });
});

describe('[typescript-pins] the typecheck target', () => {
  let nodes: readonly (readonly [string, unknown])[] = [];

  beforeAll(() => {
    const file = path.join(temporaryFolder(), 'graph.json');
    execFileSync('pnpm', ['nx', 'graph', `--file=${file}`], {
      cwd: REPO_ROOT,
      stdio: ['ignore', 'ignore', 'inherit'],
    });
    const found = field(field(readJSON(file), 'graph'), 'nodes');
    nodes = isRecord(found) ? Object.entries(found) : [];
  }, PROCESS_TIMEOUT_MS);

  it(
    '[TP-02] every typecheck target runs the TypeScript 7 build in the workspace root',
    () => {
      const actual: unknown[] = [];
      const wanted: unknown[] = [];
      const names: string[] = [];
      for (const [name, node] of nodes) {
        const data = field(node, 'data');
        const target = field(field(data, 'targets'), 'typecheck');
        if (target === undefined || field(data, 'projectType') === APPLICATION) continue;
        names.push(name);
        const options = field(target, 'options');
        actual.push([name, field(options, 'command'), field(options, 'cwd')]);
        wanted.push([
          name,
          `node ${BUILD_INFO_CHECK} ${GATE_BIN} --build ${String(field(data, 'root'))} --emitDeclarationOnly`,
          '',
        ]);
      }
      expect(names).toEqual(expect.arrayContaining(['core', 'cli', 'lint', 'tools']));
      expect(actual).toEqual(wanted);
      const version = execFileSync(execPath, [gateCompiler(), '--version'], { encoding: 'utf8' });
      expect(version.trim()).toBe(`Version ${GATE_VERSION}`);
    },
    PROCESS_TIMEOUT_MS,
  );

  it('[TP-07] the only application project is website and its typecheck is astro check in its folder', () => {
    const applications = nodes.filter(
      ([, node]) => field(field(node, 'data'), 'projectType') === APPLICATION,
    );
    expect(applications.map(([name]) => name)).toEqual([APPLICATION_NAME]);
    const data = field(applications[0]?.[1], 'data');
    const options = field(field(field(data, 'targets'), 'typecheck'), 'options');
    expect([field(options, 'command'), field(options, 'cwd')]).toEqual([
      APPLICATION_TYPECHECK,
      field(data, 'root'),
    ]);
  });
});
