import { ok } from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import type { Answer } from '@better-effect/zf-model';
import { fakeFiles } from '@better-effect/zf-testkit';
import { harnessChecks } from '../src/harness-checks.ts';
import { readForRestart } from '../src/restart-answer.ts';

const ANSWER: Answer = {
  version: 1,
  savedAt: '2026-12-01T10:00:00Z',
  login: 'octo',
  machine: 'mbp',
  prefix: 'mbp',
  lines: [{ harness: 'grok', model: 'grok-4', workers: 2 }],
  jobs: [],
};

async function valueOf<A, E>(step: Op<A, E>): Promise<A> {
  const result = await run(step);
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

function checksFor(restart: boolean) {
  return harnessChecks({
    harnesses: [fakeHarness('grok', { login: 'unknown', modelProof: /\S/u })],
    policy: undefined,
    coreDouble: false,
    hostName: 'herdr-core',
    dryRun: false,
    env: {},
    restart,
  });
}

async function restartRead(answer: Answer, leftOut: readonly string[]) {
  const files = fakeFiles();
  await run(files.answers.write(answer));
  const said: string[] = [];
  const read = await run(
    readForRestart(
      { login: 'octo', usable: [], leftOut },
      {
        answers: files.answers,
        now: () => 0,
        prompter: { say: (line) => said.push(line), ask: () => unreachable('no question') },
        event: () => async () => Promise.resolve({ kind: 'ok', value: undefined }),
      },
    ),
  );
  return { read, said };
}

describe('restart with a harness that its checks left out: unit tests generated from this BDD description: Given a harness that is installed and reports its status but whose login check gives no answer, When the checks run for a first start and for a restart by the supervisor, Then a first start fails on no usable harness, a restart lists the harness as left out and turns the failure into a warning, and the saved answer keeps the lines of that harness so its slots wait and are probed instead of the start ending', () => {
  it('[AD-RST-20] a first start names the harness as left out and fails with no usable harness (invalid)', async () => {
    const checked = await valueOf(checksFor(false));
    expect(checked.leftOut).toStrictEqual(['grok']);
    expect(checked.usable).toStrictEqual([]);
    expect(checked.lines.find((line) => line.name === 'harnesses')?.level).toBe('FAIL');
  });

  it('[AD-RST-21] a restart names the harness as left out and the failure is only a warning (valid)', async () => {
    const checked = await valueOf(checksFor(true));
    expect(checked.leftOut).toStrictEqual(['grok']);
    const line = checked.lines.find((each) => each.name === 'harnesses');
    expect(line?.level).toBe('WARN');
    expect(line?.stops).toBe(false);
  });

  it('[AD-RST-22] the saved answer keeps the lines of a left-out harness and says that its slots wait (valid)', async () => {
    const { read, said } = await restartRead(ANSWER, ['grok']);
    expect(read.kind).toBe('ok');
    ok(read.kind === 'ok');
    expect(read.value).toStrictEqual(ANSWER);
    expect(said.some((line) => line.includes('grok is left out'))).toBe(true);
  });

  it('[AD-RST-23] a harness that is not left out and not usable still drops its line, and with no line left the restart fails (exceptional)', async () => {
    const { read } = await restartRead(ANSWER, []);
    expect(read.kind).toBe('failure');
  });
});
