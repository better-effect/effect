import { mkdir, realpath, symlink, writeFile } from 'node:fs/promises';
import { basename, join, sep } from 'node:path';
import { NamedError } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { checkDuplicates } from '../src/check/jscpd.ts';
import type { JscpdOutcome } from '../src/check/jscpd.ts';
import type { Fs, Ports } from '../src/ports.ts';
import type { CheckFinding } from '../src/types.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  realPorts,
  PIPELINE_TEST_TIMEOUT_MS,
} from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

const UNKNOWN_SHAPE = 'unknown shape';

const COPIED = [
  'export function totalOf(items: readonly { price: number; count: number }[]): number {',
  '  let total = 0;',
  '  for (const item of items) {',
  '    const line = item.price * item.count;',
  '    if (line > 0) {',
  '      total += line;',
  '    }',
  '  }',
  '  return Math.round(total * 100) / 100;',
  '}',
  '',
].join('\n');

const LIBRARY: Readonly<Record<string, string>> = Object.freeze({
  'package.json': JSON.stringify({ name: 'shop', workspaces: ['libs/*'] }),
  'libs/airlocks/src/a.ts': COPIED,
  'libs/airlocks/src/b.ts': COPIED,
});

const APP: Readonly<Record<string, string>> = Object.freeze({
  'src/a.ts': COPIED,
  'src/b.ts': COPIED,
});

class RealpathError extends NamedError('RealpathError')<{ readonly message: string }> {}

function argAfter(args: readonly string[], flag: string): string {
  const index = args.indexOf(flag);
  return args[index + 1] ?? '';
}

function reportingPorts(report: unknown, fs: Fs = realPorts.fs): Ports {
  return {
    ...realPorts,
    fs,
    exec: {
      run: async (_command, args) => {
        const output = argAfter(args, '--output');
        await mkdir(output, { recursive: true });
        await writeFile(join(output, 'jscpd-report.json'), JSON.stringify(report));
        return { code: 0, stdout: '', stderr: '' };
      },
    },
  };
}

async function outcomeFor(
  reportOf: (dir: string) => unknown,
): Promise<{ outcome: JscpdOutcome; dir: string }> {
  const dir = await makeProject({ 'src/a.ts': 'export const value = 1;\n' });
  const ports = reportingPorts(reportOf(dir));
  return { outcome: await valueOfOp(checkDuplicates(await projectInfo(dir), ports)), dir };
}

const side = (dir: string, file: string, start: number, end: number): unknown => ({
  name: join(dir, file),
  startLoc: { line: start },
  endLoc: { line: end },
});

const cloneIn = (folder: string): unknown => ({
  duplicates: [
    { lines: 10, firstFile: side(folder, 'a.ts', 1, 10), secondFile: side(folder, 'b.ts', 1, 10) },
  ],
});

function findingIn(folder: string): CheckFinding {
  const path = folder.split(sep).join('/');
  return {
    rule: 'jscpd/duplicate',
    file: `${path}/a.ts`,
    line: 1,
    message: `Duplicated code (10 lines): ${path}/a.ts:1-10 repeats ${path}/b.ts:1-10. Move the block into one shared function and call it from both places.`,
  };
}

async function linkTo(dir: string, name: string): Promise<string> {
  const link = join(await makeProject({}), name);
  await symlink(dir, link);
  return link;
}

async function duplicatesIn(cwd: string, ports: Ports): Promise<readonly CheckFinding[]> {
  const outcome = await valueOfOp(checkDuplicates(await projectInfo(cwd), ports));
  expect(outcome.unavailable).toStrictEqual([]);
  return outcome.duplicates;
}

