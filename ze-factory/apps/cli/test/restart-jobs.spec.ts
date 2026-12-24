import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { Answer, CheckFailed, JobName, StateError } from '@better-effect/zf-model';
import { fakeFiles, fakePrompter, sampleAnswer, SAMPLE_TIME } from '@better-effect/zf-testkit';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import type { UsableHarness } from '../src/checks.ts';
import { askJobs } from '../src/choose-jobs.ts';
import type { JobsAsked } from '../src/choose-jobs.ts';

const CLAUDE: UsableHarness = {
  harness: fakeHarness('claude'),
  version: '2.1.352',
  offer: { kept: [{ model: 'claude-sonnet-5-5', vendor: 'Anthropic' }], dropped: [] },
};
const CODEX: UsableHarness = {
  harness: fakeHarness('codex'),
  version: '0.178.0',
  offer: { kept: [{ model: 'gpt-6-luna', vendor: 'OpenAI' }], dropped: [] },
};
const MINUTES: Readonly<Record<JobName, number>> = {
  sweep: 5,
  watch: 15,
  polish: 360,
  heal: 60,
  triage: 10,
};
const SWEEP = {
  job: 'sweep',
  harness: 'claude',
  model: 'claude-sonnet-5-5',
  everyMinutes: 5,
} as const;
const WATCH = { job: 'watch', harness: 'codex', model: 'gpt-6-luna', everyMinutes: 15 } as const;

interface Restarted {
  readonly result: Result<JobsAsked, CheckFailed | StateError>;
  readonly said: readonly string[];
  readonly asked: readonly string[];
  readonly events: readonly { readonly job: string; readonly reason: string }[];
  readonly writes: Answer[];
}

async function restarted(
  usable: readonly UsableHarness[],
  jobs: readonly JobName[],
  saved: Answer['jobs'],
  restart = true,
): Promise<Restarted> {
  const prompter = fakePrompter([]);
  const files = fakeFiles({});
  const writes: Answer[] = [];
  const events: { job: string; reason: string }[] = [];
  const result = await run(
    askJobs(
      {
        jobs,
        answer: sampleAnswer({ machine: 'mbp', prefix: 'mbp', jobs: saved }),
        usable,
        setup: false,
        minutes: MINUTES,
        restart,
        leftOut: (job, reason) =>
          op('event')(async () => {
            events.push({ job, reason });
            return Promise.resolve();
          }),
      },
      {
        prompter,
        answers: {
          read: files.answers.read,
          write: (next) => {
            writes.push(next);
            return files.answers.write(next);
          },
        },
        now: () => SAMPLE_TIME,
      },
    ),
  );
  return { result, said: prompter.said, asked: prompter.asked, events, writes };
}

function choicesOf(found: Restarted): readonly string[] {
  return found.result.kind === 'ok' ? found.result.value.choices.map((choice) => choice.job) : [];
}

describe('restart jobs: unit tests generated from this BDD description: Given a restart with --jobs and saved job lines, When the harness or model of a saved line is not offered now, Then that job is left out for this start with one line and one event and no question, the other jobs keep running, a vendor clash drops the watch, the answer file is not written, and a start that is no restart or a job with no saved line still asks', () => {
  it('[AD-RSJ-01] a job whose saved harness is not usable is left out, and the other job stays (valid)', async () => {
    const found = await restarted([CLAUDE], ['sweep', 'watch'], [SWEEP, WATCH]);
    expect(choicesOf(found)).toStrictEqual(['sweep']);
    expect(found.asked).toStrictEqual([]);
    expect(found.said).toStrictEqual([
      'restart: the watch (codex gpt-6-luna) job is left out for this start: its harness or model is not offered now',
    ]);
    expect(found.events).toStrictEqual([
      { job: 'watch', reason: 'its harness or model is not offered now' },
    ]);
    expect(found.writes).toHaveLength(0);
  });

  it('[AD-RSJ-02] a saved model that is no longer offered leaves its job out and keeps the saved line (invalid)', async () => {
    const gone = { ...SWEEP, model: 'claude-sonnet-4-0' } as const;
    const found = await restarted([CLAUDE, CODEX], ['sweep', 'watch'], [gone, WATCH]);
    expect(choicesOf(found)).toStrictEqual(['watch']);
    expect(found.result.kind === 'ok' ? found.result.value.answer.jobs : []).toStrictEqual([
      gone,
      WATCH,
    ]);
    expect(found.writes).toHaveLength(0);
  });

  it('[AD-RSJ-03] a vendor clash of the sweep and the watch drops the watch and asks nothing (exceptional)', async () => {
    const clashing = { ...WATCH, harness: 'claude', model: 'claude-sonnet-5-5' } as const;
    const found = await restarted([CLAUDE, CODEX], ['sweep', 'watch'], [SWEEP, clashing]);
    expect(choicesOf(found)).toStrictEqual(['sweep']);
    expect(found.asked).toStrictEqual([]);
    expect(found.events).toStrictEqual([
      { job: 'watch', reason: 'it runs on the vendor of the sweep' },
    ]);
  });

  it('[AD-RSJ-04] all saved jobs offered: every choice stays and nothing is said (valid)', async () => {
    const found = await restarted([CLAUDE, CODEX], ['sweep', 'watch'], [SWEEP, WATCH]);
    expect(choicesOf(found)).toStrictEqual(['sweep', 'watch']);
    expect(found.said).toStrictEqual([]);
    expect(found.events).toStrictEqual([]);
  });

  it('[AD-RSJ-05] a restart with a job that has no saved line still asks, and the silent input ends it (exceptional)', async () => {
    const found = await restarted([CLAUDE], ['sweep', 'watch'], [SWEEP]);
    expect(found.result.kind).toBe('failure');
  });

  it('[AD-RSJ-06] a start that is no restart keeps asking for a job whose model is gone (invalid)', async () => {
    const found = await restarted([CLAUDE], ['sweep'], [{ ...SWEEP, model: 'gone' }], false);
    expect(found.result.kind).toBe('failure');
    expect(found.said).toStrictEqual([]);
  });
});
