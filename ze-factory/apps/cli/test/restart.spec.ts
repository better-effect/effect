import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { CheckFailed } from '@better-effect/zf-model';
import type { Answer } from '@better-effect/zf-model';
import { run } from '@better-effect/kernel';
import { fakeFiles } from '@better-effect/zf-testkit';
import type { FakeFiles } from '@better-effect/zf-testkit';
import { silentPrompter, restartOf } from '../src/restart-kit.ts';
import { answerForRestart, offered } from '../src/restart-answer.ts';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import { GO_PROMPT } from '../src/summary.ts';
import { filesOf, REPLIES, started, STUB_RUN, textsOf } from './support/start-rig.ts';
import type { Started } from './support/start-rig.ts';

const BEHIND = { head: 'c'.repeat(40) };

function endOf(found: Started): { readonly kind: string; readonly answer?: Answer } {
  if (found.result.kind !== 'ok') return unreachable(`expected an end, got ${found.result.kind}`);
  const end = found.result.value;
  return end.kind === 'go' ? { kind: 'go', answer: end.plan.answer } : { kind: end.kind };
}

function failureOf(found: Started): CheckFailed {
  if (found.result.kind !== 'failure') return unreachable('expected a failure');
  return found.result.error instanceof CheckFailed
    ? found.result.error
    : unreachable('expected a CheckFailed');
}

async function firstStart(): Promise<{ readonly files: FakeFiles; readonly answer: Answer }> {
  const files = filesOf();
  const first = await started(STUB_RUN, [...REPLIES, 'go'], { files });
  await run(files.state.unlock());
  const end = endOf(first);
  if (end.answer === undefined) return unreachable('the first start did not go');
  return { files, answer: end.answer };
}

