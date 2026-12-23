import { describe, expect, it } from '@rstest/core';
import { fakeClock, op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';
import { CHECK_LIMIT_MS } from '@better-effect/zf-model';
import { HARNESS_COMMAND_LIMIT_MS, OUTPUT_TRIES, outputOf } from '../src/shared.ts';

const GOOD: ExecOutput = { code: 0, stdout: 'You are logged in with grok.com.\n', stderr: '' };

function execOf(
  answers: readonly (ExecOutput | undefined)[],
  reason: ExecError['reason'] = 'failed',
): { exec: Exec; calls: () => number } {
  let calls = 0;
  const exec: Exec = (): Op<ExecOutput, ExecError> =>
    op<{ errors: ExecError }>('fake-exec')(async (ctx) => {
      const answer = answers[calls];
      calls += 1;
      return Promise.resolve(
        answer ?? ctx.fail(new ExecError({ message: 'lost', command: ['grok'], reason })),
      );
    });
  return { exec, calls: () => calls };
}

async function ask(exec: Exec): Promise<ExecOutput | undefined> {
  const clock = fakeClock({ now: 0, sleep: 'virtual' });
  const pending = run(outputOf(exec, 'grok', ['models']), {}, { clock });
  for (let index = 0; index < 20; index += 1) await clock.advance(1000);
  const result = await pending;
  return result.kind === 'ok' ? result.value : panic(new Error(`no value: ${result.kind}`));
}

describe('harness output retry: unit tests generated from this BDD description: Given a harness command whose answer can be lost, When the check asks for its output, Then a failed answer is asked again up to three times with a growing wait, an answer at any try is returned, three failed answers give no output, a timeout or a missing program is asked once, and one try ends before the check limit that wraps it', () => {
  it('[HOR-01] one lost answer is asked again and the second answer is returned (valid)', async () => {
    const fake = execOf([undefined, GOOD]);
    expect(await ask(fake.exec)).toStrictEqual(GOOD);
    expect(fake.calls()).toBe(2);
  });

  it('[HOR-02] an answer at the first try is asked once (valid)', async () => {
    const fake = execOf([GOOD]);
    expect(await ask(fake.exec)).toStrictEqual(GOOD);
    expect(fake.calls()).toBe(1);
  });

  it('[HOR-03] three lost answers give no output after exactly three tries (invalid)', async () => {
    const fake = execOf([]);
    expect(await ask(fake.exec)).toBeUndefined();
    expect(fake.calls()).toBe(OUTPUT_TRIES);
  });

  it('[HOR-05] a program that is not installed is asked once (exceptional)', async () => {
    const absent = execOf([], 'not-installed');
    expect(await ask(absent.exec)).toBeUndefined();
    expect(absent.calls()).toBe(1);
  });

  it('[HOR-06] a timeout is asked once and gives no output, so the retry does not outlast the check limit (exceptional)', async () => {
    const slow = execOf([undefined, GOOD], 'timeout');
    expect(await ask(slow.exec)).toBeUndefined();
    expect(slow.calls()).toBe(1);
  });

  it('[HOR-07] a try is cut before the check limit that wraps it, and a failed spawn is still asked again (valid, invalid)', async () => {
    expect(HARNESS_COMMAND_LIMIT_MS).toBeLessThan(CHECK_LIMIT_MS);
    expect(HARNESS_COMMAND_LIMIT_MS).toBeGreaterThan(0);
    const failing = execOf([undefined, undefined, GOOD], 'failed');
    expect(await ask(failing.exec)).toStrictEqual(GOOD);
    expect(failing.calls()).toBe(3);
  });

  it('[HOR-04] an answer with a non-zero exit code is an answer and is not asked again (exceptional)', async () => {
    const bad: ExecOutput = { code: 1, stdout: '', stderr: 'not logged in' };
    const fake = execOf([bad, GOOD]);
    expect(await ask(fake.exec)).toStrictEqual(bad);
    expect(fake.calls()).toBe(1);
  });
});
