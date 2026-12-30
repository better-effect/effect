import { panic } from '@better-effect/core';
import { spawnSync } from 'node:child_process';
import { realpathSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { messagesOf } from '../scripts/dist-scan-gate.ts';
import { demoRoot, removeRoots } from './support/dist-scan-demo.ts';
import type { Run } from './support/dist-scan-demo.ts';

const GATE = path.resolve(import.meta.dirname, '../scripts/dist-scan-gate.ts');
const RUN_TIMEOUT_MS = 30_000;
const CASE_TIMEOUT_MS = 75_000;
const USAGE = 'usage: dist-scan-gate.ts <project>';
const CLEAN_SOURCE = 'export const answer = 42;\n';
const AWAIT_SOURCE = 'await Promise.resolve();\nexport {};\n';
const STACK_LINE = /^\s+at /m;
const SOURCE_CONDITION = '--conditions=@better-effect/source';

function runGate(root: string, args: readonly string[]): Run {
  const run = spawnSync(process.execPath, [SOURCE_CONDITION, GATE, ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: RUN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  if (run.error !== undefined) panic(run.error);
  return { status: run.status, stdout: run.stdout, stderr: run.stderr };
}

const linesOf = (text: string): readonly string[] => text.split('\n').filter((line) => line !== '');

const startingWith = (run: Run, start: string): readonly string[] =>
  linesOf(run.stderr).filter((line) => line.startsWith(start));

afterEach(removeRoots);

describe('dist-scan-gate', () => {
  it(
    '[DG-01] a clean build passes (valid)',
    () => {
      const run = runGate(demoRoot({ files: { 'dist/index.js': CLEAN_SOURCE } }), ['demo']);
      expect(run).toStrictEqual({ status: 0, stdout: 'dist scan demo: 0 findings\n', stderr: '' });
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-02] a top-level await in a sub-folder is a finding (invalid)',
    () => {
      const source =
        'const first = 1;\nconst second = 2;\nawait Promise.resolve(first + second);\n';
      const run = runGate(demoRoot({ files: { 'dist/nested/x.js': source } }), ['demo']);
      expect(run.status).toBe(1);
      expect(
        startingWith(run, 'packages/demo/dist/nested/x.js:3: be/no-top-level-await:'),
      ).toHaveLength(1);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-03] a "using" declaration is a finding (invalid)',
    () => {
      const source =
        'export function read(open) {\n  using handle = open();\n  return handle;\n}\n';
      const run = runGate(demoRoot({ files: { 'dist/index.js': source } }), ['demo']);
      expect(run.status).toBe(1);
      const found = startingWith(run, 'packages/demo/dist/index.js:2:');
      expect(found).toHaveLength(1);
      expect(found[0]).toContain('using');
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-04] findings in two files are each printed and counted (invalid)',
    () => {
      const files = { 'dist/first.js': AWAIT_SOURCE, 'dist/second.js': AWAIT_SOURCE };
      const run = runGate(demoRoot({ files }), ['demo']);
      expect(run.status).toBe(1);
      expect(startingWith(run, 'packages/demo/dist/first.js:1:')).toHaveLength(1);
      expect(startingWith(run, 'packages/demo/dist/second.js:1:')).toHaveLength(1);
      expect(linesOf(run.stderr)).toHaveLength(2);
      expect(run.stdout).toBe('dist scan demo: 2 findings\n');
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-05] a package without a dist folder fails (invalid)',
    () => {
      const run = runGate(demoRoot(), ['demo']);
      expect(run.status).toBe(1);
      expect(startingWith(run, 'packages/demo/dist:1: be/no-dist:')).toHaveLength(1);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-06] a package that declares side effects fails (invalid)',
    () => {
      const root = demoRoot({ sideEffects: true, files: { 'dist/index.js': CLEAN_SOURCE } });
      const run = runGate(root, ['demo']);
      expect(run.status).toBe(1);
      expect(startingWith(run, 'packages/demo/package.json:1: be/side-effects:')).toHaveLength(1);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-07] a wrong number of arguments is a usage error (invalid)',
    () => {
      const root = demoRoot({ files: { 'dist/index.js': CLEAN_SOURCE } });
      for (const args of [[], ['demo', 'demo']]) {
        const run = runGate(root, args);
        expect(run.status).toBe(2);
        expect(run.stderr).toContain(USAGE);
      }
    },
    CASE_TIMEOUT_MS * 2,
  );

  it(
    '[DG-08] an unknown project is named (invalid)',
    () => {
      const run = runGate(demoRoot(), ['ghost']);
      expect(run.status).toBe(2);
      expect(run.stderr).toContain('ghost: no packages/ghost/package.json');
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-09] a scan that cannot finish says why, without a stack trace (exceptional)',
    () => {
      const root = demoRoot({ files: { 'dist/index.js': CLEAN_SOURCE } });
      const dist = path.join(root, 'packages/demo/dist');
      symlinkSync(path.join(dist, 'index.js'), path.join(dist, 'link.js'));
      const run = runGate(root, ['demo']);
      expect(run.status).toBe(2);
      expect(run.stderr).toContain('dist scan: dist/link.js is a symbolic link');
      expect(run.stderr).not.toMatch(STACK_LINE);
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-10] findings go to stderr and the summary to stdout (invalid)',
    () => {
      const run = runGate(demoRoot({ files: { 'dist/index.js': AWAIT_SOURCE } }), ['demo']);
      expect(run.status).toBe(1);
      expect(linesOf(run.stderr)).toHaveLength(1);
      expect(
        startingWith(run, 'packages/demo/dist/index.js:1: be/no-top-level-await:'),
      ).toHaveLength(1);
      expect(run.stdout).toBe('dist scan demo: 1 findings\n');
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-12] [regression] no argument prints the usage line and nothing else (invalid)',
    () => {
      const run = runGate(demoRoot({ files: { 'dist/index.js': CLEAN_SOURCE } }), []);
      expect(run).toStrictEqual({ status: 2, stdout: '', stderr: `${USAGE}\n` });
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-13] [regression] an unknown project is the only line printed (invalid)',
    () => {
      const run = runGate(demoRoot(), ['ghost']);
      expect(run).toStrictEqual({
        status: 2,
        stdout: '',
        stderr: 'ghost: no packages/ghost/package.json\n',
      });
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-14] [regression] a symbolic link is refused with one line (exceptional)',
    () => {
      const root = demoRoot({ files: { 'dist/index.js': CLEAN_SOURCE } });
      const dist = path.join(root, 'packages/demo/dist');
      symlinkSync(path.join(dist, 'index.js'), path.join(dist, 'link.js'));
      const run = runGate(root, ['demo']);
      expect(run).toStrictEqual({
        status: 2,
        stdout: '',
        stderr:
          'dist scan: dist/link.js is a symbolic link; replace it with the real file or folder\n',
      });
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[DG-15] a failure with a cause prints each message once, outermost first, and skips a cause the outer message already contains (exceptional)',
    () => {
      const root = realpathSync(demoRoot({ files: { 'dist/index.js': CLEAN_SOURCE } }));
      const loop = path.join(root, 'packages/demo/dist/loop.js');
      symlinkSync(loop, loop);
      const run = runGate(root, ['demo']);
      expect(run).toStrictEqual({
        status: 2,
        stdout: '',
        stderr: `dist scan: cannot inspect dist/loop.js\nentryKind ${loop} failed: ELOOP: too many symbolic links encountered, stat '${loop}'\n`,
      });
    },
    CASE_TIMEOUT_MS,
  );

  it('[DG-15] a cause is dropped only when an outer message equals it or ends with it after a colon and a space', () => {
    expect(
      messagesOf(new Error('read failed: ENOENT', { cause: new Error('ENOENT') })),
    ).toStrictEqual(['read failed: ENOENT']);
    expect(messagesOf(new Error('same', { cause: new Error('same') }))).toStrictEqual(['same']);
  });

  it('[DG-15] a cause that is only a substring of an outer message, or empty, is still printed (invalid)', () => {
    expect(messagesOf(new Error('open failed', { cause: new Error('open') }))).toStrictEqual([
      'open failed',
      'open',
    ]);
    expect(messagesOf(new Error('cannot inspect', { cause: new Error('') }))).toStrictEqual([
      'cannot inspect',
      '',
    ]);
  });

  it('[DG-15] a thrown value that is not an Error prints as text (exceptional)', () => {
    expect(messagesOf('plain')).toStrictEqual(['plain']);
  });
});