describe('restart: unit tests generated from this BDD description: Given a runner that the supervisor starts again with the saved answer, When the start runs with a restart number above 0, Then it asks nothing, drops the lines of a model that is gone, fails with the fix of --setup when no answer fits, still moves the clone, trusts the own login for the leases and warns about a short --max-minutes', () => {
  it('[AD-RST-01] a restart with a good answer asks no question, shows no go prompt, and still moves the clone (valid)', async () => {
    const { files, answer } = await firstStart();
    const again = await started(STUB_RUN, [], { files, restart: 1, world: BEHIND });
    expect(endOf(again)).toStrictEqual({ kind: 'go', answer });
    expect(again.prompter.asked).toStrictEqual([]);
    expect(again.prompter.said).not.toContain(GO_PROMPT);
    expect(again.w.git.calls.filter((call) => call.method === 'standOn')).toHaveLength(1);
  });

  it('[AD-RST-02] a line whose model is gone is dropped with one model-gone event, and the saved answer file is not changed (valid)', async () => {
    const { files, answer } = await firstStart();
    const gone = { harness: 'codex', model: 'gpt-9-gone', workers: 1 } as const;
    await run(files.answers.write({ ...answer, lines: [...answer.lines, gone] }));
    const before = await run(files.answers.read());
    const again = await started(STUB_RUN, [], { files, restart: 2 });
    expect(endOf(again)).toStrictEqual({ kind: 'go', answer });
    const events = again.files.events.map((line): unknown => JSON.parse(line));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      event: 'model-gone',
      detail: { harness: 'codex', model: 'gpt-9-gone', workers: 1 },
    });
    expect(await run(files.answers.read())).toStrictEqual(before);
  });

  it('[AD-RST-03] a restart with no answer file fails with check answer and the fix to run --setup once, and asks nothing (invalid)', async () => {
    const again = await started(STUB_RUN, [], { files: filesOf(), restart: 1 });
    const failure = failureOf(again);
    expect(failure.check).toBe('answer');
    expect(failure.message).toBe('there is no saved answer to restart with');
    expect(failure.fix).toBe('run pnpm contribute --setup once');
    expect(again.prompter.asked).toStrictEqual([]);
  });

  it('[AD-RST-04] a restart where every model is gone fails and names the answer (invalid)', async () => {
    const { files, answer } = await firstStart();
    const lines = answer.lines.map((line) => ({ ...line, model: `${line.model}-gone` }));
    await run(files.answers.write({ ...answer, lines }));
    const again = await started(STUB_RUN, [], { files, restart: 1 });
    expect(failureOf(again).message).toBe('no model of answer.json is allowed');
    expect(again.files.events).toStrictEqual([]);
  });

  it('[AD-RST-05] a move that fails prints the line of today and the restart still goes (exceptional)', async () => {
    const { files } = await firstStart();
    const again = await started(STUB_RUN, [], {
      files,
      restart: 1,
      world: BEHIND,
      git: (base) => {
        base.failNext('standOn', 'boom');
        return base;
      },
    });
    expect(endOf(again).kind).toBe('go');
    expect(
      again.prompter.said.some((line) =>
        line.startsWith('The main clone did not move to origin/main:'),
      ),
    ).toBe(true);
  });

  it('[AD-RST-06] a dry run with jobs builds the lease tracker with the logins of the config and the own login (valid)', async () => {
    const found = await started(
      [...STUB_RUN, '--dry-run', '--jobs', 'sweep'],
      [...REPLIES, 'claude', '1'],
      { world: { sweepLog: 900 } },
    );
    expect(endOf(found).kind).toBe('go');
    expect(found.trusted).toHaveLength(2);
    expect(found.trusted[1]).toStrictEqual([...(found.trusted[0] ?? []), 'octo']);
  });

  it('[AD-RST-07] --max-minutes 60 prints one WARN line and no --max-minutes, or a day or more, prints none (valid, invalid)', async () => {
    const warning =
      'WARN --max-minutes 60 ends the runner after 60 minutes; a runner meant to work alone starts with no --max-minutes';
    const short = await started([...STUB_RUN, '--max-minutes', '60'], [...REPLIES, 'go']);
    expect(short.prompter.said.filter((line) => line === warning)).toHaveLength(1);
    const none = await started(STUB_RUN, [...REPLIES, 'go']);
    expect(none.prompter.said.some((line) => line.includes('--max-minutes'))).toBe(false);
    const day = await started([...STUB_RUN, '--max-minutes', '1440'], [...REPLIES, 'go']);
    expect(day.prompter.said.some((line) => line.startsWith('WARN --max-minutes'))).toBe(false);
  });

  it('[AD-RST-08] a restart whose answer belongs to another login fails and asks nothing (invalid)', async () => {
    const { files, answer } = await firstStart();
    await run(files.answers.write({ ...answer, login: 'someone-else' }));
    const again = await started(STUB_RUN, [], { files, restart: 1 });
    expect(failureOf(again).message).toBe(
      'the saved answer does not fit: the saved answer is for someone-else, not octo',
    );
    expect(again.prompter.asked).toStrictEqual([]);
  });

  it('[AD-RST-09] a restart with --jobs and no saved job line, and an answer that is not JSON, fail with the fix and ask nothing (exceptional)', async () => {
    const { files } = await firstStart();
    const noJobs = await started([...STUB_RUN, '--jobs', 'sweep'], [], { files, restart: 1 });
    expect(failureOf(noJobs).check).toBe('answer');
    expect(noJobs.prompter.asked).toStrictEqual([]);
    const broken = fakeFiles({ texts: textsOf(), answer: 'not json' });
    const bad = await started(STUB_RUN, [], { files: broken, restart: 1 });
    expect(failureOf(bad).message).toBe('answer.json is not JSON');
    expect(bad.prompter.asked).toStrictEqual([]);
  });

  it('[AD-RST-10] the restart number is read from the variable, and a missing or wrong value is 0 (valid, invalid)', async () => {
    expect(restartOf({ AGENT_DIRECTOR_RESTART: '3' })).toBe(3);
    expect(restartOf({})).toBe(0);
    expect(restartOf({ AGENT_DIRECTOR_RESTART: 'x' })).toBe(0);
    expect(restartOf({ AGENT_DIRECTOR_RESTART: '-1' })).toBe(0);
    const quiet = silentPrompter({ ask: () => unreachable('asked'), say: () => undefined });
    const asked = await run(quiet.ask('anything?'));
    expect(asked.kind).toBe('failure');
  });
  it('[AD-RST-11] a restart keeps a line of an exact Claude id when its family is offered, keeps the stages of a line, and drops a line of a family that is not offered (valid, invalid)', () => {
    const usable = [
      {
        harness: fakeHarness('claude'),
        version: '2.1.352',
        offer: { kept: [{ model: 'opus', vendor: 'Anthropic' }], dropped: [] },
      },
    ];
    const answer: Answer = {
      version: 1,
      login: 'octo',
      machine: 'mbp',
      prefix: 'mbp',
      lines: [
        { harness: 'claude', model: 'opus', workers: 10, states: ['plan'] },
        { harness: 'claude', model: 'claude-opus-5-5', workers: 1 },
        { harness: 'claude', model: 'haiku', workers: 1 },
        { harness: 'codex', model: 'gpt-6-luna', workers: 1 },
      ],
      jobs: [],
      savedAt: '2026-12-18T10:00:00Z',
    };
    const trimmed = answerForRestart(answer, offered(usable));
    if (trimmed.kind !== 'ok') return unreachable('expected a trimmed answer');
    expect(trimmed.value.answer.lines.map((line) => line.model)).toStrictEqual([
      'opus',
      'claude-opus-5-5',
    ]);
    expect(trimmed.value.answer.lines[0]?.states).toStrictEqual(['plan']);
    expect(trimmed.value.dropped.map((line) => line.model)).toStrictEqual(['haiku', 'gpt-6-luna']);
    return undefined;
  });
});
