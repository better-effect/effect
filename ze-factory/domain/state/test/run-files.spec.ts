import { describe, expect, it } from '@rstest/core';
import { panic } from '@better-effect/kernel';
import type { Op, Result } from '@better-effect/kernel';
import type { StateError } from '@better-effect/zf-model';
import { fakeFiles } from '@better-effect/zf-testkit';
import { runFilesOf } from '../src/run-files.ts';
import { memoryFolder } from '../src/testkit/run-folder.ts';

async function value<A>(operation: Op<A, StateError>): Promise<A> {
  const result: Result<A, StateError> = await operation({});
  return result.kind === 'ok' ? result.value : panic(result);
}

describe('run files: unit tests generated from this BDD description: Given the run folder port and the memory folder of the testkit, When a file is read with a size cap through RunFiles, Then the path splits into the folder and the name of the port, a file over the cap is refused as too large, and an absent path is missing', () => {
  it('[RFS-01] RunFiles.readSafe splits the path into the folder and the name of the port (valid)', async () => {
    const files = fakeFiles();
    await value(files.runs.write('/run/a', 'result.json', '{}'));
    const read = runFilesOf(files.runs);
    expect(await value(read.readSafe('/run/a/result.json', 1024))).toStrictEqual({
      kind: 'text',
      text: '{}',
      size: 2,
    });
  });

  it('[RFS-02] the memory folder gives too-large above the cap (invalid)', async () => {
    const memory = memoryFolder({ '/run/a/result.json': '0123456789' });
    expect(await value(memory.readSafe('/run/a/result.json', 9))).toStrictEqual({
      kind: 'refused',
      why: 'too-large',
    });
    expect(await value(memory.readSafe('/run/a/result.json', 10))).toStrictEqual({
      kind: 'text',
      text: '0123456789',
      size: 10,
    });
    expect(memory.calls).toStrictEqual([
      'readSafe /run/a/result.json',
      'readSafe /run/a/result.json',
    ]);
  });

  it('[RFS-03] the memory folder gives missing for an absent path (exceptional)', async () => {
    const memory = memoryFolder();
    expect(await value(memory.readSafe('/run/a/none.json', 1024))).toStrictEqual({
      kind: 'missing',
    });
    memory.failNext('readSafe');
    const failed: Result<unknown, StateError> = await memory.readSafe('/run/a/none.json', 1)({});
    expect(failed.kind).toBe('failure');
  });
});
