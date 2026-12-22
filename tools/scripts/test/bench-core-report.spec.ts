import { writeFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import { main } from '../../../packages/tools/bench-core/src/index.ts';
import type { ReportFiles } from '../../../packages/tools/bench-core/src/index.ts';
import {
  changing,
  cleanFake,
  counted,
  failingFiles,
  fileNames,
  gated,
  readCount,
  removeDirectory,
  tempDirectory,
  textFile,
  throwing,
} from './support/bench-core-support.ts';

let temporary = '';

beforeEach(async () => {
  temporary = await tempDirectory();
});

afterEach(async () => {
  await removeDirectory(temporary);
});

const destination = (): string => `${temporary}/r.json`;

describe('bench-core report files', () => {
  it('[BB-20] reads each report file function once before measuring', async () => {
    const files = counted(failingFiles({}));
    const measure = cleanFake();
    await main(['--out', destination()], { measure: measure.measure, files });
    expect(readCount(files, 'mkdtemp')).toBe(1);
    expect(readCount(files, 'writeFile')).toBe(1);
    expect(readCount(files, 'rename')).toBe(1);
    expect(readCount(files, 'rm')).toBe(1);

    for (const name of ['mkdtemp', 'writeFile', 'rename', 'rm'] as const) {
      const noMeasure = cleanFake();
      expect(
        await main(['--out', destination()], {
          measure: noMeasure.measure,
          files: throwing(failingFiles({}), name),
        }),
      ).toBe(2);
      expect(noMeasure.calls).toEqual([]);
    }

    expect(
      await main(['--out', destination()], {
        measure: cleanFake().measure,
        // @ts-expect-error -- AC 20 checks runtime validation of a non-object files value
        files: null,
      }),
    ).toBe(2);
    const wrongRename: ReportFiles = {
      ...failingFiles({}),
      // @ts-expect-error -- AC 20 checks runtime validation of a non-function rename
      rename: 'x',
    };
    expect(
      await main(['--out', destination()], { measure: cleanFake().measure, files: wrongRename }),
    ).toBe(2);

    const base = failingFiles({});
    const changingFiles = changing(base, 'rename', base.rename, async () => {
      await Promise.reject(new Error('later function used'));
    });
    expect(
      await main(['--out', destination()], { measure: cleanFake().measure, files: changingFiles }),
    ).toBe(0);
  });

  it('[BB-21] preserves an old report when rename fails', async () => {
    await writeFile(destination(), 'old report');
    expect(
      await main(['--out', destination()], {
        measure: cleanFake().measure,
        files: failingFiles({ rename: new Error('EXDEV') }),
      }),
    ).toBe(2);
    expect(await textFile(destination())).toBe('old report');
    expect((await fileNames(temporary)).some((name) => name.startsWith('.r.json-'))).toBe(false);
  });

  it('[BB-22] removes a partial temporary report after a write failure', async () => {
    await writeFile(destination(), 'old report');
    const files: ReportFiles = {
      ...failingFiles({}),
      writeFile: async (file) => {
        await writeFile(file, '{"vers');
        return panic(new Error('ENOSPC'));
      },
    };
    expect(await main(['--out', destination()], { measure: cleanFake().measure, files })).toBe(2);
    expect(await textFile(destination())).toBe('old report');
    expect((await fileNames(temporary)).some((name) => name.startsWith('.r.json-'))).toBe(false);
  });

  it('[BB-23] names a temporary directory that could not be removed after a failed rename', async () => {
    await writeFile(destination(), 'old report');
    const files = failingFiles({ rename: new Error('EXDEV'), rm: new Error('EBUSY') });
    expect(await main(['--out', destination()], { measure: cleanFake().measure, files })).toBe(2);
    expect(await textFile(destination())).toBe('old report');
  });

  it('[BB-24] warns when cleanup fails after a report was published', async () => {
    await writeFile(destination(), 'old report');
    expect(
      await main(['--out', destination()], {
        measure: cleanFake().measure,
        files: failingFiles({ rm: new Error('EBUSY') }),
      }),
    ).toBe(0);
    expect(JSON.parse(await textFile(destination()))).toMatchObject({ version: 1 });
  });

  it('[BB-25] leaves the old report untouched when the temporary folder cannot be created', async () => {
    await writeFile(destination(), 'old report');
    expect(
      await main(['--out', destination()], {
        measure: cleanFake().measure,
        files: failingFiles({ mkdtemp: new Error('EACCES') }),
      }),
    ).toBe(2);
    expect(await textFile(destination())).toBe('old report');
  });

  it('[BB-26] replaces an existing report atomically with the default file system', async () => {
    await writeFile(destination(), 'old report');
    expect(await main(['--out', destination()], { measure: cleanFake().measure })).toBe(0);
    expect(JSON.parse(await textFile(destination()))).toMatchObject({ version: 1 });
    expect((await fileNames(temporary)).some((name) => name.startsWith('.r.json-'))).toBe(false);
  });

  it('[BB-27] keeps one complete publication when one of two writes fails first', async () => {
    await writeFile(destination(), 'old report');
    const pauseA = gated('rename');
    const clean = cleanFake();
    const runA = main(['--out', destination()], { measure: clean.measure, files: pauseA.files });
    await pauseA.reached;
    const partial = failingFiles({ writeFile: new Error('ENOSPC') });
    const runB = main(['--out', destination()], { measure: cleanFake().measure, files: partial });
    expect(await runB).toBe(2);
    pauseA.open();
    expect(await runA).toBe(0);
    expect(JSON.parse(await textFile(destination()))).toMatchObject({ version: 1 });
  });

  it('[BB-28] keeps a published report when another write fails after it', async () => {
    await writeFile(destination(), 'old report');
    const pauseB = gated('writeFile');
    const runB = main(['--out', destination()], {
      measure: cleanFake().measure,
      files: pauseB.files,
    });
    await pauseB.reached;
    const runA = main(['--out', destination()], { measure: cleanFake().measure });
    expect(await runA).toBe(0);
    pauseB.open();
    expect(await runB).toBe(2);
    expect(JSON.parse(await textFile(destination()))).toMatchObject({ version: 1 });
  });
});
