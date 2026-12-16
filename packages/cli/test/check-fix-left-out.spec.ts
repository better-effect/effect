import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCheckCommand } from '../src/check.ts';
import type { CheckAgentHooks } from '../src/check/fix-agent.ts';
import type { FixGenerator } from '../src/check/fix.ts';
import type { ExecResult, Ports } from '../src/ports.ts';
import { PACKAGE_JSON, cleanupProjects, usePipelineTimeout } from './support/check-fix-sites.ts';
import { makeProject, projectInfo, readFileText, realPorts } from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const SOURCES = {
  'src/a.ts': 'export const a = 1;\n',
  'src/b.ts': 'export const b = 2;\n',
  'src/c.ts': 'export const c = 3;\n',
  'src/more/d.ts': 'export const d = 4;\n',
};

const quiet: Ports = {
  ...realPorts,
  exec: {
    run: async (): Promise<ExecResult> => Promise.resolve({ code: 0, stdout: '', stderr: '' }),
  },
};

const appending = (id: string, files: readonly string[]): FixGenerator => ({
  id,
  generate: async (context) =>
    Promise.all(
      files.map(async (file) => ({
        file,
        text: `${(await context.read(file)) ?? ''}// ${id}\n`,
      })),
    ),
});

const leftOut = (file: string, producers: string): string =>
  `check --fix: ${file} (${producers}): not selected, so this edit was not applied. Add the file to the file arguments to apply it.`;

interface Observed {
  readonly dir: string;
  readonly exitCode: number;
  readonly lines: readonly string[];
  readonly report: readonly string[];
}

async function runFix(
  args: readonly string[],
  generators: readonly FixGenerator[],
  answer?: (dir: string) => Promise<string>,
): Promise<Observed> {
  const dir = await makeProject({ 'package.json': PACKAGE_JSON, ...SOURCES });
  const hooks: CheckAgentHooks = {
    env: { PATH: '' },
    generators,
    ...(answer === undefined
      ? {}
      : { interaction: { interactive: true, ask: async () => answer(dir) } }),
  };
  const outcome = await promiseOfOp(
    runCheckCommand(['--fix', ...args], await projectInfo(dir), quiet, hooks),
  );
  const report = outcome.lines.filter(
    (line) => line.startsWith('check --fix:') || line.startsWith('fixed: '),
  );
  return { dir, exitCode: outcome.exitCode, lines: outcome.lines, report };
}

afterAll(cleanupProjects);

describe('check --fix names the edits the selection leaves out', () => {
  usePipelineTimeout();

  it('[LO-01] an edit for an unselected file is named after the fixed lines and not written', async () => {
    const run = await runFix(['--yes', 'src/a.ts'], [appending('mark', ['src/a.ts', 'src/b.ts'])]);

    expect(run.report).toStrictEqual(['fixed: src/a.ts (mark)', leftOut('src/b.ts', 'mark')]);
    await expect(readFileText(run.dir, 'src/b.ts')).resolves.toBe(SOURCES['src/b.ts']);
  });

  it('[LO-02] when every edit is unselected the line follows the no-fixes line', async () => {
    const run = await runFix(['--yes', 'src/a.ts'], [appending('mark', ['src/b.ts'])]);

    expect(run.report).toStrictEqual([
      'check --fix: no mechanical fixes',
      leftOut('src/b.ts', 'mark'),
    ]);
    await expect(readFileText(run.dir, 'src/b.ts')).resolves.toBe(SOURCES['src/b.ts']);
  });

  it('[LO-03] each unselected file gets one line, in file order, with producers in run order', async () => {
    const run = await runFix(
      ['--yes', 'src/a.ts'],
      [
        appending('zeta', ['src/more/d.ts', 'src/c.ts']),
        appending('alpha', ['src/c.ts', 'src/b.ts']),
      ],
    );

    expect(run.report).toStrictEqual([
      'check --fix: no mechanical fixes',
      leftOut('src/b.ts', 'alpha'),
      leftOut('src/c.ts', 'zeta, alpha'),
      leftOut('src/more/d.ts', 'zeta'),
    ]);
  });

  it('[LO-04] a declined confirmation still names the unselected file', async () => {
    const run = await runFix(
      ['src/a.ts'],
      [appending('mark', ['src/a.ts', 'src/b.ts'])],
      async () => Promise.resolve('n'),
    );

    expect(run.report).toStrictEqual([
      'check --fix: no files changed',
      leftOut('src/b.ts', 'mark'),
    ]);
    await expect(readFileText(run.dir, 'src/a.ts')).resolves.toBe(SOURCES['src/a.ts']);
  });

  it('[LO-05] a selected file that changed after the fixes were computed still names the unselected file', async () => {
    const run = await runFix(
      ['src/a.ts'],
      [appending('mark', ['src/a.ts', 'src/b.ts'])],
      async (dir) => {
        await appendFile(join(dir, 'src/a.ts'), 'export const later = 5;\n');
        return 'y';
      },
    );

    expect(run.report).toStrictEqual([
      'check --fix: src/a.ts changed after the fixes were computed; no files changed. Run better-effect check --fix again.',
      leftOut('src/b.ts', 'mark'),
    ]);
  });

  it('[LO-06] a run without file arguments prints no left-out line [regression]', async () => {
    const run = await runFix(['--yes'], [appending('mark', ['src/a.ts', 'src/b.ts'])]);

    expect(run.report).toStrictEqual(['fixed: src/a.ts (mark)', 'fixed: src/b.ts (mark)']);
  });

  it('[LO-07] a selection that covers every edit prints no left-out line [regression]', async () => {
    const run = await runFix(['--yes', 'src'], [appending('mark', ['src/a.ts', 'src/more/d.ts'])]);

    expect(run.report).toStrictEqual(['fixed: src/a.ts (mark)', 'fixed: src/more/d.ts (mark)']);
  });

  it('[LO-08] a refused file argument prints only the refusal and exits 2 [regression]', async () => {
    const run = await runFix(
      ['--yes', 'src/missing.ts'],
      [appending('mark', ['src/a.ts', 'src/b.ts'])],
    );

    expect(run.lines).toStrictEqual([
      'check --fix: src/missing.ts does not exist; nothing was written',
    ]);
    expect(run.exitCode).toBe(2);
    await expect(readFileText(run.dir, 'src/a.ts')).resolves.toBe(SOURCES['src/a.ts']);
  });
});
