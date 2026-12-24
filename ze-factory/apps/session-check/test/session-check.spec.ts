import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { fakeClock, run } from '@better-effect/kernel';
import type { Clock } from '@better-effect/kernel';
import {
  RUN_FILES,
  SESSION_CHECKS_MAX,
  SESSION_CHECK_VERDICTS,
  sessionCheckFiles,
} from '@better-effect/zf-model';
import { ANSWER_LIMIT_MS, ANSWER_POLL_MS, EXIT_OF, sessionCheck } from '../src/index.ts';

const PID = 41;
const FIRST = sessionCheckFiles(1);

describe('session check client: unit tests generated from this BDD description: Given the run folder of a work order and the words of a session, When the client starts, Then it writes one request, waits for the answer of the director and gives its verdict, its log path and its exit code (SCC-01, SCC-02), it takes the next free number (SCC-03), it refuses each wrong word (SCC-04), a folder that is no run folder and the 13th check (SCC-05) and writes nothing then, it goes on with an answer that is not whole yet (SCC-06), with no answer it ends as busy (SCC-07), and a run folder that it cannot write is refused (SCC-08)', () => {
  let folder = '';
  beforeEach(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'session-check-'));
    writeFileSync(path.join(folder, RUN_FILES.order), '{}');
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const write = (name: string, value: unknown): void => {
    writeFileSync(path.join(folder, name), JSON.stringify(value));
  };
  const started = (words: readonly string[]) => {
    const clock = fakeClock({ now: 0, sleep: 'virtual' });
    return { clock, done: run(sessionCheck({ words, folder, pid: PID, clock })) };
  };

  it('[SCC-01] a check writes its request, waits and prints the verdict with the log path (valid)', async () => {
    const { clock, done } = started(['lint', 'cache']);
    await clock.advance(ANSWER_POLL_MS);
    expect(JSON.parse(readFileSync(path.join(folder, FIRST.request), 'utf8'))).toStrictEqual({
      target: 'lint',
      project: 'cache',
    });
    write(FIRST.result, { check: 1, verdict: 'fail', text: 'exit code 1', log: '/r/x.log' });
    await clock.advance(ANSWER_POLL_MS);
    expect(await done).toMatchObject({
      kind: 'ok',
      value: { code: 1, text: 'session-check: fail: exit code 1\nlog: /r/x.log' },
    });
    expect(readdirSync(folder).filter((name) => name.includes('.tmp-'))).toStrictEqual([]);
  });

  it('[SCC-02] each verdict has its exit code, and only a pass is 0 (valid)', () => {
    expect(SESSION_CHECK_VERDICTS.filter((verdict) => EXIT_OF[verdict] === 0)).toStrictEqual([
      'pass',
    ]);
  });

  it('[SCC-03] a number with a request or a result is not used again (valid)', async () => {
    write(FIRST.request, {});
    write(sessionCheckFiles(2).result, {});
    const { clock, done } = started(['changed-lint']);
    await clock.advance(ANSWER_POLL_MS);
    write(sessionCheckFiles(3).result, {
      check: 3,
      verdict: 'pass',
      text: 'no finding',
      log: null,
    });
    await clock.advance(ANSWER_POLL_MS);
    expect(await done).toMatchObject({
      value: { code: 0, text: 'session-check: pass: no finding' },
    });
  });

  it('[SCC-04] a wrong target, an option word, a path, a shell sign or a third word is refused and writes no request (invalid)', async () => {
    for (const words of [
      [],
      ['test', 'cache'],
      ['lint', '--fix'],
      ['lint', 'cache', '--fix'],
      ['lint', '../cache'],
      ['lint', 'cache;id'],
      ['changed-lint', '--fix'],
    ]) {
      expect(await started(words).done).toMatchObject({ value: { code: EXIT_OF.refused } });
    }
    expect(readdirSync(folder)).toStrictEqual([RUN_FILES.order]);
  });

  it('[SCC-05] a folder with no work order and a run with all its checks used are refused (invalid)', async () => {
    for (let check = 1; check <= SESSION_CHECKS_MAX; check += 1) {
      write(sessionCheckFiles(check).request, {});
    }
    const before = readdirSync(folder);
    expect(await started(['lint', 'cache']).done).toMatchObject({ value: { code: 64 } });
    expect(readdirSync(folder)).toStrictEqual(before);
    rmSync(path.join(folder, RUN_FILES.order));
    expect(await started(['lint', 'cache']).done).toMatchObject({ value: { code: 64 } });
  });

  it('[SCC-06] an answer that cannot be read yet is waited for (exceptional)', async () => {
    const { clock, done } = started(['lint', 'cache']);
    await clock.advance(ANSWER_POLL_MS);
    writeFileSync(path.join(folder, FIRST.result), '{"check":1,');
    await clock.advance(ANSWER_POLL_MS);
    write(FIRST.result, { check: 1, verdict: 'pass', text: 'no finding', log: null });
    await clock.advance(ANSWER_POLL_MS);
    expect(await done).toMatchObject({ value: { code: 0 } });
  });

  it('[SCC-07] no answer in the time limit ends as busy (exceptional)', async () => {
    let now = 0;
    const clock: Clock = {
      ...fakeClock({ now: 0, sleep: 'virtual' }),
      now: () => now,
      sleep: async (ms) => {
        now += ms;
        return Promise.resolve();
      },
    };
    const words = ['lint', 'cache'];
    const ended = await run(sessionCheck({ words, folder, pid: PID, clock }));
    expect(ended).toMatchObject({ value: { code: EXIT_OF.busy } });
    expect(now).toBe(ANSWER_LIMIT_MS);
  });

  it('[SCC-08] a run folder that cannot be written is refused with one line (exceptional)', async () => {
    chmodSync(folder, 0o500);
    const ended = await started(['lint', 'cache']).done;
    chmodSync(folder, 0o700);
    expect(ended).toMatchObject({
      value: { code: 64, text: 'session-check: refused: the run folder cannot be used' },
    });
  });
});
