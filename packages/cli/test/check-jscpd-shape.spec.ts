import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { checkDuplicates } from '../src/check/jscpd.ts';
import type { JscpdOutcome } from '../src/check/jscpd.ts';
import type { Ports } from '../src/ports.ts';
import { cleanupProjects, makeProject, projectInfo, realPorts } from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const UNKNOWN_SHAPE = 'unknown shape';

function argAfter(args: readonly string[], flag: string): string {
  const index = args.indexOf(flag);
  return args[index + 1] ?? '';
}

async function outcomeFor(
  reportOf: (dir: string) => unknown,
): Promise<{ outcome: JscpdOutcome; dir: string }> {
  const dir = await makeProject({ 'src/a.ts': 'export const value = 1;\n' });
  const ports: Ports = {
    ...realPorts,
    exec: {
      run: async (_command, args) => {
        const output = argAfter(args, '--output');
        await mkdir(output, { recursive: true });
        await writeFile(join(output, 'jscpd-report.json'), JSON.stringify(reportOf(dir)));
        return { code: 0, stdout: '', stderr: '' };
      },
    },
  };
  return { outcome: await promiseOfOp(checkDuplicates(await projectInfo(dir), ports)), dir };
}

const side = (dir: string, file: string, start: number, end: number): unknown => ({
  name: join(dir, file),
  startLoc: { line: start },
  endLoc: { line: end },
});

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
