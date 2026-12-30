import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from '@rstest/core';
import { cleanRoots, makeTree } from '@better-effect/tools-test-support/no-stubs-fixtures';

const CHECK = fileURLToPath(new URL('../check-no-stubs.ts', import.meta.url));
const HEADLINE =
  'notImplemented() stubs remain (owner decisions Q42, Q43, Q97); GREEN replaces each before its handoff:';
const PASS_LINE =
  'no notImplemented() stub in packages/*/src, packages/tools/*/src or tools/scripts/*.ts';
const USAGE = 'usage: [STUBS=warn|error] node tools/scripts/check-no-stubs.ts';
const BAD_MODE = 'STUBS must be unset, "warn" or "error"; got "eror"';
const STUB = 'export function later(): string {\n  throw notImplemented();\n}\n';
const KERNEL_STUB =
  "import { notImplemented } from '@better-effect/kernel';\nexport function later(): string {\n  return notImplemented();\n}\n";
const DECLARED = 'declare function notImplemented(...unused: readonly unknown[]): Error;';
const ROOT_REEXPORT = "export { notImplemented } from './not-implemented.ts';\n";

afterEach(cleanRoots);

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

describe('tools/check-no-stubs scan', () => {
  it.each([undefined, '', 'warn'])('[SC-01] a stub only warns when STUBS is %s', (stubs) => {
    const root = makeTree({ 'packages/demo/src/a.ts': STUB });
    expect(runCheck(root, stubs)).toEqual({
      status: 0,
      stdout: '',
      stderr: report('warning', ['packages/demo/src/a.ts:2']),
    });
  });

  it('[SC-02] a stub fails the check in error mode', () => {
    const root = makeTree({ 'packages/demo/src/a.ts': STUB });
    expect(runCheck(root, 'error')).toEqual({
      status: 1,
      stdout: '',
      stderr: report('error', ['packages/demo/src/a.ts:2']),
    });
  });

  it('[SC-03] a tree without a stub or without packages passes with STUBS unset and in error mode', () => {
    const clean = makeTree({ 'packages/demo/src/a.ts': 'export const one = 1;\n' });
    const bare = makeTree({ 'README.md': 'nothing here\n' });
    const runs = [clean, bare].flatMap((root) => [runCheck(root), runCheck(root, 'error')]);
    const passed = { status: 0, stdout: `${PASS_LINE}\n`, stderr: '' };
    expect(runs).toEqual([passed, passed, passed, passed]);
  });

  it('[SC-04] tool scripts, nested sources and a package named test are all scanned', () => {
    const root = makeTree({
      'tools/scripts/b.ts': STUB,
      'packages/demo/src/deep/c.ts': STUB,
      'packages/test/src/d.ts': STUB,
    });
    expect(runCheck(root, 'error')).toEqual({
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
    expect(runCheck(root, 'error')).toEqual({ status: 0, stdout: `${PASS_LINE}\n`, stderr: '' });
  });

  it('[SC-06] the check never trips the check itself', () => {
    expect(existsSync(CHECK)).toBe(true);
    const root = makeTree({ 'tools/scripts/keep.ts': 'export const one = 1;\n' });
    copyFileSync(CHECK, path.join(root, 'tools/scripts/check-no-stubs.ts'));
    expect(runCheck(root, 'error')).toEqual({ status: 0, stdout: `${PASS_LINE}\n`, stderr: '' });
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
    expect(runCheck(root, 'error')).toEqual({
      status: 1,
      stdout: '',
      stderr: report('error', ['packages/demo/src/a.ts:2']),
    });
  });

  it('[SC-08] an argument or an unknown mode is refused', () => {
    const root = makeTree({ 'packages/demo/src/a.ts': STUB });
    expect(runCheck(root, undefined, ['--help'])).toEqual({
      status: 2,
      stdout: '',
      stderr: `${USAGE}\n`,
    });
    expect(runCheck(root, 'eror')).toEqual({ status: 2, stdout: '', stderr: `${BAD_MODE}\n` });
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
    expect(runCheck(root, 'error')).toEqual({ status: 0, stdout: `${PASS_LINE}\n`, stderr: '' });
  });

  it('[SC-11] [regression] a call, a renamed re-export and a re-export elsewhere are listed', () => {
    const root = makeTree({
      'packages/kernel/src/index.ts':
        "export { notImplemented as later } from './not-implemented.ts';\n",
      'packages/kernel/src/op.ts': STUB,
      'packages/demo/src/index.ts': ROOT_REEXPORT,
    });
    expect(runCheck(root, 'error')).toEqual({
      status: 1,
      stdout: '',
      stderr: report('error', [
        'packages/demo/src/index.ts:1',
        'packages/kernel/src/index.ts:1',
        'packages/kernel/src/op.ts:2',
      ]),
    });
  });

  it('[SC-12] [regression] a kernel-import stub in cache, cli, lint and tools/scripts is listed with its import line and use line', () => {
    const root = makeTree({
      'packages/cache/src/a.ts': KERNEL_STUB,
      'packages/cli/src/a.ts': KERNEL_STUB,
      'packages/lint/src/a.ts': KERNEL_STUB,
      'tools/scripts/a.ts': KERNEL_STUB,
    });
    expect(runCheck(root, 'error')).toEqual({
      status: 1,
      stdout: '',
      stderr: report('error', [
        'packages/cache/src/a.ts:1',
        'packages/cache/src/a.ts:3',
        'packages/cli/src/a.ts:1',
        'packages/cli/src/a.ts:3',
        'packages/lint/src/a.ts:1',
        'packages/lint/src/a.ts:3',
        'tools/scripts/a.ts:1',
        'tools/scripts/a.ts:3',
      ]),
    });
  });

  it('[SC-26] a stub in a tool package is listed, and its test folder and a nested src folder are not', () => {
    const root = makeTree({
      'packages/tools/x/src/a.ts': STUB,
      'packages/tools/x/src/airlocks/b.ts': STUB,
      'packages/tools/x/test/c.spec.ts': STUB,
      'packages/tools/x/deep/src/d.ts': STUB,
    });
    expect(runCheck(root, 'error')).toEqual({
      status: 1,
      stdout: '',
      stderr: report('error', [
        'packages/tools/x/src/a.ts:2',
        'packages/tools/x/src/airlocks/b.ts:2',
      ]),
    });
  });
});
