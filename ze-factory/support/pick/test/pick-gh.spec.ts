import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { timeout, unreachable } from '@better-effect/core';
import { DEFAULT_CLOCK, fakeClock, ok, run as runOp, settleSync } from '@better-effect/kernel';
import type { Clock, Result } from '@better-effect/kernel';
import {
  GH_RATE_LIMIT_DELAY,
  GH_RATE_LIMIT_RETRIES,
  ghCall,
  ghCallWithRetry,
  GH_TRANSIENT_DELAYS,
  GH_TRANSIENT_JITTER,
  GhRateLimitError,
  PickError,
} from '../src/index.ts';
import { classify, SECONDARY_RETRY_AFTER } from '../src/gh-support.ts';

const COUNT = "require('node:fs').appendFileSync(process.argv[1], 'x\\n');";
const RATE_LIMITED = 'gh: HTTP 403: API rate limit exceeded';
const POLL = 20;
const LIMIT = 5000;
const ABORT_AFTER = 100;

function recordingClock(): { readonly clock: Clock; readonly waits: number[] } {
  const waits: number[] = [];
  const clock: Clock = {
    now: () => 0,
    sleep: async (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  };
  return { clock, waits };
}

function errorOf<A, E>(result: Result<A, E>): E {
  return result.kind === 'failure'
    ? result.error
    : unreachable(`expected a failure, got ${result.kind}`);
}

async function until(condition: () => boolean): Promise<boolean> {
  for (let waited = 0; waited < LIMIT; waited += POLL) {
    if (condition()) return true;
    await DEFAULT_CLOCK.sleep(POLL);
  }
  return condition();
}

function isAlive(pid: number): boolean {
  return settleSync(() => process.kill(pid, 0)).kind === 'ok';
}

describe('pick gh call', () => {
  let folder = '';
  let counter = '';

  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'pick-gh-'));
    counter = path.join(folder, 'runs');
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const runs = (): number =>
    existsSync(counter)
      ? readFileSync(counter, 'utf8')
          .split('\n')
          .filter((line) => line !== '').length
      : 0;

  const failsWith = (message: string): readonly string[] => [
    '-e',
    `${COUNT}process.stderr.write(${JSON.stringify(message)});process.exit(1);`,
    counter,
  ];

  const failsThenAnswers = (failures: number, message = RATE_LIMITED): readonly string[] => [
    '-e',
    `${COUNT}const lines=require('node:fs').readFileSync(process.argv[1],'utf8').split('\\n').length-1;if(lines<=${String(failures)}){process.stderr.write(${JSON.stringify(message)});process.exit(1);}process.stdout.write('answer');`,
    counter,
  ];

  it('[PKG-01] gives a rate limit answer of GitHub as a GhRateLimitError and any other failure as a PickError', async () => {
    const rateLimited = [
      RATE_LIMITED,
      'gh: HTTP 429: Too Many Requests, rate limit reached',
      'gh: You have exceeded a secondary rate limit',
    ];
    for (const message of rateLimited) {
      const result = await runOp(ghCall(failsWith(message), { command: process.execPath }));
      expect(errorOf(result)).toBeInstanceOf(GhRateLimitError);
    }
    for (const message of ['gh: HTTP 404: Not Found', 'connection reset']) {
      const args = failsWith(message);
      const failure = errorOf(await runOp(ghCall(args, { command: process.execPath })));
      expect(failure).toBeInstanceOf(PickError);
      expect(failure).not.toBeInstanceOf(GhRateLimitError);
      expect(failure.message.startsWith(`gh ${args.join(' ')}: `)).toBe(true);
      expect(failure.message).toContain(message);
    }
    expect(await runOp(ghCall(failsThenAnswers(0), { command: process.execPath }))).toStrictEqual(
      ok('answer'),
    );
  });

  it('[PKG-02] retries a rate limit with a doubling wait up to the limit, and never retries another failure', async () => {
    const { clock, waits } = recordingClock();
    const delays = [GH_RATE_LIMIT_DELAY, GH_RATE_LIMIT_DELAY * 2, GH_RATE_LIMIT_DELAY * 4].slice(
      0,
      GH_RATE_LIMIT_RETRIES,
    );
    const answered = await runOp(
      ghCallWithRetry(failsThenAnswers(GH_RATE_LIMIT_RETRIES), { command: process.execPath }),
      {},
      { clock },
    );
    expect(answered).toStrictEqual(ok('answer'));
    expect(runs()).toBe(GH_RATE_LIMIT_RETRIES + 1);
    expect(waits).toStrictEqual(delays);

    rmSync(counter, { force: true });
    waits.length = 0;
    const exhausted = await runOp(
      ghCallWithRetry(failsWith(RATE_LIMITED), { command: process.execPath }),
      {},
      { clock },
    );
    expect(errorOf(exhausted)).toBeInstanceOf(GhRateLimitError);
    expect(runs()).toBe(GH_RATE_LIMIT_RETRIES + 1);
    expect(waits).toStrictEqual(delays);

    rmSync(counter, { force: true });
    waits.length = 0;
    const refused = await runOp(
      ghCallWithRetry(failsWith('gh: HTTP 404: Not Found'), { command: process.execPath }),
      {},
      { clock },
    );
    expect(errorOf(refused)).toBeInstanceOf(PickError);
    expect(runs()).toBe(1);
    expect(waits).toStrictEqual([]);
  });

  it('[PKG-03] stops the running gh child when the run is aborted', async () => {
    const pidFile = path.join(folder, 'pid');
    const script =
      "require('node:fs').writeFileSync(process.argv[1], String(process.pid));setTimeout(() => {}, 60000);";
    const clock = fakeClock();
    const running = runOp(
      timeout(ghCall(['-e', script, pidFile], { command: process.execPath }), ABORT_AFTER),
      {},
      { clock },
    );
    expect(await until(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8') !== '')).toBe(
      true,
    );
    const pid = Number(readFileSync(pidFile, 'utf8'));
    const aborted = Date.now();
    await clock.advance(ABORT_AFTER);
    const result = await running;
    expect(result.kind).toBe('failure');
    expect(Date.now() - aborted).toBeLessThan(1000);
    expect(await until(() => !isAlive(pid))).toBe(true);
  });

  it('[PKG-04] marks the rate limit error that the call returns as transient', async () => {
    const failure = errorOf(
      await runOp(ghCall(failsWith(RATE_LIMITED), { command: process.execPath })),
    );
    expect(failure).toBeInstanceOf(GhRateLimitError);
    expect(failure).toMatchObject({ transient: true });
  });

  it('[PKG-14] marks HTTP 5xx, a reset, a timeout and an early end of the answer as transient, and a refusal, a kill by the limit and other text as not (valid, invalid, exceptional)', () => {
    const transientTexts = [
      'gh: HTTP 502: Bad Gateway',
      'gh: HTTP 503: Service Unavailable',
      'gh: HTTP 504: Gateway Timeout',
      'read tcp: ECONNRESET',
      'connect ETIMEDOUT 140.82.0.1:443',
      'unexpected EOF',
    ];
    for (const message of transientTexts) {
      const failure = classify(['api', 'x'], { stderr: message });
      expect(failure).toBeInstanceOf(PickError);
      expect(failure).toMatchObject({ transient: true });
    }
    for (const message of [
      'gh: HTTP 404: Not Found',
      'gh: HTTP 401: Bad credentials',
      'connection reset',
    ]) {
      expect(classify(['api', 'x'], { stderr: message })).not.toMatchObject({ transient: true });
    }
    const killed = classify(['api', 'x'], { killed: true, stderr: 'HTTP 502' }, LIMIT);
    expect(killed).toBeInstanceOf(PickError);
    expect(killed).not.toMatchObject({ transient: true });
    expect(classify(['api', 'x'], undefined)).toBeInstanceOf(PickError);
  });

  it('[PKG-15] retries a transient failure twice with a jittered wait of 2 s and 6 s, then gives the failure, and answers when a retry succeeds (valid, exceptional)', async () => {
    const { clock, waits } = recordingClock();
    const answered = await runOp(
      ghCallWithRetry(failsThenAnswers(1, 'gh: HTTP 502: Bad Gateway'), {
        command: process.execPath,
      }),
      {},
      { clock },
    );
    expect(answered).toStrictEqual(ok('answer'));
    expect(runs()).toBe(2);
    expect(waits).toHaveLength(1);

    rmSync(counter, { force: true });
    waits.length = 0;
    const exhausted = await runOp(
      ghCallWithRetry(failsWith('gh: HTTP 503: Service Unavailable'), {
        command: process.execPath,
      }),
      {},
      { clock },
    );
    expect(errorOf(exhausted)).toBeInstanceOf(PickError);
    expect(errorOf(exhausted)).toMatchObject({ transient: true });
    expect(runs()).toBe(GH_TRANSIENT_DELAYS.length + 1);
    expect(waits).toHaveLength(GH_TRANSIENT_DELAYS.length);
    for (const [index, base] of GH_TRANSIENT_DELAYS.entries()) {
      const waited = waits[index] ?? 0;
      expect(waited).toBeGreaterThanOrEqual(base);
      expect(waited).toBeLessThan(base + GH_TRANSIENT_JITTER);
    }
  });

  it('[PKG-16] does not retry a secondary rate limit in place, and gives it with the wait that GitHub asks for (invalid)', async () => {
    const { clock, waits } = recordingClock();
    const refused = await runOp(
      ghCallWithRetry(failsWith('gh: You have exceeded a secondary rate limit (HTTP 403)'), {
        command: process.execPath,
      }),
      {},
      { clock },
    );
    const failure = errorOf(refused);
    expect(failure).toBeInstanceOf(GhRateLimitError);
    expect(failure).toMatchObject({ secondary: true, retryAfter: SECONDARY_RETRY_AFTER });
    expect(runs()).toBe(1);
    expect(waits).toStrictEqual([]);
    expect(
      errorOf(await runOp(ghCall(failsWith(RATE_LIMITED), { command: process.execPath }))),
    ).not.toMatchObject({ secondary: true });
  });
});
