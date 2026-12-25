import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { DEFAULT_REQUEST_EXECUTOR, REQUEST_BRANCH_PREFIX } from '@better-effect/zf-model';
import type { RemoteUnit } from '@better-effect/zf-ports';
import { requestMessageOf, requestRunsOf } from '../src/ci-request-log.ts';
import { GATE_STEP_PREFIX } from '../src/ci-trust.ts';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const TEXT = readFileSync(path.join(ROOT, DEFAULT_REQUEST_EXECUTOR.workflow), 'utf8');
const SCRIPT_INDENT = 10;
const TEST_TIMEOUT_MS = 60_000;
const BED = mkdtempSync(path.join(tmpdir(), 'zf-runner-tests-'));
const RSTEST = 'node_modules/@rstest/core/bin/rstest.js';

afterAll(() => {
  rmSync(BED, { recursive: true, force: true });
});

function scriptOf(text: string): string {
  const [, script = ''] = text.split(
    '      - name: Runner tests\n        shell: bash\n        run: |\n',
  );
  return script
    .split('\n')
    .map((line) => line.slice(SCRIPT_INDENT))
    .join('\n');
}

function put(file: string, text: string, program = false): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  if (program) chmodSync(file, 0o755);
}

function ranOn(units: readonly RemoteUnit[], website = false): string {
  const tree = mkdtempSync(path.join(BED, 'tree-'));
  const bin = path.join(tree, 'bin');
  put(path.join(tree, 'message'), requestMessageOf({ issue: 7, units, website }));
  put(path.join(bin, 'git'), `#!/bin/sh\ncat '${tree}/message'\n`, true);
  put(path.join(bin, 'timeout'), '#!/bin/sh\nshift 2\nexec "$@"\n', true);
  put(
    path.join(bin, 'pnpm'),
    '#!/bin/sh\necho "nx $*"\ncase "$*" in *slow*) exit 124 ;; *sync*) exit 1 ;; esac\n',
    true,
  );
  put(
    path.join(tree, RSTEST),
    `console.log(process.cwd() + ' ' + process.argv.slice(2).join(' '));
     process.stdout.write('10%\\rrunner-test-end: 1 0\\nrunner-test-end: 1 0\\n::error::x\\n');
     process.stderr.write('no newline at the end');
     process.exitCode = 3;\n`,
  );
  put(path.join(tree, 'packages/a/package.json'), '{}');
  put(path.join(tree, 'packages/a/rstest.e2e.config.ts'), '');
  put(path.join(tree, 'packages/a/test/x.spec.ts'), '');
  put(path.join(tree, 'packages/a/test/y.e2e.spec.ts'), '');
  const done = spawnSync(
    'bash',
    ['--noprofile', '--norc', '-eo', 'pipefail', '-c', scriptOf(TEXT)],
    {
      cwd: tree,
      encoding: 'utf8',
      env: { PATH: `${bin}:${process.env['PATH'] ?? ''}`, LC_ALL: 'C' },
    },
  );
  expect(done.stderr).toBe('');
  expect(done.status).toBe(0);
  return done.stdout;
}

describe('the workflow of the session tests: unit tests generated from this BDD description: Given the workflow file that the executor of session requests starts, When its script runs the lines of a commit message, Then the log gives the exit code and the output of each spec and target (RTW-01), a test that prints a mark after a carriage return changes nothing (RTW-02), a missing spec, a late target and a failed sync are named (RTW-03); When its text is read, Then the token only reads, there is no secret, no write of a cache, one trigger and no step with the name of a gate (RTW-04), and a newer push cancels the older run, which has a time limit (RTW-05)', () => {
  it(
    '[RTW-01] each spec runs in the folder of its project and each target from the root (valid)',
    () => {
      const units: readonly RemoteUnit[] = [
        { kind: 'spec', path: 'packages/a/test/y.e2e.spec.ts' },
        { kind: 'target', project: 'cli', target: 'test' },
      ];
      const runs = requestRunsOf(ranOn(units), units.length);
      expect(runs).toMatchObject([
        {
          code: 3,
          cwd: 'packages/a',
          line: `node ${RSTEST} run --reporter=md --passWithNoTests=false --config rstest.e2e.config.ts test/y.e2e.spec.ts`,
        },
        { code: 0, cwd: '.', line: 'pnpm nx run cli:test --output-style=static' },
      ]);
      expect(runs?.[1]?.output).toContain('nx nx run cli:test --output-style=static\n');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    '[RTW-02] a mark that a test prints stays text, also after a carriage return (invalid)',
    () => {
      const units: readonly RemoteUnit[] = [{ kind: 'spec', path: 'packages/a/test/x.spec.ts' }];
      const log = ranOn(units);
      expect(log).toMatch(/^::stop-commands::[0-9a-f]{32}\n/u);
      const [run] = requestRunsOf(log, 1) ?? [];
      expect(run?.code).toBe(3);
      expect(run?.output).toContain(
        '10%\nrunner-test-end: 1 0\nrunner-test-end: 1 0\n::error::x\n',
      );
      expect(run?.output).toContain('no newline at the end\n');
    },
    TEST_TIMEOUT_MS,
  );

  it(
    '[RTW-03] a missing spec and a late target have no code, and a failed sync does not stop the runs (exceptional)',
    () => {
      const units: readonly RemoteUnit[] = [
        { kind: 'spec', path: 'packages/a/test/none.spec.ts' },
        { kind: 'target', project: 'slow', target: 'test' },
      ];
      const log = ranOn(units, true);
      expect(log).toContain('| nx nx run website:sync\n');
      expect(requestRunsOf(log, 2)).toMatchObject([
        { code: undefined, note: 'not run: the spec does not exist there' },
        { code: undefined, note: 'not run: the command did not end in 10 minutes' },
      ]);
    },
    TEST_TIMEOUT_MS,
  );

  it('[RTW-04] the token only reads, and no secret, no cache write and no other event is there (invalid)', () => {
    expect(TEXT).toMatch(/^permissions:\n {2}contents: read\n\n/mu);
    expect(TEXT).not.toMatch(/: write|secrets\.|pull_request|workflow_dispatch|actions\/cache@/u);
    expect(TEXT).toContain(`  push:\n    branches: ['${REQUEST_BRANCH_PREFIX}**']\n`);
    expect(TEXT).toContain('persist-credentials: false');
    expect(TEXT).toContain('package-manager-cache: false');
    expect(/^on:\n(?: .*\n)+/mu.exec(TEXT)?.[0]).toBe(
      `on:\n  push:\n    branches: ['${REQUEST_BRANCH_PREFIX}**']\n`,
    );
    expect(TEXT.match(/^ *permissions:/gmu)).toHaveLength(1);
    expect(TEXT).not.toContain(GATE_STEP_PREFIX);
  });

  it('[RTW-05] a newer push of the branch cancels the older run, and the job has a time limit (valid)', () => {
    expect(TEXT).toContain(
      'concurrency:\n  group: runner-tests-${{ github.ref }}\n  cancel-in-progress: true\n',
    );
    expect(TEXT).toMatch(/^ {4}timeout-minutes: 20$/mu);
  });
});
