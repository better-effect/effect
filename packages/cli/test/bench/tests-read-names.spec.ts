import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runTests } from '../../src/bench/tests.ts';
import type { Worktree } from '../../src/bench/types.ts';
import type { Exec, ExecResult, Ports } from '../../src/ports.ts';
import { cleanupProjects, makeProject, realPorts } from '../support/project.ts';
import { promiseOfOp } from '../../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

function reporting(report: unknown): Ports {
  const stdout = JSON.stringify(report);
  const exec: Exec = {
    run: async (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout, stderr: '' }),
  };
  return { ...realPorts, exec };
}

async function packageRoot(script: string): Promise<string> {
  return makeProject({ 'package.json': JSON.stringify({ scripts: { test: script } }) });
}

async function idsOf(root: string, report: unknown): Promise<readonly string[]> {
  const side: Worktree = { path: root, gitSha: 'aaa111' };
  const run = await promiseOfOp(runTests(side, 1, reporting(report)));
  return run.cases.map(({ id }) => id);
}

describe('bench test report names', () => {
  it('[bench-tests-names] [regression] an empty full name falls back to the title in the jest shape', async () => {
    const root = await packageRoot('jest');
    const assertionResults = [{ fullName: '', title: 'titled', status: 'passed' }];
    const report = { testResults: [{ name: join(root, 'a.test.ts'), assertionResults }] };
    expect(await idsOf(root, report)).toEqual(['a.test.ts > titled']);
  });

  it('[bench-tests-names] [regression] an empty full name falls back to the name in the rstest shape', async () => {
    const root = await packageRoot('rstest run');
    const results = [{ fullName: '', name: 'named', status: 'pass' }];
    const report = { files: [{ testPath: 'a.spec.ts', results }] };
    expect(await idsOf(root, report)).toEqual(['a.spec.ts > named']);
  });
});
