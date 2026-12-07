import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { unreachable } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import type { MeasureError, SizeCheckError } from '../size-check-error.ts';
import { valueOf } from './support/api-map-results.ts';

const IO_PATH = path.resolve(import.meta.dirname, '../airlocks/size-check-io.ts');
const BUDGETS_TEXT = '{"demo":{"entry":"dist/index.js"}}\n';
const REJECTED_TEXT = 'entry stat failed';
const THROWN_TEXT = 'a plain string';
const NEGATIVE_REPEAT_TEXT = 'Invalid count value: -1';

interface SizeCheckIo {
  readonly readBudgetsFile: (file: string) => Promise<Result<string, SizeCheckError>>;
  readonly attemptMeasure: <A>(call: () => PromiseLike<A> | A) => Promise<Result<A, MeasureError>>;
}

function isSizeCheckIo(value: unknown): value is SizeCheckIo {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'readBudgetsFile') === 'function' &&
    typeof Reflect.get(value, 'attemptMeasure') === 'function'
  );
}

async function loadIo(): Promise<SizeCheckIo> {
  const loaded: unknown = await import(pathToFileURL(IO_PATH).href);
  return isSizeCheckIo(loaded) ? loaded : unreachable(`${IO_PATH} does not export the two doors`);
}

function errorOf<A, E>(result: Result<A, E>): E {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected failure, got ${result.kind}`);
}

let root = '';

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'size-check-io-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('size check airlocks', () => {
  it('[SIO-01] readBudgetsFile returns the text of an existing file (valid)', async () => {
    const { readBudgetsFile } = await loadIo();
    const file = path.join(root, 'budgets.json');
    writeFileSync(file, BUDGETS_TEXT);
    expect(valueOf(await readBudgetsFile(file))).toBe(BUDGETS_TEXT);
  });

  it('[SIO-02] a missing file gives a SizeCheckError with the raw read message (invalid)', async () => {
    const { readBudgetsFile } = await loadIo();
    const file = path.join(root, 'absent.json');
    const error = errorOf(await readBudgetsFile(file));
    expect(error.name).toBe('SizeCheckError');
    expect(error.message).toMatch(/^ENOENT: no such file or directory/);
    expect(error.message).toContain(file);
  });

  it('[SIO-03] a folder gives a SizeCheckError with the EISDIR message (exceptional)', async () => {
    const { readBudgetsFile } = await loadIo();
    const folder = path.join(root, 'folder.json');
    mkdirSync(folder);
    const error = errorOf(await readBudgetsFile(folder));
    expect(error.name).toBe('SizeCheckError');
    expect(error.message).toMatch(/^EISDIR/);
  });

  it('[SIO-04] attemptMeasure returns the value of a call that returns a value (valid)', async () => {
    const { attemptMeasure } = await loadIo();
    expect(valueOf(await attemptMeasure(() => 41 + 1))).toBe(42);
  });

  it('[SIO-05] attemptMeasure returns the value of a call that returns a promise (valid)', async () => {
    const { attemptMeasure } = await loadIo();
    expect(valueOf(await attemptMeasure(async () => Promise.resolve({ raw: 7 })))).toEqual({
      raw: 7,
    });
  });

  it('[SIO-06] a call that throws or rejects gives a MeasureError with its own message (invalid)', async () => {
    const { attemptMeasure } = await loadIo();
    const thrown = errorOf(await attemptMeasure(() => 'x'.repeat(-1)));
    expect(thrown.name).toBe('MeasureError');
    expect(thrown.message).toBe(NEGATIVE_REPEAT_TEXT);
    const rejected = errorOf(
      await attemptMeasure(async () => Promise.reject(new Error(REJECTED_TEXT))),
    );
    expect(rejected.name).toBe('MeasureError');
    expect(rejected.message).toBe(REJECTED_TEXT);
  });

  it('[SIO-07] a call that rejects with a string gives a MeasureError with that string (exceptional)', async () => {
    const { attemptMeasure } = await loadIo();
    const error = errorOf(
      await attemptMeasure(async () => {
        const pending = Promise.withResolvers<never>();
        pending.reject(THROWN_TEXT);
        return pending.promise;
      }),
    );
    expect(error.name).toBe('MeasureError');
    expect(error.message).toBe(THROWN_TEXT);
  });

  it('[SIO-08] a failing call runs once and is not retried (exceptional)', async () => {
    const { attemptMeasure } = await loadIo();
    const calls: string[] = [];
    const result = await attemptMeasure(async () => {
      calls.push('call');
      return Promise.reject(new Error(REJECTED_TEXT));
    });
    expect(result.kind).toBe('failure');
    expect(calls).toEqual(['call']);
  });
});
