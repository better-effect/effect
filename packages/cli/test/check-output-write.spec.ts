import { panic } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { CHECK_REPORT_FILE, writeOutputFile } from '../src/check/output.ts';
import type { Fs, Ports } from '../src/ports.ts';
import { at, fakeWorld } from './support/fake-ports.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

const PROJECT = '/project';
const TEXT = '{"severity":"error"}\n';

const portsWith = (rename: Fs['rename']): Ports => {
  const { ports } = fakeWorld();
  return { ...ports, fs: { ...ports.fs, rename } };
};

describe('writeOutputFile', () => {
  it('[check-write-1] [regression] a write that succeeds answers undefined and leaves the report', async () => {
    const world = fakeWorld();

    expect(await promiseOfOp(writeOutputFile(world.ports, PROJECT, TEXT))).toBeUndefined();
    expect(world.files.get(at(PROJECT, CHECK_REPORT_FILE))).toBe(TEXT);
  });

  it('[check-write-2] [regression] a thrown Error is answered by its message', async () => {
    const ports = portsWith(() => panic(new Error('disk full')));

    expect(await promiseOfOp(writeOutputFile(ports, PROJECT, TEXT))).toBe('disk full');
  });

  it('[check-write-3] [regression] another thrown value is answered as its text', async () => {
    const ports = portsWith(() => panic('plain'));

    expect(await promiseOfOp(writeOutputFile(ports, PROJECT, TEXT))).toBe('plain');
  });
});
