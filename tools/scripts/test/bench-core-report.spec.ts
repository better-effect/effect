import { writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { main } from '../../../packages/tools/bench-core/src/index.ts';
import type { ReportFiles } from '../../../packages/tools/bench-core/src/index.ts';
import {
  captureConsole,
  changing,
  cleanFake,
  cleanReport,
  counted,
  failingFiles,
  fileNames,
  gated,
  pausedFailingWrite,
  readCount,
  removeDirectory,
  tempDirectory,
  textFile,
  throwing,
} from './support/bench-core-support.ts';

let temporary = '';
let output = captureConsole();

beforeEach(async () => {
  temporary = await tempDirectory();
  output = captureConsole();
  await writeFile(destination(), 'old report');
});

afterEach(async () => {
  rs.restoreAllMocks();
  await removeDirectory(temporary);
});

function destination(): string {
  return `${temporary}/r.json`;
}

const leftovers = async (): Promise<string[]> =>
  (await fileNames(temporary)).filter((name) => name.startsWith('.r.json-'));

const unpublished = (error: string): string =>
  `could not write ${destination()}: ${error}; this run did not publish its report`;

async function expectNothingPublished(): Promise<void> {
  expect(await textFile(destination())).toBe('old report');
  expect(await leftovers()).toEqual([]);
}

describe('bench-core report files', () => {
  it.each([
    [
      'valid files: exits 0, writes the report, reads each function once',
      async () => {
        const files = counted(failingFiles({}));
        expect(await main(['--out', destination()], { measure: cleanFake().measure, files })).toBe(
          0,
        );
        expect(JSON.parse(await textFile(destination()))).toEqual(cleanReport);
        for (const name of ['mkdtemp', 'writeFile', 'rename', 'rm'] as const) {
          expect(readCount(files, name)).toBe(1);
        }
      },
    ],
    ...(['mkdtemp', 'writeFile', 'rename', 'rm'] as const).map(
      (name) =>
        [
          `a ${name} getter that throws is reported before the first measurement`,
          async () => {
            const measure = cleanFake();
            const files = throwing(failingFiles({}), name);
            expect(await main(['--out', destination()], { measure: measure.measure, files })).toBe(
              2,
            );
            expect(output.stderr).toEqual([
              `ReportFiles.${name}: reading it threw boom; pass a plain object`,
            ]);
            expect(measure.calls).toEqual([]);
            await expectNothingPublished();
          },
        ] as const,
    ),
    [
      'null files are refused',
      async () => {
        const measure = cleanFake();
        const exit = await main(['--out', destination()], {
          measure: measure.measure,
          // @ts-expect-error -- AC 20 checks runtime validation of a non-object files value
          files: null,
        });
        expect(exit).toBe(2);
        expect(output.stderr).toHaveLength(1);
        expect(output.stderr[0]).toMatch(/^ReportFiles\.mkdtemp: reading it threw/);
        expect(measure.calls).toEqual([]);
        await expectNothingPublished();
      },
    ],
    [
      'a string rename is refused',
      async () => {
        const files: ReportFiles = {
          ...failingFiles({}),
          // @ts-expect-error -- AC 20 checks runtime validation of a non-function rename
          rename: 'x',
        };
        expect(await main(['--out', destination()], { measure: cleanFake().measure, files })).toBe(
          2,
        );
        expect(output.stderr).toEqual([
          'ReportFiles.rename must be a function, got string; pass the rename of node:fs/promises',
        ]);
        await expectNothingPublished();
      },
    ],
    ...(['rename', 'rm'] as const).map(
      (name) =>
        [
          `a ${name} that changes between reads uses the first one only`,
          async () => {
            const base = failingFiles({});
            let laterCalled = false;
            const later: ReportFiles[typeof name] = async () => {
              laterCalled = true;
              await Promise.reject(new Error('later function used'));
            };
            const files = counted(changing(base, name, base[name], later));
            expect(
              await main(['--out', destination()], { measure: cleanFake().measure, files }),
            ).toBe(0);
            expect(JSON.parse(await textFile(destination()))).toEqual(cleanReport);
            expect(laterCalled).toBe(false);
            expect(readCount(files, name)).toBe(1);
          },
        ] as const,
    ),
  ])('[BB-20] %s', async (_name, check) => {
    await check();
  });

  it('[BB-21] preserves an old report when rename fails', async () => {
    const files = failingFiles({ rename: new Error('EXDEV') });
    expect(await main(['--out', destination()], { measure: cleanFake().measure, files })).toBe(2);
    expect(output.stderr).toEqual([unpublished('EXDEV')]);
    await expectNothingPublished();
  });

  it('[BB-22] removes a partial temporary report after a write failure', async () => {
    const files = failingFiles({ writeFile: new Error('ENOSPC') });
    expect(await main(['--out', destination()], { measure: cleanFake().measure, files })).toBe(2);
    expect(output.stderr).toEqual([unpublished('ENOSPC')]);
    await expectNothingPublished();
  });

  it('[BB-23] names a temporary directory that could not be removed after a failed rename', async () => {
    const files = failingFiles({ rename: new Error('EXDEV'), rm: new Error('EBUSY') });
    expect(await main(['--out', destination()], { measure: cleanFake().measure, files })).toBe(2);
    expect(output.stderr).toHaveLength(1);
    const match =
      /^could not write .+\/r\.json: EXDEV; this run did not publish its report; also remove (.+\/\.r\.json-[^/]+) by hand \(EBUSY\)$/.exec(
        output.stderr[0] ?? '',
      );
    expect(match).not.toBeNull();
    const directory = match?.[1] ?? '';
    expect(directory.startsWith(`${temporary}/.r.json-`)).toBe(true);
    expect(await leftovers()).toEqual([directory.slice(temporary.length + 1)]);
    expect(await textFile(destination())).toBe('old report');
  });

  it('[BB-24] warns when cleanup fails after a report was published', async () => {
    const files = failingFiles({ rm: new Error('EBUSY') });
    expect(await main(['--out', destination()], { measure: cleanFake().measure, files })).toBe(0);
    expect(JSON.parse(await textFile(destination()))).toEqual(cleanReport);
    expect(output.stderr).toHaveLength(1);
    const match =
      /^wrote .+\/r\.json, but could not remove (.+\/\.r\.json-[^/]+) \(EBUSY\); remove it by hand$/.exec(
        output.stderr[0] ?? '',
      );
    expect(match).not.toBeNull();
    const directory = match?.[1] ?? '';
    expect(directory.startsWith(`${temporary}/.r.json-`)).toBe(true);
    expect(await fileNames(directory)).not.toContain('report.json');
  });

  it('[BB-25] leaves the old report untouched when the temporary folder cannot be created', async () => {
    let removals = 0;
    const base = failingFiles({ mkdtemp: new Error('EACCES') });
    const files: ReportFiles = {
      ...base,
      rm: async (file, options) => {
        removals += 1;
        await base.rm(file, options);
      },
    };
    expect(await main(['--out', destination()], { measure: cleanFake().measure, files })).toBe(2);
    expect(output.stderr).toEqual([unpublished('EACCES')]);
    expect(removals).toBe(0);
    await expectNothingPublished();
  });

  it('[BB-26] replaces an existing report atomically with the default file system', async () => {
    expect(await main(['--out', destination()], { measure: cleanFake().measure })).toBe(0);
    expect(JSON.parse(await textFile(destination()))).toEqual(cleanReport);
    expect(await leftovers()).toEqual([]);
  });

  it('[BB-27] keeps one complete publication when one of two writes fails first', async () => {
    const pauseA = gated('rename');
    const runA = main(['--out', destination()], {
      measure: cleanFake().measure,
      files: pauseA.files,
    });
    await pauseA.reached;
    const partial = failingFiles({ writeFile: new Error('ENOSPC') });
    const runB = main(['--out', destination()], { measure: cleanFake().measure, files: partial });
    expect(await runB).toBe(2);
    pauseA.open();
    expect(await runA).toBe(0);
    expect(output.stderr).toEqual([unpublished('ENOSPC')]);
    expect(JSON.parse(await textFile(destination()))).toEqual(cleanReport);
    expect(await fileNames(temporary)).toEqual(['r.json']);
  });

  it('[BB-28] keeps a published report when another write fails after it', async () => {
    const pauseB = pausedFailingWrite(new Error('ENOSPC'));
    const runB = main(['--out', destination()], {
      measure: cleanFake().measure,
      files: pauseB.files,
    });
    await pauseB.reached;
    const runA = main(['--out', destination()], { measure: cleanFake().measure });
    expect(await runA).toBe(0);
    pauseB.open();
    expect(await runB).toBe(2);
    expect(output.stderr).toEqual([unpublished('ENOSPC')]);
    expect(JSON.parse(await textFile(destination()))).toEqual(cleanReport);
    expect(await fileNames(temporary)).toEqual(['r.json']);
  });
});
