import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import { askModel } from '@better-effect/zf-job-contract';
import type { JobPlugin } from '@better-effect/zf-job-contract';
import { valueOp } from '@better-effect/zf-model';
import type { JobLine } from '@better-effect/zf-model';
import { SAMPLE_TIME, fakeFiles, fakePrompter, sampleAnswer } from '@better-effect/zf-testkit';
import type { UsableHarness } from '../src/checks.ts';
import { decodeAnswer } from '../src/choose.ts';
import { askJobs, codeLinesOf } from '../src/choose-jobs.ts';
import { JOB_NEEDS_HARNESS, jobsToStart } from '../src/jobs-to-start.ts';
import { priceCheck } from '../src/price-check.ts';

const SONNET = 'claude-sonnet-5-5';
const MODEL = Object.freeze({ phrase: 'lead the way' });
const PLUGINS: readonly JobPlugin[] = [
  { name: 'lead', fallbackMinutes: 7, model: MODEL, prepare: askModel },
  { name: 'broom', fallbackMinutes: 10, prepare: askModel },
];
const CLAUDE: UsableHarness = {
  harness: fakeHarness('claude'),
  version: '1',
  offer: { kept: [{ model: SONNET, vendor: 'Anthropic' }], dropped: [] },
};
const CODE_LINE: JobLine = { job: 'broom', harness: 'code', model: 'none', everyMinutes: 10 };

async function asked(jobs: readonly JobLine[]) {
  const prompter = fakePrompter([]);
  const files = fakeFiles({});
  const written: string[] = [];
  const answers = {
    read: files.answers.read,
    write: (next: Parameters<typeof files.answers.write>[0]) => {
      written.push(JSON.stringify(next.jobs));
      return files.answers.write(next);
    },
  };
  const input = {
    jobs: ['broom'],
    answer: sampleAnswer({ jobs }),
    usable: [CLAUDE],
    setup: false,
    minutes: { lead: 7, broom: 10 },
    plugins: PLUGINS,
  };
  const ended = await run(askJobs(input, { prompter, answers, now: () => SAMPLE_TIME }));
  return { ended, written, asks: prompter.asked.length };
}

function planned(jobs: readonly JobLine[]) {
  const answer = { jobs };
  return jobsToStart({
    flagged: [],
    fromAnswer: true,
    answer,
    usable: [],
    leftOut: [],
    plugins: PLUGINS,
  });
}

describe('a job with no model in the start of the runner', () => {
  it('[CJC-01] the flag of a code job asks nothing and writes the line with the harness code, and a saved line is not written again (valid)', async () => {
    const first = await asked([]);
    expect(first.ended.kind).toBe('ok');
    expect(first.asks).toBe(0);
    expect(first.written).toStrictEqual([JSON.stringify([CODE_LINE])]);
    const again = await asked([CODE_LINE]);
    expect(again.ended).toMatchObject({ value: { choices: [{ ...CODE_LINE, vendor: 'code' }] } });
    expect(again.written).toStrictEqual([]);
  });

  it('[CJC-02] a line of a code job with a real harness reads as code, and the line of a model job stays (valid)', () => {
    const lead: JobLine = { job: 'lead', harness: 'claude', model: SONNET, everyMinutes: 7 };
    const answer = sampleAnswer({
      jobs: [lead, { ...CODE_LINE, harness: 'claude', model: SONNET }],
    });
    expect(codeLinesOf(answer, PLUGINS).jobs).toStrictEqual([lead, CODE_LINE]);
  });

  it('[CJC-05] the text of answer.json gives the line of a code job as code, and with the real list no line changes (valid)', () => {
    const line: JobLine = { ...CODE_LINE, harness: 'claude', model: SONNET };
    const text = JSON.stringify(sampleAnswer({ jobs: [line] }));
    const jobsOf = (plugins?: readonly JobPlugin[]) => {
      const read = decodeAnswer(text, plugins);
      return read.kind === 'ok' ? read.value.jobs : read.kind;
    };
    expect(jobsOf(PLUGINS)).toStrictEqual([CODE_LINE]);
    expect(jobsOf()).toStrictEqual([line]);
  });

  it('[CJC-03] a code job starts with no usable harness, and a model job with the harness code is left out with the words that say what to do (valid, invalid)', () => {
    const lead: JobLine = { job: 'lead', harness: 'code', model: 'none', everyMinutes: 7 };
    expect(planned([lead, CODE_LINE])).toStrictEqual({
      jobs: ['broom'],
      leftOut: [{ job: 'lead', reason: JOB_NEEDS_HARNESS }],
    });
  });

  it('[CJC-04] a line with the harness code needs no price, and a model with no price beside it is still refused (valid, invalid)', () => {
    const checked = (lines: readonly { readonly harness: string; readonly model: string }[]) =>
      priceCheck({
        lines,
        prices: { kind: 'ok', value: { checked: '2026-12-18', models: {} } },
        file: 'prices.json',
        allowUnpriced: false,
        plugins: [],
      }).refusal?.message;
    expect(checked([CODE_LINE])).toBeUndefined();
    expect(checked([CODE_LINE, { harness: 'claude', model: 'gone' }])).toContain('gone');
  });

  it('[CJC-06] [regression] an explicit job flag cannot start a model on its old code line', () => {
    const job = 'sweep';
    const plugins = [{ name: job, fallbackMinutes: 5, model: MODEL, prepare: askModel }];
    const answer = sampleAnswer({ jobs: [{ ...CODE_LINE, job }] });
    expect(
      jobsToStart({
        flagged: [job],
        fromAnswer: false,
        answer,
        usable: [CLAUDE],
        leftOut: [],
        plugins,
      }),
    ).toStrictEqual({
      jobs: [],
      leftOut: [{ job, reason: JOB_NEEDS_HARNESS }],
    });
  });
});

