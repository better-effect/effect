import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { Clock } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import { classOf } from '../src/index.ts';
import { isWriteLimit, SECONDARY_WAIT_MS } from '../src/rate-pause.ts';
import { runnerOf } from '../src/tracker-run.ts';

const START = 1_800_000_000_000;
const LIMITED: ExecOutput = {
  code: 1,
  stdout: '',
  stderr: 'gh: API rate limit exceeded for user ID 1. (HTTP 403)',
};
const QUICK: ExecOutput = {
  code: 1,
  stdout: '',
  stderr: 'gh: was submitted too quickly (HTTP 403)',
};
const NOT_FOUND: ExecOutput = { code: 1, stdout: '', stderr: 'gh: Not Found (HTTP 404)' };

interface Rig {
  readonly run: ReturnType<typeof runnerOf>;
  readonly spawned: ExecInput[];
  readonly clock: { now: number };
  readonly state: { answers: ExecOutput[]; resetAnswer: ExecOutput | ExecError };
}

function rigOf(folder: string): Rig {
  const spawned: ExecInput[] = [];
  const clock = { now: START };
  const state: Rig['state'] = { answers: [], resetAnswer: { code: 0, stdout: '', stderr: '' } };
  const exec: Exec = (input) => {
    spawned.push(input);
    if (input.args.includes('rate_limit')) {
      const reset = state.resetAnswer;
      return async () => Promise.resolve(reset instanceof ExecError ? err(reset) : ok(reset));
    }
    const next = state.answers.shift() ?? { code: 0, stdout: 'fine', stderr: '' };
    return async () => Promise.resolve(ok(next));
  };
  const run = runnerOf({ command: ['gh'], bodyFolder: folder, exec, timeout: 1000 });
  return { run, spawned, clock, state };
}

async function call(rig: Rig, write = false): Promise<string> {
  const time: Clock = { now: () => rig.clock.now, sleep: async () => Promise.resolve() };
  const result = await rig.run(['api', 'repos/o/r/issues/1'], { write })({}, { clock: time });
  if (result.kind === 'ok') return `ok:${result.value}`;
  if (result.kind !== 'failure') return result.kind;
  return `${result.error.class}:${String(result.error.retryAfterMs)}:${String(result.error.write)}`;
}

