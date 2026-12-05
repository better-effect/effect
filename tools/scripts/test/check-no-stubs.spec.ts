import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';
import ts from 'typescript';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const CHECK = fileURLToPath(new URL('../check-no-stubs.ts', import.meta.url));
const BASE = path.join(REPO_ROOT, 'tsconfig.base.json');
const DECLARATION_PATH = 'tools/scripts/not-implemented.d.ts';
const DECLARATION = path.join(REPO_ROOT, DECLARATION_PATH);
const DECLARED = 'declare function notImplemented(...unused: readonly unknown[]): Error;';
const TSC_PATH = path.join(REPO_ROOT, 'node_modules/typescript/lib/tsc.js');
const COMPILE_TIMEOUT_MS = 120_000;
const HEADLINE =
  'notImplemented() stubs remain (owner decisions Q42, Q43, Q97); GREEN replaces each before its handoff:';
const PASS_LINE = 'no notImplemented() stub in packages/*/src or tools/scripts/*.ts';
const USAGE = 'usage: [STUBS=warn|error] node tools/scripts/check-no-stubs.ts';
const BAD_MODE = 'STUBS must be unset, "warn" or "error"; got "eror"';
const STUB = 'export function later(): string {\n  throw notImplemented();\n}\n';
const ROOT_REEXPORT = "export { notImplemented } from './not-implemented.ts';\n";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function makeTree(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'no-stubs-'));
  roots.push(root);
  for (const [name, text] of Object.entries(files)) {
    const target = path.join(root, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  return root;
}

interface Run {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function runCheck(cwd: string, stubs?: string, args: readonly string[] = []): Run {
  const inherited = Object.entries(process.env).filter(([name]) => name !== 'STUBS');
  const env: NodeJS.ProcessEnv = { ...Object.fromEntries(inherited), NODE_NO_WARNINGS: '1' };
  if (stubs !== undefined) env['STUBS'] = stubs;
  const child = spawnSync(process.execPath, [CHECK, ...args], { cwd, env, encoding: 'utf8' });
  return { status: child.status, stdout: child.stdout, stderr: child.stderr };
}

function report(label: 'warning' | 'error', findings: readonly string[]): string {
  return [`${label}: ${HEADLINE}`, ...findings, ''].join('\n');
}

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

type Json = Readonly<Record<string, unknown>>;

const isJson = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function jsonAt(value: unknown, field: string): Json {
  if (!isJson(value)) assert.fail(`${field} is no object`);
  return value;
}

function listAt(value: unknown, field: string): readonly unknown[] {
  if (!Array.isArray(value)) assert.fail(`${field} is no list`);
  return value as readonly unknown[];
}

function textAt(value: unknown, field: string): string {
  if (typeof value !== 'string') assert.fail(`${field} is no string`);
  return value;
}

function readRepo(file: string): string {
  return readFileSync(path.join(REPO_ROOT, file), 'utf8');
}

function readRepoJson(file: string): Json {
  const parsed: unknown = JSON.parse(readRepo(file));
  return jsonAt(parsed, file);
}

function lineStarting(file: string, start: string): string {
  const found = readRepo(file)
    .split('\n')
    .find((line) => line.startsWith(start));
  if (found === undefined) assert.fail(`${file} has no line that starts with "${start}"`);
  return found;
}

function gatesSection(): readonly string[] {
  const lines = readRepo('docs/process.md').split('\n');
  const start = lines.indexOf('## Gates');
  if (start === -1) assert.fail('docs/process.md has no "## Gates" section');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  return end === -1 ? rest : rest.slice(0, end);
}

function workflowStep(name: string): readonly string[] {
  const lines = readRepo('.github/workflows/ci.yml').split('\n');
  const start = lines.findIndex((line) => line.trim() === `- name: ${name}`);
  if (start === -1) assert.fail(`ci.yml has no step "${name}"`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.trim().startsWith('- '));
  return (end === -1 ? rest : rest.slice(0, end))
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

describe('tools/check-no-stubs', () => {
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

  it.each([undefined, '', 'warn'])('[SC-01] a stub only warns when STUBS is %s', (stubs) => {
    const root = makeTree({ 'packages/demo/src/a.ts': STUB });
    expect(runCheck(root, stubs)).toStrictEqual({
      status: 0,
      stdout: '',
      stderr: report('warning', ['packages/demo/src/a.ts:2']),
    });
  });

  it('[SC-02] a stub fails the check in error mode', () => {
    const root = makeTree({ 'packages/demo/src/a.ts': STUB });
    expect(runCheck(root, 'error')).toStrictEqual({
      status: 1,
      stdout: '',
      stderr: report('error', ['packages/demo/src/a.ts:2']),
    });
  });

  it('[SC-03] [regression] a tree without a stub or without packages passes with STUBS unset and in error mode', () => {
    const clean = makeTree({ 'packages/demo/src/a.ts': 'export const one = 1;\n' });
    const bare = makeTree({ 'README.md': 'nothing here\n' });
    const runs = [clean, bare].flatMap((root) => [runCheck(root), runCheck(root, 'error')]);
    const passed = { status: 0, stdout: `${PASS_LINE}\n`, stderr: '' };
    expect(runs).toStrictEqual([passed, passed, passed, passed]);
  });

  it('[SC-04] tool scripts, nested sources and a package named test are all scanned', () => {
    const root = makeTree({
      'tools/scripts/b.ts': STUB,
      'packages/demo/src/deep/c.ts': STUB,
      'packages/test/src/d.ts': STUB,
    });
    expect(runCheck(root, 'error')).toStrictEqual({
      status: 1,
      stdout: '',
      stderr: report('error', [
        'packages/demo/src/deep/c.ts:2',
        'packages/test/src/d.ts:2',
        'tools/scripts/b.ts:2',
      ]),
    });
  });

  it('[SC-05] the name outside code, in declarations and outside the scanned folders is ignored', () => {
    const root = makeTree({
      'packages/demo/src/words.ts': [
        '// notImplemented() in a comment',
        "export const text = 'notImplemented()';",
        'export const template = `notImplemented() ${text}`;',
        'export const pattern = /notImplemented\\(\\)/;',
        '',
      ].join('\n'),
      'tools/scripts/not-implemented.d.ts': `${DECLARED}\n`,
      'packages/demo/test/a.spec.ts': STUB,
      'tools/scripts/test/x.spec.ts': STUB,
      'tools/scripts/test/fixtures/y.ts': STUB,
      'tools/lint-local/z.ts': STUB,
      'docs/x.md': 'throw notImplemented();\n',
    });
    expect(runCheck(root, 'error')).toStrictEqual({
      status: 0,
      stdout: `${PASS_LINE}\n`,
      stderr: '',
    });
  });

  it('[SC-06] the check and its declaration never trip the check itself', () => {
    expect(existsSync(CHECK)).toBe(true);
    const root = makeTree({ 'tools/scripts/keep.ts': 'export const one = 1;\n' });
    copyFileSync(CHECK, path.join(root, 'tools/scripts/check-no-stubs.ts'));
    copyFileSync(DECLARATION, path.join(root, DECLARATION_PATH));
    expect(runCheck(root, 'error')).toStrictEqual({
      status: 0,
      stdout: `${PASS_LINE}\n`,
      stderr: '',
    });
  });

  it('[SC-07] every line with a reference is listed once, sorted by file and then line', () => {
    const root = makeTree({
      'packages/demo/src/b.ts': 'export function f(): Error {\n  return notImplemented();\n}\n',
      'packages/demo/src/a.ts': [
        'export function f(): Error {',
        '  return notImplemented();',
        '}',
        'export const fail = notImplemented;',
        'export function g(file: string): never {',
        '  throw notImplemented(file);',
        '}',
        '',
        'function notImplemented(): Error { return new Error("x"); }',
        'export const a = notImplemented, b = notImplemented;',
        '',
      ].join('\n'),
    });
    expect(runCheck(root, 'error').stderr).toBe(
      report('error', [
        'packages/demo/src/a.ts:2',
        'packages/demo/src/a.ts:4',
        'packages/demo/src/a.ts:6',
        'packages/demo/src/a.ts:9',
        'packages/demo/src/a.ts:10',
        'packages/demo/src/b.ts:2',
      ]),
    );
  });

  it('[SC-08] a stub in a file with a syntax error is still listed', () => {
    const root = makeTree({
      'packages/demo/src/a.ts': 'export const broken = (;\nthrow notImplemented();\n',
    });
    expect(runCheck(root, 'error')).toStrictEqual({
      status: 1,
      stdout: '',
      stderr: report('error', ['packages/demo/src/a.ts:2']),
    });
  });

  it('[SC-08] an argument or an unknown mode is refused', () => {
    const root = makeTree({ 'packages/demo/src/a.ts': STUB });
    expect(runCheck(root, undefined, ['--help'])).toStrictEqual({
      status: 2,
      stdout: '',
      stderr: `${USAGE}\n`,
    });
    expect(runCheck(root, 'eror')).toStrictEqual({
      status: 2,
      stdout: '',
      stderr: `${BAD_MODE}\n`,
    });
  });

  it('[SC-10] the helper definition and its root re-export are not stubs', () => {
    const root = makeTree({
      'packages/kernel/src/not-implemented.ts': [
        'export function notImplemented(): never {',
        '  throw new Error("x");',
        '}',
        '',
      ].join('\n'),
      'packages/kernel/src/index.ts': ROOT_REEXPORT,
    });
    expect(runCheck(root, 'error')).toStrictEqual({
      status: 0,
      stdout: `${PASS_LINE}\n`,
      stderr: '',
    });
  });

  it('[SC-11] [regression] a call, a renamed re-export and a re-export elsewhere are listed', () => {
    const root = makeTree({
      'packages/kernel/src/index.ts':
        "export { notImplemented as later } from './not-implemented.ts';\n",
      'packages/kernel/src/op.ts': STUB,
      'packages/demo/src/index.ts': ROOT_REEXPORT,
    });
    expect(runCheck(root, 'error')).toStrictEqual({
      status: 1,
      stdout: '',
      stderr: report('error', [
        'packages/demo/src/index.ts:1',
        'packages/kernel/src/index.ts:1',
        'packages/kernel/src/op.ts:2',
      ]),
    });
  });

  it('[SC-09] the repository runs the check, warns in CI and fails at the two error places', () => {
    const tools = jsonAt(readRepoJson('tools/project.json')['targets'], 'targets');
    const target = jsonAt(tools['no-stubs'], 'targets.no-stubs');
    expect(target).toMatchObject({
      executor: 'nx:run-commands',
      cache: false,
      options: { command: 'node tools/scripts/check-no-stubs.ts' },
    });
    const scripts = jsonAt(readRepoJson('package.json')['scripts'], 'scripts');
    const check = textAt(scripts['check'], 'scripts.check');
    expect(/\brun-many -t (\S+)/.exec(check)?.[1]?.split(',')).toContain('no-stubs');
    expect(check).not.toContain('STUBS');
    const gates = gatesSection();
    const preflight = gates.find((line) => line.startsWith('pnpm nx run-many -t typecheck'));
    expect(preflight?.split(' ')).toContain('no-stubs');
    expect(preflight).not.toContain('STUBS');
    expect(gates.find((line) => line.startsWith('| Merge queue'))).toContain(
      'STUBS=error pnpm check',
    );
    expect(lineStarting('docs/agent-guide/runbooks/green.md', '8. ')).toContain('STUBS=error');
    expect(readRepo('.github/workflows/ci.yml')).not.toContain('STUBS');
    expect(
      workflowStep('No notImplemented() stub remains (pnpm nx run-many -t no-stubs -p tools)'),
    ).toStrictEqual(['run: pnpm nx run-many -t no-stubs -p tools --output-style=static']);
    const shared = jsonAt(readRepoJson('nx.json')['namedInputs'], 'namedInputs')['sharedGlobals'];
    expect(listAt(shared, 'sharedGlobals')).toContain(`{workspaceRoot}/${DECLARATION_PATH}`);
    const inputs = listAt(jsonAt(tools['test'], 'targets.test')['inputs'], 'targets.test.inputs');
    expect(inputs).toStrictEqual(
      expect.arrayContaining([
        'default',
        '^production',
        '{workspaceRoot}/packages/**/*',
        '{workspaceRoot}/docs/**/*',
        '{workspaceRoot}/pnpm-lock.yaml',
        '{workspaceRoot}/.changeset/**/*',
        '{workspaceRoot}/.github/workflows/ci.yml',
        '{workspaceRoot}/**/tsconfig*.json',
      ]),
    );
  });
});
