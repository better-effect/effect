import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import ts from 'typescript';
import {
  cleanRoots,
  DECLARATION,
  DECLARATION_PATH,
  DECLARED,
  makeTree,
  readRepoJson,
  REPO_ROOT,
} from './support/no-stubs-fixtures.ts';

const BASE = path.join(REPO_ROOT, 'tsconfig.base.json');
const TSC_PATH = path.join(REPO_ROOT, 'node_modules/typescript/lib/tsc.js');
const COMPILE_TIMEOUT_MS = 120_000;

afterEach(cleanRoots);

function effectiveConfig(configPath: string): ts.ParsedCommandLine {
  const fail = (diagnostic: ts.Diagnostic): never => {
    const text = ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n');
    assert.fail(`invalid tsconfig ${configPath}: ${text}`);
  };
  const parsed = ts.getParsedCommandLineOfConfigFile(
    configPath,
    {},
    { ...ts.sys, onUnRecoverableConfigFileDiagnostic: fail },
  );
  if (parsed === undefined) assert.fail(`invalid tsconfig ${configPath}: no result`);
  const [first] = parsed.errors;
  return first === undefined ? parsed : fail(first);
}

function extendsBase(parsed: ts.ParsedCommandLine): boolean {
  const source: unknown = parsed.options['configFile'];
  if (typeof source !== 'object' || source === null) return false;
  const extended: unknown = Reflect.get(source, 'extendedSourceFiles');
  return Array.isArray(extended) && extended.includes(BASE);
}

type Verdict = 'has the declaration' | 'reported' | 'exempt';

function verdictOf(parsed: ts.ParsedCommandLine): Verdict {
  const files = parsed.fileNames.map((file) => path.resolve(file));
  if (files.every((file) => file === DECLARATION)) return 'exempt';
  return files.includes(DECLARATION) ? 'has the declaration' : 'reported';
}

function trackedConfigs(): readonly string[] {
  const listed = execFileSync('git', ['ls-files', '--', '*tsconfig*.json'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  return listed.split('\n').filter((line) => line !== '');
}

interface Compiled {
  readonly status: number | null;
  readonly codes: readonly string[];
}

function compileStubFile(source: string): Compiled {
  const config = {
    extends: BASE,
    compilerOptions: {
      noEmit: true,
      composite: false,
      incremental: false,
      declaration: false,
      emitDeclarationOnly: false,
      isolatedDeclarations: false,
      rootDir: '.',
    },
    include: ['src/**/*.ts'],
  };
  const root = makeTree({
    'package.json': JSON.stringify({ type: 'module' }),
    'tsconfig.json': JSON.stringify(config),
    'src/stub.ts': source,
  });
  const child = spawnSync(process.execPath, [TSC_PATH, '-p', root, '--pretty', 'false'], {
    encoding: 'utf8',
    timeout: COMPILE_TIMEOUT_MS,
  });
  const codes = Array.from(child.stdout.matchAll(/error (TS\d+):/g), (match) => match[1] ?? '');
  return { status: child.status, codes };
}

const configOptionCodes = (codes: readonly string[]): readonly string[] =>
  codes.filter((code) => /^TS[56]\d{3}$/.test(code));

describe('tools/check-no-stubs declaration', () => {
  it('[NS-01] the base config lists the one global declaration of notImplemented', () => {
    const text = existsSync(DECLARATION) ? readFileSync(DECLARATION, 'utf8') : '';
    expect(text).toContain(DECLARED);
    expect(text).not.toMatch(/^\s*(?:import|export)\b/m);
    expect(readRepoJson('tsconfig.base.json')['files']).toStrictEqual([`./${DECLARATION_PATH}`]);
  });

  it('[NS-02] every tracked config that extends the base and compiles source has the declaration', () => {
    const compiling = trackedConfigs()
      .map((file) => ({ file, parsed: effectiveConfig(path.join(REPO_ROOT, file)) }))
      .filter(({ parsed }) => extendsBase(parsed) && verdictOf(parsed) !== 'exempt');
    expect(compiling.length).toBeGreaterThan(0);
    const without = compiling.filter(({ parsed }) => verdictOf(parsed) === 'reported');
    expect(without.map(({ file }) => file)).toStrictEqual([]);
  });

  it('[NS-02] a config has the declaration unless its files setting replaces the one of the base', () => {
    const configs: Readonly<Record<string, unknown>> = {
      'include.json': { extends: BASE, include: ['src/**/*.ts'] },
      'two-levels.json': { extends: './include.json' },
      'own-files.json': { extends: BASE, files: ['src/a.ts'] },
      'empty-files.json': { extends: BASE, files: [], include: ['src/**/*.ts'] },
      'files-only.json': { files: ['src/a.ts'] },
      'later-parent.json': { extends: [BASE, './files-only.json'] },
      'nothing.json': { extends: BASE, files: [], include: [] },
    };
    const root = makeTree({
      'src/a.ts': 'export const one = 1;\n',
      ...Object.fromEntries(
        Object.entries(configs).map(([name, config]) => [name, JSON.stringify(config)]),
      ),
    });
    const verdicts = Object.keys(configs)
      .filter((name) => name !== 'files-only.json')
      .map((name) => [name, verdictOf(effectiveConfig(path.join(root, name)))]);
    expect(Object.fromEntries(verdicts)).toStrictEqual({
      'include.json': 'has the declaration',
      'two-levels.json': 'has the declaration',
      'own-files.json': 'reported',
      'empty-files.json': 'reported',
      'later-parent.json': 'reported',
      'nothing.json': 'exempt',
    });
  });

  it('[NS-02] [regression] a config that cannot be parsed is an error that names it', () => {
    const root = makeTree({ 'tsconfig.json': '{ "extends": ' });
    const broken = path.join(root, 'tsconfig.json');
    expect(() => effectiveConfig(broken)).toThrow(broken);
  });

  it(
    '[NS-03] a stub that throws notImplemented compiles, with and without parameters',
    () => {
      const compiled = compileStubFile(
        [
          'export function plain(): string {',
          '  throw notImplemented();',
          '}',
          'export function named(name: string, count: number): string {',
          '  throw notImplemented(name, count);',
          '}',
          '',
        ].join('\n'),
      );
      expect(configOptionCodes(compiled.codes)).toStrictEqual([]);
      expect(compiled).toStrictEqual({ status: 0, codes: [] });
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[NS-03] a stub that returns notImplemented instead of throwing it does not compile',
    () => {
      const compiled = compileStubFile(
        'export function wrong(): string {\n  return notImplemented();\n}\n',
      );
      expect(configOptionCodes(compiled.codes)).toStrictEqual([]);
      expect(compiled).toStrictEqual({ status: 2, codes: ['TS2322'] });
    },
    COMPILE_TIMEOUT_MS,
  );
});