describe('gh rate limit pause: unit tests generated from this BDD description: Given a gh runner shared by all slots, When gh answers with a primary or a secondary rate limit, Then the runner learns the time of the reset, answers every call until then at once as rate-limited with the time left and without a gh spawn, and resumes after the reset', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'ad-rate-pause-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('[ADTG-97] a primary rate limit reads the reset time from the rate_limit endpoint, and the next calls fail at once with the time left and spawn no gh (valid)', async () => {
    const rig = rigOf(folder);
    rig.state.answers = [LIMITED];
    rig.state.resetAnswer = { code: 0, stdout: `${String(START / 1000 + 120)}\n`, stderr: '' };
    expect(await call(rig)).toBe('rate-limited:120000:false');
    expect(rig.spawned.map((input) => input.args[1])).toStrictEqual([
      'repos/o/r/issues/1',
      'rate_limit',
    ]);
    rig.clock.now = START + 30_000;
    expect(await call(rig, true)).toBe('rate-limited:90000:true');
    expect(rig.spawned).toHaveLength(2);
  });

  it('[ADTG-98] after the reset time the runner spawns gh again (valid)', async () => {
    const rig = rigOf(folder);
    rig.state.answers = [LIMITED];
    rig.state.resetAnswer = { code: 0, stdout: `${String(START / 1000 + 10)}\n`, stderr: '' };
    await call(rig);
    rig.clock.now = START + 10_000;
    expect(await call(rig)).toBe('ok:fine');
    expect(rig.spawned.map((input) => input.args[1])).toStrictEqual([
      'repos/o/r/issues/1',
      'rate_limit',
      'repos/o/r/issues/1',
    ]);
  });

  it('[ADTG-99] a secondary limit (submitted too quickly) waits the secondary time with no rate_limit read and counts as rate-limited, not as an ambiguous write (valid)', async () => {
    const rig = rigOf(folder);
    rig.state.answers = [QUICK];
    expect(classOf(QUICK, true)).toBe('rate-limited');
    expect(await call(rig, true)).toBe(`rate-limited:${String(SECONDARY_WAIT_MS)}:true`);
    expect(rig.spawned).toHaveLength(1);
  });

  it('[ADTG-100] a retry-after that gh itself printed is used as it is, with no rate_limit read (valid)', async () => {
    const rig = rigOf(folder);
    rig.state.answers = [{ ...LIMITED, stderr: `${LIMITED.stderr}\nRetry-After: 7` }];
    expect(await call(rig)).toBe('rate-limited:7000:false');
    expect(rig.spawned).toHaveLength(1);
  });

  it('[ADTG-101] a rate_limit answer with no exhausted resource, or garbage, falls back to the secondary time (invalid)', async () => {
    const empty = rigOf(folder);
    empty.state.answers = [LIMITED];
    empty.state.resetAnswer = { code: 0, stdout: 'null\n', stderr: '' };
    expect(await call(empty)).toBe(`rate-limited:${String(SECONDARY_WAIT_MS)}:false`);
    const past = rigOf(folder);
    past.state.answers = [LIMITED];
    past.state.resetAnswer = { code: 0, stdout: `${String(START / 1000 - 5)}\n`, stderr: '' };
    expect(await call(past)).toBe(`rate-limited:${String(SECONDARY_WAIT_MS)}:false`);
  });

  it('[ADTG-102] a failed rate_limit read, by exit code or by a gh that cannot start, falls back to the secondary time (exceptional)', async () => {
    const code = rigOf(folder);
    code.state.answers = [LIMITED];
    code.state.resetAnswer = NOT_FOUND;
    expect(await call(code)).toBe(`rate-limited:${String(SECONDARY_WAIT_MS)}:false`);
    const lost = rigOf(folder);
    lost.state.answers = [LIMITED];
    lost.state.resetAnswer = new ExecError({
      message: 'spawn gh ENOENT',
      command: ['gh'],
      reason: 'failed',
    });
    expect(await call(lost)).toBe(`rate-limited:${String(SECONDARY_WAIT_MS)}:false`);
  });

  it('[ADTG-103] a failure that is no rate limit starts no pause, and the next call spawns gh (exceptional)', async () => {
    const rig = rigOf(folder);
    rig.state.answers = [NOT_FOUND];
    expect(await call(rig)).toBe('unrecognized:undefined:false');
    expect(await call(rig)).toBe('ok:fine');
    expect(rig.spawned).toHaveLength(2);
  });

  it('[ADTG-109] a limit is one on the writes by its secondary text, by status 429 or by primary calls that are left, and never with the text of the primary limit (valid, invalid, exceptional)', () => {
    const left = (remaining: number) => ({ retryAfterMs: undefined, remaining });
    expect(isWriteLimit(QUICK.stderr, 403, left(0))).toBe(true);
    expect(isWriteLimit('Too Many Requests', 429, undefined)).toBe(true);
    expect(isWriteLimit('rate limit', 403, left(10))).toBe(true);
    expect(isWriteLimit('rate limit', 403, left(0))).toBe(false);
    expect(isWriteLimit('rate limit', undefined, undefined)).toBe(false);
    expect(isWriteLimit('Forbidden', 403, { retryAfterMs: 1, remaining: undefined })).toBe(true);
    expect(isWriteLimit('Forbidden', 403, { retryAfterMs: 1, remaining: 0 })).toBe(false);
    expect(isWriteLimit(LIMITED.stderr, 429, left(10))).toBe(false);
    expect(isWriteLimit('API rate limit already exceeded for user ID 1.', 429, left(10))).toBe(
      false,
    );
  });
});
