import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { fakeClock, ok } from '@better-effect/kernel';
import type { FakeClock } from '@better-effect/kernel';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import type { GhRunOptions } from '../src/gh-tools.ts';
import { MAY_WRITE_WAIT_MAX_MS, WRITE_TRIES, runnerOf } from '../src/tracker-run.ts';
import { HOLD_BASE_MS, writeLane } from '../src/write-lane.ts';

const POST = ['api', '-X', 'POST', 'repos/o/r/issues/7/comments', '-f', 'body=x'];
const READ = ['api', 'repos/o/r/issues/7'];
const QUICK = 'gh: was submitted too quickly (HTTP 403)';
const PRIMARY = 'gh: API rate limit exceeded for user ID 1. (HTTP 403)';

function blocked(retryAfter?: number): ExecOutput {
  const named = retryAfter === undefined ? '' : `Retry-After: ${String(retryAfter)}\r\n`;
  return { code: 1, stdout: `HTTP/2.0 403 Forbidden\r\n${named}\r\n{}`, stderr: QUICK };
}

interface Spawn {
  readonly at: number;
  readonly write: boolean;
}

interface Rig {
  readonly clock: FakeClock;
  readonly answers: ExecOutput[];
  readonly spawns: Spawn[];
  readonly args: (readonly string[])[];
  readonly call: (args: readonly string[], options: GhRunOptions) => Promise<string>;
}

function rigOf(folder: string): Rig {
  const clock = fakeClock();
  const answers: ExecOutput[] = [];
  const spawns: Spawn[] = [];
  const seen: (readonly string[])[] = [];
  const exec: Exec = (input) => async () => {
    seen.push(input.args);
    spawns.push({ at: clock.now(), write: input.args.includes('POST') });
    return Promise.resolve(ok(answers.shift() ?? { code: 0, stdout: 'fine', stderr: '' }));
  };
  const run = runnerOf({
    command: ['gh'],
    bodyFolder: folder,
    exec,
    timeout: 1000,
    conditional: { entries: 10 },
    lane: writeLane({ gapMs: 1000, createsPerHour: 0 }),
  });
  const call: Rig['call'] = async (args, options) => {
    const got = await run(args, options)({}, { clock });
    if (got.kind === 'ok') return `ok:${got.value}`;
    if (got.kind !== 'failure') return got.kind;
    return `${got.error.class}:${String(got.error.retryAfterMs)}`;
  };
  return { clock, answers, spawns, args: seen, call };
}

describe('gh runner with a write lane: unit tests generated from this BDD description: Given a gh runner that holds a write lane, When writes and reads run, Then writes go a gap apart and reads do not wait, a secondary limit on a write holds the writes only and the write is sent again after the named time, a write that is refused each time or may not wait fails as rate-limited with its wait, and a primary limit still stops every call', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-write-lane-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[TLN-01] two writes at once go one gap apart and a read passes them (valid)', async () => {
    const rig = rigOf(folder);
    const writes = Promise.all([rig.call(POST, { write: true }), rig.call(POST, { write: true })]);
    expect(await rig.call(READ, { write: false })).toBe('ok:fine');
    await rig.clock.advance(1000);
    expect(await writes).toStrictEqual(['ok:fine', 'ok:fine']);
    expect(rig.spawns.filter((each) => each.write).map((each) => each.at)).toStrictEqual([0, 1000]);
    expect(rig.spawns.find((each) => !each.write)?.at).toBe(0);
  });

  it('[TLN-02] a secondary limit with Retry-After on a REST write holds the writes for that time, reads go on, and the write is sent again (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(blocked(90));
    const write = rig.call(POST, { write: true });
    await rig.clock.advance(0);
    expect(await rig.call(READ, { write: false })).toBe('ok:fine');
    await rig.clock.advance(90_000);
    expect(await write).toBe('ok:fine');
    expect(rig.args[0]?.slice(0, 2)).toStrictEqual(['api', '-i']);
    expect(rig.spawns.filter((each) => each.write).map((each) => each.at)).toStrictEqual([
      0, 90_000,
    ]);
  });

  it('[TLN-03] a write that is refused each time stops after its tries with the wait of the last hold (invalid)', async () => {
    const rig = rigOf(folder);
    for (let each = 0; each < WRITE_TRIES; each += 1) rig.answers.push(blocked());
    const write = rig.call(POST, { write: true });
    await rig.clock.advance(0);
    await rig.clock.advance(10 * HOLD_BASE_MS);
    expect(await write).toBe(`rate-limited:${String(4 * HOLD_BASE_MS)}`);
    expect(rig.spawns).toHaveLength(WRITE_TRIES);
  });

  it('[TLN-04] a low-value write does not wait for a long hold and fails with no spawn (invalid)', async () => {
    const rig = rigOf(folder);
    rig.answers.push(blocked(100));
    const first = rig.call(POST, { write: true, priority: 'may' });
    expect(await first).toBe('rate-limited:100000');
    expect(await rig.call(POST, { write: true, priority: 'may' })).toBe('rate-limited:100000');
    expect(rig.spawns).toHaveLength(1);
    expect(MAY_WRITE_WAIT_MAX_MS).toBeLessThan(100_000);
  });

  it('[TLN-05] a primary limit on a write is not sent again and stops the reads as well (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.answers.push({ code: 1, stdout: '', stderr: `${PRIMARY}\nRetry-After: 30` });
    expect(await rig.call(POST, { write: true })).toBe('rate-limited:30000');
    expect(await rig.call(READ, { write: false })).toBe('rate-limited:30000');
    expect(rig.spawns).toHaveLength(1);
  });
});
