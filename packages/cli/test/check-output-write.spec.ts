import { describe, expect, it } from '@rstest/core';
import { rethrow } from '../src/airlocks/rethrow.ts';
import { CHECK_REPORT_FILE, writeOutputFile } from '../src/check/output.ts';
import type { Fs, Ports } from '../src/ports.ts';
import { at, fakeWorld } from './support/fake-ports.ts';

const PROJECT = '/project';
const TEXT = '{"severity":"error"}\n';

const portsWith = (rename: Fs['rename']): Ports => {
  const { ports } = fakeWorld();
  return { ...ports, fs: { ...ports.fs, rename } };
};

describe('writeOutputFile', () => {
  it('[check-write-1] [regression] a write that succeeds answers undefined and leaves the report', async () => {
    const world = fakeWorld();

    expect(await writeOutputFile(world.ports, PROJECT, TEXT)).toBeUndefined();
    expect(world.files.get(at(PROJECT, CHECK_REPORT_FILE))).toBe(TEXT);
  });

  it('[check-write-2] [regression] a thrown Error is answered by its message', async () => {
    const ports = portsWith(() => rethrow(new Error('disk full')));

    expect(await writeOutputFile(ports, PROJECT, TEXT)).toBe('disk full');
  });

  it('[check-write-3] [regression] another thrown value is answered as its text', async () => {
    const ports = portsWith(() => rethrow('plain'));

    expect(await writeOutputFile(ports, PROJECT, TEXT)).toBe('plain');
  });
});
