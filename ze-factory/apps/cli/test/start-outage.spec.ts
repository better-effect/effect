import { describe, expect, it } from '@rstest/core';
import { err, fakeClock, ok, run } from '@better-effect/kernel';
import {
  DEFAULT_START,
  DEFAULT_START_CHECKS,
  CheckFailed,
  TrackerError,
  EXIT,
  exitCodeOf,
} from '@better-effect/zf-model';
import type { FailureClass } from '@better-effect/zf-model';
import { sampleConfig, sampleState, SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import type { FakeFiles } from '@better-effect/zf-testkit';
import { limitsOf } from '../src/check-line.ts';
import { SAVED_LOGIN_LIMIT_MS, ghChain } from '../src/check-core-gh.ts';
import { outageOf } from '../src/start-state.ts';
import { world } from './support/check-world.ts';
import { CONFIG_FILE, REPLIES, STUB_RUN, filesOf, started } from './support/start-rig.ts';
import type { Started } from './support/start-rig.ts';

const START = Object.freeze({ ...DEFAULT_START, savedLogin: true });
const ON = Object.freeze({
  [CONFIG_FILE]: JSON.stringify({ ...sampleConfig(), start: START }),
});
const AT_ONCE = Object.freeze({ ...DEFAULT_START_CHECKS, rateLimitMinutes: 0 });
const NO_WAIT = Object.freeze({
  [CONFIG_FILE]: JSON.stringify({ ...sampleConfig(), start: START, startChecks: AT_ONCE }),
});

async function answered(texts: Readonly<Record<string, string>> = ON): Promise<FakeFiles> {
  const files = filesOf(texts);
  await started(STUB_RUN, [...REPLIES, 'go'], { files });
  await run(files.state.unlock());
  return files;
}

async function againWith(
  files: FakeFiles,
  failure: FailureClass,
  method: 'login' | 'canWrite' = 'login',
  restart = 1,
): Promise<Started> {
  return started(STUB_RUN, [], {
    files,
    restart,
    tracker: (base) => {
      base.failNext(method, failure);
      return base;
    },
  });
}

function codeOf(found: Started): number | undefined {
  if (found.result.kind === 'ok') return found.result.value.kind === 'go' ? 0 : undefined;
  if (found.result.kind !== 'failure') return undefined;
  return found.result.error instanceof CheckFailed ? exitCodeOf(found.result.error) : undefined;
}

describe('start over a GitHub outage: unit tests generated from this BDD description: Given start.savedLogin and the answer of an earlier start, When a restart cannot read the login or the write right because of a rate limit or an outage, Then it goes on with the saved login (OUT-01, OUT-02); When GitHub says that the login is bad, Then the start fails as before (OUT-03); When no login is saved, Then an outage, or a rate limit past startChecks.rateLimitMinutes, ends the start with code 77 and not with 1 (OUT-04); When the key is off and the wait is 0, Then a rate limit ends the start with 1 as before (OUT-05); When no login is saved and the wait is on, Then the start waits inside the process for the reset and goes on, and a restart with a saved login does not wait and makes no second call (OUT-08); a login read that hangs is cut after 10 seconds (OUT-06); and the saved login comes only from a state of the same repository and clone, else from the answer file (OUT-07)', () => {
  it('[OUT-01] a restart whose login read meets a rate limit or an outage goes on with the saved login (valid)', async () => {
    for (const failure of ['rate-limited', 'outage'] as const) {
      const again = await againWith(await answered(), failure);
      const end = again.result.kind === 'ok' ? again.result.value : undefined;
      expect(end?.kind === 'go' ? end.plan.login : undefined).toBe('octo');
      expect(
        again.prompter.said.some((line) => line.includes('goes on with the saved login octo')),
      ).toBe(true);
    }
  });

  it('[OUT-02] a restart whose read of the write right meets a rate limit goes on (valid)', async () => {
    expect(codeOf(await againWith(await answered(), 'rate-limited', 'canWrite'))).toBe(0);
  });

  it('[OUT-03] a login that GitHub refuses ends the restart with code 1 (invalid)', async () => {
    const files = await answered();
    expect(codeOf(await againWith(files, 'credentials-lost'))).toBe(EXIT.check);
    await run(files.state.unlock());
    expect(codeOf(await againWith(files, 'permission-denied', 'canWrite'))).toBe(EXIT.check);
  });

  it('[OUT-04] a start with no saved login ends with code 77 on a rate limit (exceptional)', async () => {
    for (const failure of ['rate-limited', 'outage'] as const) {
      expect(codeOf(await againWith(filesOf(NO_WAIT), failure))).toBe(EXIT.outage);
      expect(codeOf(await againWith(filesOf(NO_WAIT), failure, 'login', 0))).toBe(EXIT.outage);
    }
  });

  it('[OUT-05] with the key off a rate limit ends the restart with code 1 (invalid)', async () => {
    expect(
      codeOf(
        await againWith(
          await answered({
            [CONFIG_FILE]: JSON.stringify({ ...sampleConfig(), startChecks: AT_ONCE }),
          }),
          'rate-limited',
        ),
      ),
    ).toBe(EXIT.check);
  });

  it('[OUT-06] a login read that hangs is cut after 10 seconds when a login is saved (exceptional)', async () => {
    const w = world();
    const tracker = {
      login: () => async () => Promise.race<never>([]),
      canWrite: w.tracker.canWrite,
    };
    const pending = run(
      ghChain(
        { tracker },
        'octo/repo',
        { ms: 60_000, retries: 1 },
        { bridged: true, savedLogin: 'octo' },
      ),
      {},
      { clock: w.clock },
    );
    for (let flush = 0; flush < 5; flush += 1) await w.clock.advance(0);
    await w.clock.advance(SAVED_LOGIN_LIMIT_MS);
    const chain = await pending;
    expect(chain.kind === 'ok' ? chain.value.value : undefined).toBe('octo');
    expect(chain.kind === 'ok' ? chain.value.lines.map((line) => line.level) : []).toStrictEqual([
      'WARN',
      'OK',
    ]);
  });

  it('[OUT-08] one rate limit of 40 minutes: a start with no saved login waits for the reset in the process, and a restart goes on at once with no second call (valid)', async () => {
    const minute = 60_000;
    const chainFor = async (savedLogin: string | undefined, minutes: number) => {
      const clock = fakeClock({ now: 0, sleep: 'virtual' });
      const calls: string[] = [];
      const said: string[] = [];
      const limited = new TrackerError({
        message: 'API rate limit exceeded',
        class: 'rate-limited',
        status: 403,
        write: false,
        retryAfterMs: 40 * minute,
      });
      const tracker = {
        login: () => async () => {
          calls.push('login');
          return Promise.resolve(clock.now() < 40 * minute ? err(limited) : ok('octo'));
        },
        canWrite: () => async () => {
          calls.push('write');
          return Promise.resolve(ok(true));
        },
      };
      const general = { ...limitsOf({}).general, say: (line: string) => void said.push(line) };
      const pending = run(
        ghChain({ tracker }, 'octo/repo', general, { bridged: true, savedLogin }),
        {},
        { clock },
      );
      for (let at = 0; at < minutes; at += 1) {
        for (let turn = 0; turn < 10; turn += 1) await clock.advance(0);
        await clock.advance(minute);
      }
      const done = await pending;
      return { calls, said: said.length, value: done.kind === 'ok' ? done.value.value : done.kind };
    };
    expect(await chainFor(undefined, 45)).toStrictEqual({
      calls: ['login', 'login', 'write'],
      said: 1,
      value: 'octo',
    });
    expect(await chainFor('octo', 0)).toStrictEqual({ calls: ['login'], said: 0, value: 'octo' });
  });

  it('[OUT-07] the state of another clone gives no login, a broken answer gives none, and a first start asks for none (valid, invalid)', async () => {
    const state = sampleState();
    const here = { repository: state.repository, mainClone: SAMPLE_MAIN_CLONE };
    const loginFor = async (
      saved: typeof state | undefined,
      answer: string | undefined,
      restart: number,
    ): Promise<string | undefined> => {
      const files = filesOf();
      if (saved !== undefined) await run(files.state.write(saved));
      const deps = {
        restart,
        files: {
          ...files,
          answers: {
            ...files.answers,
            read: () => async () => Promise.resolve({ kind: 'ok' as const, value: answer }),
          },
        },
      };
      const found = await run(outageOf(deps, { start: START }, here));
      return found.kind === 'ok' ? found.value.savedLogin : undefined;
    };
    expect(await loginFor(state, undefined, 1)).toBe(state.login);
    expect(await loginFor({ ...state, mainClone: '/other' }, undefined, 1)).toBeUndefined();
    expect(await loginFor(undefined, 'broken', 1)).toBeUndefined();
    expect(await loginFor(state, undefined, 0)).toBeUndefined();
  });
});