describe('[check/jscpd] report shape', () => {
  it('[JD-01] [regression] a report whose duplicates is not a list gives one unknown-shape note', async () => {
    for (const report of [{ duplicates: 'none' }, { duplicates: {} }, {}]) {
      const { outcome } = await outcomeFor(() => report);
      expect(outcome.duplicates).toStrictEqual([]);
      expect(outcome.unavailable).toHaveLength(1);
      expect(outcome.unavailable[0]?.rule).toBe('jscpd/unavailable');
      expect(outcome.unavailable[0]?.message).toContain(UNKNOWN_SHAPE);
    }
  });

  it('[JD-02] [regression] a list with one clone and one entry that is not a record gives one finding', async () => {
    const { outcome } = await outcomeFor((dir) => ({
      duplicates: [
        'x',
        {
          firstFile: side(dir, 'src/a.ts', 3, 12),
          secondFile: side(dir, 'src/b.ts', 20, 29),
        },
      ],
    }));
    expect(outcome.unavailable).toStrictEqual([]);
    expect(outcome.duplicates).toHaveLength(1);
    expect(outcome.duplicates[0]?.rule).toBe('jscpd/duplicate');
    expect(outcome.duplicates[0]?.file).toBe('src/a.ts');
    expect(outcome.duplicates[0]?.line).toBe(3);
  });

  it('[JD-03] [regression] an empty list gives no duplicates and no note', async () => {
    const { outcome } = await outcomeFor(() => ({ duplicates: [] }));
    expect(outcome.duplicates).toStrictEqual([]);
    expect(outcome.unavailable).toStrictEqual([]);
  });
});

describe('[check/jscpd] working folder behind a link', () => {
  it('[JD-04] a duplicate in the library names project paths behind a link of any name', async () => {
    const dir = await makeProject(LIBRARY);
    const report = cloneIn(join(await realpath(dir), 'libs/airlocks/src'));
    for (const name of ['linked', basename(dir)]) {
      const link = await linkTo(dir, name);
      expect(await duplicatesIn(link, reportingPorts(report))).toStrictEqual([
        findingIn('libs/airlocks/src'),
      ]);
    }
  });

  it(
    '[JD-05] the real detector behind a link names project paths for the library',
    async () => {
      const dir = await makeProject(LIBRARY);
      const found = await duplicatesIn(await linkTo(dir, 'linked'), realPorts);
      const paths = Array.from(
        (found[0]?.message ?? '').matchAll(/(\S+):\d+-\d+/gu),
        (match) => match[1] ?? '',
      );
      expect(paths.toSorted()).toStrictEqual(['libs/airlocks/src/a.ts', 'libs/airlocks/src/b.ts']);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it('[JD-06] [regression] a single app keeps its paths, direct and behind a link of the same name', async () => {
    const dir = await makeProject(APP);
    const report = cloneIn(join(await realpath(dir), 'src'));
    for (const cwd of [dir, await linkTo(dir, basename(dir))]) {
      expect(await duplicatesIn(cwd, reportingPorts(report))).toStrictEqual([findingIn('src')]);
    }
  });

  it('[JD-07] a file outside the project keeps its absolute path', async () => {
    const dir = await makeProject(APP);
    const sibling = join(`${await realpath(dir)}-copy`, 'src');
    const namesake = join(sep, 'elsewhere', basename(dir), 'src');
    for (const folder of [sibling, namesake]) {
      expect(await duplicatesIn(dir, reportingPorts(cloneIn(folder)))).toStrictEqual([
        findingIn(folder),
      ]);
    }
  });

  it('[JD-08] [regression] a root that cannot be resolved keeps the finding with the reported path', async () => {
    const dir = await makeProject(APP);
    const folder = join(await realpath(dir), 'src');
    const link = await linkTo(dir, 'linked');
    const rejecting: Fs = {
      ...realPorts.fs,
      realpath: async (path) =>
        Promise.reject(new RealpathError({ message: `cannot resolve: ${path}` })),
    };
    const missing: Fs = { ...realPorts.fs, realpath: undefined };
    for (const fs of [rejecting, missing]) {
      expect(await duplicatesIn(link, reportingPorts(cloneIn(folder), fs))).toStrictEqual([
        findingIn(folder),
      ]);
    }
  });

  it('[JD-09] a single app behind a link of another name gives project paths', async () => {
    const dir = await makeProject(APP);
    const report = cloneIn(join(await realpath(dir), 'src'));
    const link = await linkTo(dir, 'linked');
    expect(await duplicatesIn(link, reportingPorts(report))).toStrictEqual([findingIn('src')]);
  });
});