describe('independent pairs of model jobs', () => {
  const plugins: readonly JobPlugin[] = ['sweep', 'watch', 'polish', 'check'].map(
    (name, i, names) => ({
      name,
      fallbackMinutes: 7,
      model: MODEL,
      prepare: askModel,
      ...(i % 2 === 1 ? { otherVendorThan: names[i - 1] ?? '' } : {}),
    }),
  );
  const jobs = plugins.map(({ name }) => ({
    job: name,
    harness: 'claude',
    model: SONNET,
    everyMinutes: 7,
  }));
  const answer = sampleAnswer({ jobs });
  it('[CJC-5378-1] a start or reload leaves out one job of each pair, and a flag turns only its own pair (valid)', () => {
    const input = { flagged: [], fromAnswer: true, answer, usable: [CLAUDE], leftOut: [], plugins };
    expect(jobsToStart(input)).toStrictEqual({
      jobs: ['sweep', 'polish'],
      leftOut: [
        { job: 'watch', reason: 'it runs on the vendor of the sweep' },
        { job: 'check', reason: 'it runs on the vendor of the polish' },
      ],
    });
    expect(jobsToStart({ ...input, flagged: ['check'] })).toStrictEqual({
      jobs: ['sweep', 'check'],
      leftOut: [
        { job: 'watch', reason: 'it runs on the vendor of the sweep' },
        { job: 'polish', reason: 'it runs on the vendor of the check' },
      ],
    });
    expect(jobsToStart({ ...input, flagged: ['watch', 'check'] })).toStrictEqual({
      jobs: ['watch', 'check'],
      leftOut: [
        { job: 'sweep', reason: 'it runs on the vendor of the watch' },
        { job: 'polish', reason: 'it runs on the vendor of the check' },
      ],
    });
  });
  it('[CJC-5378-2] a restart reports one omission of each pair in order, asks nothing and keeps the saved answer (valid)', async () => {
    const prompter = fakePrompter([]);
    const events: string[] = [];
    const ended = await run(
      askJobs(
        {
          plugins,
          answer,
          jobs: jobs.map((row) => row.job),
          usable: [CLAUDE],
          setup: false,
          restart: true,
          leftOut: (job, reason) => {
            events.push(`${job} ${reason}`);
            return valueOp(undefined);
          },
          minutes: {},
        },
        { prompter, answers: fakeFiles({}).answers, now: () => SAMPLE_TIME },
      ),
    );
    expect(ended.kind === 'ok' ? ended.value : ended).toStrictEqual({
      answer,
      choices: [
        { job: 'sweep', harness: 'claude', model: SONNET, everyMinutes: 7, vendor: 'Anthropic' },
        { job: 'polish', harness: 'claude', model: SONNET, everyMinutes: 7, vendor: 'Anthropic' },
      ],
    });
    expect(events).toStrictEqual([
      'watch it runs on the vendor of the sweep',
      'check it runs on the vendor of the polish',
    ]);
    expect(prompter.asked).toHaveLength(0);
  });
  it('[CJC-5378-3] a prompted start lets each pair correct its vendor after one repeated clash (valid)', async () => {
    const prompter = fakePrompter(['claude', '1', 'codex', '1', 'claude', '1', 'codex', '1']);
    const codex: UsableHarness = {
      harness: fakeHarness('codex'),
      version: '1',
      offer: { kept: [{ model: 'gpt-6-luna', vendor: 'OpenAI' }], dropped: [] },
    };
    const ended = await run(
      askJobs(
        {
          plugins,
          answer,
          jobs: jobs.map((row) => row.job),
          usable: [CLAUDE, codex],
          setup: false,
          minutes: { watch: 11, check: 13 },
        },
        { prompter, answers: fakeFiles({}).answers, now: () => SAMPLE_TIME },
      ),
    );
    const saved = { harness: 'claude', model: SONNET, everyMinutes: 7, vendor: 'Anthropic' };
    const corrected = { harness: 'codex', model: 'gpt-6-luna', vendor: 'OpenAI' };
    expect(ended.kind === 'ok' ? ended.value.choices : ended).toStrictEqual([
      { job: 'sweep', ...saved },
      { job: 'watch', ...corrected, everyMinutes: 11 },
      { job: 'polish', ...saved },
      { job: 'check', ...corrected, everyMinutes: 13 },
    ]);
    expect(prompter.asked).toStrictEqual(
      ['watch', 'watch', 'check', 'check'].flatMap((job) => [
        `Harness for the ${job} job (claude, codex):`,
        `Which model for the ${job} job? (number):`,
      ]),
    );
  });
});
