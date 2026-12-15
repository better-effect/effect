import { relative } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand } from '../src/check.ts';
import type { CheckAgentHooks } from '../src/check/fix-agent.ts';
import { nodeFs } from '../src/airlocks/node.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const PACKAGE = JSON.stringify({
  name: 'fixture',
  dependencies: { '@better-effect/core': '1.0.0' },
});

const DURATION_SOURCE = [
  "import { op } from '@better-effect/core';",
  "export const nap = op<{ errors: never }>('nap')(async ({ sleep }) => {",
  "  await sleep('5 seconds');",
  '});',
  '',
].join('\n');

const NO_FIXES = 'check --fix: no mechanical fixes';
const INTERNAL_ERROR_CODE = 7;

const quietExec = {
  run: async (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
};

afterAll(cleanupProjects);

interface Observed {
  readonly reads: string[][];
  readonly questions: string[];
}

async function observe(
  files: Readonly<Record<string, string>>,
  args: readonly string[],
): Promise<Observed> {
  const dir = await makeProject({ 'package.json': PACKAGE, ...files });
  const seen: string[] = [];
  const ports: Ports = {
    ...realPorts,
    exec: quietExec,
    fs: {
      ...nodeFs,
      readText: async (path) => {
        seen.push(relative(dir, path).replaceAll('\\', '/'));
        return nodeFs.readText(path);
      },
    },
  };
  const reads: string[][] = [];
  const questions: string[] = [];
  const hooks: CheckAgentHooks = {
    env: { PATH: '' },
    interaction: {
      interactive: true,
      ask: async (question) => {
        questions.push(question);
        reads.push([...seen].toSorted());
        return Promise.resolve('n');
      },
    },
  };
  await promiseOfOp(runCheckCommand(args, await projectInfo(dir), ports, hooks));
  return { reads, questions };
}

describe('check --fix step 1 offers only the scope', { timeout: PIPELINE_TEST_TIMEOUT_MS }, () => {
  it('[CFS-01] a scoped step 1 offers only the named file', async () => {
    const seen = await observe({ 'src/a.ts': DURATION_SOURCE, 'src/b.ts': DURATION_SOURCE }, [
      '--fix',
      'src/a.ts',
    ]);

    expect(seen.reads).toStrictEqual([['src/a.ts', 'src/b.ts', 'tsconfig.json']]);
    expect(seen.questions).toStrictEqual([
      '  src/a.ts (lint)\nApply mechanical fixes to 1 files? [y/N] ',
    ]);
  });

  it('[CFS-02] a folder scope offers each file below the folder once', async () => {
    const seen = await observe(
      {
        'src/one/a.ts': DURATION_SOURCE,
        'src/one/deep/c.ts': DURATION_SOURCE,
        'src/two/b.ts': DURATION_SOURCE,
      },
      ['--fix', 'src/one', 'src/one/a.ts'],
    );

    expect(seen.reads).toStrictEqual([
      ['src/one/a.ts', 'src/one/deep/c.ts', 'src/two/b.ts', 'tsconfig.json'],
    ]);
    expect(seen.questions).toStrictEqual([
      '  src/one/a.ts (lint)\n  src/one/deep/c.ts (lint)\nApply mechanical fixes to 2 files? [y/N] ',
    ]);
  });

  const EMPTY_SCOPES: readonly (readonly [string, string])[] = [
    ['notes', 'a folder that holds only a text file'],
    ['dist', 'an ignored folder'],
    ['README.md', 'a README.md'],
  ];
  for (const [scope, title] of EMPTY_SCOPES) {
    it(`[CFS-03] [regression] ${title} writes nothing and does not fail`, async () => {
      const files = {
        'src/a.ts': DURATION_SOURCE,
        'notes/todo.txt': 'buy milk\n',
        'dist/out.ts': DURATION_SOURCE,
        'README.md': '# fixture\n',
      };
      const dir = await makeProject({ 'package.json': PACKAGE, ...files });
      const outcome = await promiseOfOp(
        runCheckCommand(
          ['--fix', '--yes', scope],
          await projectInfo(dir),
          { ...realPorts, exec: quietExec },
          { env: { PATH: '' } },
        ),
      );

      expect(outcome.lines[0]).toBe(NO_FIXES);
      expect(outcome.exitCode).not.toBe(INTERNAL_ERROR_CODE);
      for (const [file, text] of Object.entries(files)) {
        await expect(readFileText(dir, file)).resolves.toBe(text);
      }
    });
  }
});
