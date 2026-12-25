import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { op, panic, run } from '@better-effect/kernel';
import type { ExecInput, HeavyJobs } from '@better-effect/zf-ports';
import { TOOL_FILES } from '../src/airlocks/tool-files.ts';
import { workerCall } from '../src/airlocks/worker-call.ts';
import { writeAll } from '../src/airlocks/write-all.ts';
import { execOf } from '../src/exec-of.ts';
import { toolingOf } from '../src/tooling.ts';

const INPUT: ExecInput = { command: 'node', args: ['x'], timeout: 1 };
const BYTES = Buffer.from('some words');

const NO_REPORT = Object.freeze({ finished: 0, adopted: 0, stale: 0, ended: 0 });

function jobsOf(): HeavyJobs {
  const exec = execOf({});
  return {
    adoptJobs: () => op('adopt')(async () => Promise.resolve(NO_REPORT)),
    execFor: () => exec,
    collect: () => op('collect')(async () => Promise.resolve(undefined)),
    running: () => [],
    keepChildren: () => undefined,
    close: () => op('close')(async () => Promise.resolve()),
  };
}

describe('the small parts of the tool starts: unit tests generated from this BDD description: Given a pipe that takes a part or is full for a moment, When a text is written, Then all of it is written (TLS-21), and another failure is told (TLS-22); Given a file, Then its text and its time are read, and a missing file has none (TLS-23); Given a call that throws, Then its failure has a type (TLS-24); Given no config, Then the starts are the same objects as before (TLS-25)', () => {
  let folder = '';
  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'tool-small-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[TLS-21] a part write and a full pipe do not lose a byte (valid)', () => {
    const wrote: number[] = [];
    let calls = 0;
    const ended = writeAll(1, BYTES, (_fd, bytes, at) => {
      calls += 1;
      if (calls === 2) return panic(Object.assign(new Error('full'), { code: 'EAGAIN' }));
      const part = bytes.subarray(at, at + 4);
      wrote.push(...part);
      return part.length;
    });
    expect(ended.kind).toBe('ok');
    expect(Buffer.from(wrote).toString()).toBe('some words');
  });

  it('[TLS-22] a closed pipe is a failure (exceptional)', () => {
    const ended = writeAll(1, BYTES, () => {
      return panic(Object.assign(new Error('closed'), { code: 'EPIPE' }));
    });
    expect(ended.kind).toBe('defect');
  });

  it('[TLS-23] a file gives its text and its time, a missing file gives none (valid, invalid)', () => {
    const file = path.join(folder, 'one');
    writeFileSync(file, 'text');
    expect(TOOL_FILES.read(file)).toBe('text');
    expect(TOOL_FILES.changedAt(file)).toBeGreaterThan(0);
    expect(TOOL_FILES.read(`${file}-no`)).toBeUndefined();
    expect(TOOL_FILES.changedAt(`${file}-no`)).toBeUndefined();
  });

  it('[TLS-24] a throw in a worker call is a typed failure (exceptional)', async () => {
    const ended = await run(workerCall(INPUT, async () => Promise.reject(new Error('broken'))));
    expect(ended.kind === 'failure' && ended.error.message).toContain('broken');
  });

  it('[TLS-25] with no config nothing is wrapped, with a config the runner can close it (valid)', () => {
    const exec = execOf({});
    const jobs = jobsOf();
    const none = toolingOf({ config: undefined, exec, jobs, base: {} });
    expect([none.exec, none.jobs]).toStrictEqual([exec, jobs]);
    none.close();
    const some = toolingOf({
      config: { directNx: true, worker: { most: 1, idleSeconds: 1, maxJobs: 1, maxMemoryMb: 1 } },
      exec,
      jobs,
      base: {},
    });
    expect(some.exec).not.toBe(exec);
    some.close();
  });
});
