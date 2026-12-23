import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { UsableHarness } from '../src/checks.ts';
import {
  JOB_VENDOR_SAY,
  answerProblem,
  askJobs,
  decodeAnswer,
  decodeJobLines,
  defaultMachine,
  PREFIX_QUESTION,
  readOrAsk,
} from '../src/choose.ts';
import { jobChoiceOf } from '../src/choose-jobs.ts';
import { VENDOR_LINE } from '@better-effect/zf-jobs';
import { CheckFailed, MACHINE_PATTERN } from '@better-effect/zf-model';
import type { StateError, Answer, JobChoice, JobName } from '@better-effect/zf-model';
import { fakeFiles, fakePrompter, sampleAnswer, SAMPLE_TIME } from '@better-effect/zf-testkit';
import type { FakeFiles, FakePrompter } from '@better-effect/zf-testkit';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';

const CLAUDE: UsableHarness = {
  harness: fakeHarness('claude'),
  version: '2.1.352',
  offer: {
    kept: [
      { model: 'claude-sonnet-5-5', vendor: 'Anthropic' },
      { model: 'claude-opus-5-5', vendor: 'Anthropic' },
    ],
    dropped: [],
  },
};
const CODEX: UsableHarness = {
  harness: fakeHarness('codex'),
  version: '0.178.0',
  offer: { kept: [{ model: 'gpt-6-luna', vendor: 'OpenAI' }], dropped: [] },
};
const USABLE: readonly UsableHarness[] = [CLAUDE, CODEX];
const SETUP_FIX = 'run pnpm contribute --setup';

interface Asked {
  readonly result: Result<Answer, CheckFailed | StateError>;
  readonly prompter: FakePrompter;
  readonly files: FakeFiles;
}

async function asked(
  replies: readonly string[],
  over: {
    readonly saved?: string;
    readonly setup?: boolean;
    readonly host?: string;
    readonly maxWorkers?: number;
  } = {},
): Promise<Asked> {
  const prompter = fakePrompter(replies);
  const files = fakeFiles(over.saved === undefined ? {} : { answer: over.saved });
  const result = await run(
    readOrAsk(
      {
        setup: over.setup ?? false,
        login: 'octo',
        usable: USABLE,
        host: over.host ?? 'mbp.local',
        ...(over.maxWorkers === undefined ? {} : { maxWorkers: over.maxWorkers }),
      },
      { prompter, answers: files.answers, now: () => SAMPLE_TIME },
    ),
  );
  return { result, prompter, files };
}

function answerOf(found: Asked): Answer {
  return found.result.kind === 'ok'
    ? found.result.value
    : unreachable(`expected an answer, got ${found.result.kind}`);
}

function failureOf(found: Asked): CheckFailed {
  if (found.result.kind !== 'failure')
    return unreachable(`expected a failure, got ${found.result.kind}`);
  return found.result.error instanceof CheckFailed
    ? found.result.error
    : unreachable('expected a CheckFailed');
}

const TWO_LINES = ['', 'mbp', '2', '1', 'n', '1', '1'];

function saved(over: Partial<Answer> = {}): string {
  return JSON.stringify(sampleAnswer({ machine: 'mbp', prefix: 'mbp', ...over }));
}

const MINUTES: Readonly<Record<JobName, number>> = {
  sweep: 5,
  watch: 15,
  polish: 360,
  heal: 60,
  triage: 10,
};

interface JobsAsked {
  readonly result: Result<
    { readonly answer: Answer; readonly choices: readonly JobChoice[] },
    CheckFailed | StateError
  >;
  readonly prompter: FakePrompter;
  readonly writes: Answer[];
}

async function jobsAsked(
  replies: readonly string[],
  jobs: readonly JobName[],
  over: { readonly answer?: Answer; readonly setup?: boolean } = {},
): Promise<JobsAsked> {
  const prompter = fakePrompter(replies);
  const files = fakeFiles({});
  const writes: Answer[] = [];
  const answers = {
    read: files.answers.read,
    write: (next: Answer) => {
      writes.push(next);
      return files.answers.write(next);
    },
  };
  const result = await run(
    askJobs(
      {
        jobs,
        answer: over.answer ?? sampleAnswer({ machine: 'mbp', prefix: 'mbp' }),
        usable: USABLE,
        setup: over.setup ?? false,
        minutes: MINUTES,
      },
      { prompter, answers, now: () => SAMPLE_TIME },
    ),
  );
  return { result, prompter, writes };
}

function jobsOf(found: JobsAsked) {
  return found.result.kind === 'ok'
    ? found.result.value
    : unreachable(`expected jobs, got ${found.result.kind}`);
}

function jobFailure(found: JobsAsked): CheckFailed {
  if (found.result.kind !== 'failure')
    return unreachable(`expected a failure, got ${found.result.kind}`);
  return found.result.error instanceof CheckFailed
    ? found.result.error
    : unreachable('expected a CheckFailed');
}

const SWEEP_LINE = {
  job: 'sweep',
  harness: 'claude',
  model: 'claude-sonnet-5-5',
  everyMinutes: 5,
} as const;
const WATCH_LINE = {
  job: 'watch',
  harness: 'codex',
  model: 'gpt-6-luna',
  everyMinutes: 15,
} as const;
const TRIAGE_LINE = {
  job: 'triage',
  harness: 'claude',
  model: 'claude-sonnet-5-5',
  everyMinutes: 10,
} as const;

describe('choose: unit tests generated from this BDD description: Given a saved answer or the typed answers, When the contributor answer is read or asked, Then a valid saved answer is used without a question, and a wrong or missing one is asked again within the limits', () => {
  it('[AD-CHO-01] a valid saved answer is returned and no question is asked (valid)', async () => {
    const found = await asked([], { saved: saved() });
    expect(answerOf(found)).toStrictEqual(sampleAnswer({ machine: 'mbp', prefix: 'mbp' }));
    expect(found.prompter.asked).toStrictEqual([]);
  });

  it('[AD-CHO-02] the questions give two lines on two harnesses, and the answer is written once (valid)', async () => {
    const found = await asked(TWO_LINES, { maxWorkers: 10 });
    const answer = answerOf(found);
    expect(answer).toStrictEqual({
      version: 1,
      login: 'octo',
      machine: 'mbp-local',
      prefix: 'mbp',
      lines: [
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 2 },
        { harness: 'codex', model: 'gpt-6-luna', workers: 1 },
      ],
      jobs: [],
      savedAt: '2026-12-18T10:00:00.000Z',
    });
    expect(found.prompter.asked).toStrictEqual([
      'Machine name ([a-z][a-z0-9-]{0,15}) [mbp-local]:',
      PREFIX_QUESTION,
      'How many workers on claude? (0 to 10):',
      'Which model? (number):',
      'One more line for claude? (y/n):',
      'How many workers on codex? (0 to 8):',
      'Which model? (number):',
    ]);
    expect(found.prompter.said).toStrictEqual([
      '  1. claude-sonnet-5-5 (Anthropic)',
      '  2. claude-opus-5-5 (Anthropic)',
      '  1. gpt-6-luna (OpenAI)',
    ]);
    expect(decodeAnswer(JSON.stringify(answer))).toStrictEqual({ kind: 'ok', value: answer });
    const stored = await run(found.files.answers.read());
    expect(stored).toStrictEqual({ kind: 'ok', value: JSON.stringify(answer) });
  });

  it('[AD-CHO-03] an empty machine name takes the default from the host name (valid)', async () => {
    const found = await asked(TWO_LINES, { host: 'Valorkins-MacBook-Pro.local' });
    expect(answerOf(found).machine).toBe('valorkins-m-bdqt');
    expect(found.prompter.asked[0]).toBe('Machine name ([a-z][a-z0-9-]{0,15}) [valorkins-m-bdqt]:');
    const typed = await asked(['dev1', ...TWO_LINES.slice(1)]);
    expect(answerOf(typed).machine).toBe('dev1');
  });

  it('[AD-CHO-04] the saved answer names a model that the harness no longer offers: the questions come again (invalid)', async () => {
    const old = saved({ lines: [{ harness: 'claude', model: 'claude-opus-4', workers: 1 }] });
    const found = await asked(TWO_LINES, { saved: old });
    expect(found.prompter.asked).toHaveLength(7);
    expect(answerOf(found).lines[0]?.model).toBe('claude-sonnet-5-5');
    const other = await asked(TWO_LINES, { saved: saved({ login: 'someone' }) });
    expect(other.prompter.asked).toHaveLength(7);
    const gone = saved({ lines: [{ harness: 'grok', model: 'grok-4.7', workers: 1 }] });
    expect((await asked(TWO_LINES, { saved: gone })).prompter.asked).toHaveLength(7);
  });

  it('[AD-CHO-05] the prefix Team_1 prints the pattern and the question comes again (invalid)', async () => {
    const found = await asked(['', 'Team_1', 'team', ...TWO_LINES.slice(2)]);
    expect(found.prompter.said[0]).toBe(
      'contribute: "Team_1" is not valid. Expected [a-z][a-z0-9]{0,15}.',
    );
    expect(answerOf(found).prefix).toBe('team');
    expect(found.prompter.asked.filter((question) => question === PREFIX_QUESTION)).toHaveLength(2);
  });

  it('[AD-CHO-06] an empty prefix is refused, also when the login is the owner of R (invalid)', async () => {
    const found = await asked(['', '', 'mbp', ...TWO_LINES.slice(2)]);
    expect(found.prompter.said[0]).toBe(
      'contribute: "" is not valid. Expected [a-z][a-z0-9]{0,15}.',
    );
    expect(answerOf(found).prefix).toBe('mbp');
    expect(answerProblem(sampleAnswer({ prefix: '' }), 'octo', USABLE)).toBe(
      'the prefix is not valid',
    );
  });

  it('[AD-CHO-07] a saved answer with a total of 11 workers is refused, and 11 is out of range in the questions (invalid)', async () => {
    const eleven = saved({
      lines: [
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 6 },
        { harness: 'codex', model: 'gpt-6-luna', workers: 5 },
      ],
    });
    const decoded = decodeAnswer(eleven);
    if (decoded.kind !== 'ok') return unreachable('expected a decoded answer');
    expect(answerProblem(decoded.value, 'octo', USABLE, 10)).toBe('11 workers is out of range');
    const found = await asked(['', 'mbp', '11', '2', '1', 'no', '0'], {
      saved: eleven,
      maxWorkers: 10,
    });
    expect(found.prompter.said).toContain(
      'contribute: "11" is not valid. Expected a whole number from 0 to 10.',
    );
    expect(answerOf(found).lines).toStrictEqual([
      { harness: 'claude', model: 'claude-sonnet-5-5', workers: 2 },
    ]);
    return undefined;
  });

  it('[AD-CHO-08] three wrong answers to one question: CheckFailed "no valid answer" (invalid)', async () => {
    const found = await asked(['', 'A', 'B', 'C']);
    const failure = failureOf(found);
    expect(failure.message).toBe('no valid answer');
    expect(failure.fix).toBe(SETUP_FIX);
    expect(failure.check).toBe('answer');
    expect(found.prompter.said).toHaveLength(3);
    const written = await run(found.files.answers.read());
    expect(written).toStrictEqual({ kind: 'ok', value: undefined });
  });

  it('[AD-CHO-09] no line chosen: CheckFailed "nothing chosen" (invalid)', async () => {
    const found = await asked(['', 'mbp', '0', '0']);
    expect(failureOf(found).message).toBe('nothing chosen');
    expect(failureOf(found).fix).toBe('choose at least one worker');
  });

  it('[AD-CHO-10] answer.json is no JSON: it counts as missing and the questions come (exceptional)', async () => {
    const found = await asked(TWO_LINES, { saved: '{not json' });
    expect(found.prompter.asked).toHaveLength(7);
    expect(answerOf(found).prefix).toBe('mbp');
    const bad = decodeAnswer('{"version":2}');
    if (bad.kind !== 'failure') return unreachable(`expected a failure, got ${bad.kind}`);
    expect(bad.error.message.startsWith('answer.json is not valid: ')).toBe(true);
    const notJSON = decodeAnswer('nope');
    if (notJSON.kind !== 'failure') return unreachable(`expected a failure, got ${notJSON.kind}`);
    expect(notJSON.error.message).toBe('answer.json is not JSON');
    return undefined;
  });

  it('[AD-CHO-11] the input ends: CheckFailed "run pnpm contribute --setup in a terminal" (exceptional)', async () => {
    const found = await asked(['', 'mbp']);
    expect(failureOf(found).message).toBe('the input ended');
    expect(failureOf(found).fix).toBe('run pnpm contribute --setup in a terminal');
  });

  it('[AD-CHO-12] --setup asks again although the saved answer is valid, and keeps its jobs (valid)', async () => {
    const jobs = [
      { job: 'sweep', harness: 'claude', model: 'claude-sonnet-5-5', everyMinutes: 30 },
    ] as const;
    const found = await asked(TWO_LINES, { saved: saved({ jobs }), setup: true });
    expect(found.prompter.asked).toHaveLength(7);
    expect(answerOf(found).jobs).toStrictEqual(jobs);
  });

  it('[AD-CHO-25] a saved answer of 9 workers on 3 harnesses is used with no question (valid)', async () => {
    const nine = saved({
      lines: [
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 5 },
        { harness: 'codex', model: 'gpt-6-luna', workers: 3 },
        { harness: 'claude', model: 'claude-opus-5-5', workers: 1 },
      ],
    });
    const decoded = decodeAnswer(nine);
    if (decoded.kind !== 'ok') return unreachable('expected a decoded answer');
    expect(answerProblem(decoded.value, 'octo', USABLE)).toBeUndefined();
    const found = await asked([], { saved: nine });
    expect(found.prompter.asked).toStrictEqual([]);
    expect(answerOf(found).lines.reduce((sum, line) => sum + line.workers, 0)).toBe(9);
    return undefined;
  });

  it('[AD-CHO-26] 9 workers typed on one harness are accepted, and 11 are refused with the range of 10 (valid)', async () => {
    const nine = await asked(['', 'mbp', '9', '1', 'n', '1', '1'], { maxWorkers: 10 });
    expect(answerOf(nine).lines).toStrictEqual([
      { harness: 'claude', model: 'claude-sonnet-5-5', workers: 9 },
      { harness: 'codex', model: 'gpt-6-luna', workers: 1 },
    ]);
    expect(nine.prompter.asked).toContain('How many workers on codex? (0 to 1):');
    const eleven = await asked(['', 'mbp', '11', '10', '1', '0'], { maxWorkers: 10 });
    expect(eleven.prompter.said).toContain(
      'contribute: "11" is not valid. Expected a whole number from 0 to 10.',
    );
    expect(answerOf(eleven).lines[0]?.workers).toBe(10);
  });

  it('[AD-CHO-27] a saved answer of 11 workers is refused and 10 workers are in range (invalid)', () => {
    const eleven = sampleAnswer({
      machine: 'mbp',
      prefix: 'mbp',
      lines: [{ harness: 'claude', model: 'claude-sonnet-5-5', workers: 11 }],
    });
    expect(answerProblem(eleven, 'octo', USABLE, 10)).toBe('11 workers is out of range');
    expect(answerProblem(eleven, 'octo', USABLE)).toBeUndefined();
    const ten = sampleAnswer({
      machine: 'mbp',
      prefix: 'mbp',
      lines: [{ harness: 'claude', model: 'claude-sonnet-5-5', workers: 10 }],
    });
    expect(answerProblem(ten, 'octo', USABLE, 10)).toBeUndefined();
  });

  it('[AD-CHO-28] maxWorkers 1 asks the first harness once and nothing for the second (exceptional)', async () => {
    const found = await asked(['', 'mbp', '1', '1'], { maxWorkers: 1 });
    expect(found.prompter.asked).toStrictEqual([
      'Machine name ([a-z][a-z0-9-]{0,15}) [mbp-local]:',
      PREFIX_QUESTION,
      'How many workers on claude? (0 to 1):',
      'Which model? (number):',
    ]);
    expect(answerOf(found).lines).toStrictEqual([
      { harness: 'claude', model: 'claude-sonnet-5-5', workers: 1 },
    ]);
    const two = sampleAnswer({
      machine: 'mbp',
      prefix: 'mbp',
      lines: [{ harness: 'claude', model: 'claude-sonnet-5-5', workers: 2 }],
    });
    expect(answerProblem(two, 'octo', USABLE, 1)).toBe('2 workers is out of range');
  });

  it('[AD-CHO-13] defaultMachine("Valorkins-MacBook-Pro.local") keeps the start and adds a hash; "1.2.3" gives "machine" (valid)', () => {
    expect(defaultMachine('Valorkins-MacBook-Pro.local')).toMatch(/^valorkins-[a-z0-9-]{6}$/u);
    expect(defaultMachine('1.2.3')).toBe('machine');
    expect(defaultMachine('')).toBe('machine');
    expect(defaultMachine('9lives')).toBe('lives');
  });
  it('[AD-CHO-23] two long host names that share a start give two machine names, short names stay as they are and every name is valid', () => {
    const first = defaultMachine('dmitriys-macbook-pro');
    const second = defaultMachine('dmitriys-macbook-pro-2');
    expect(first).not.toBe(second);
    expect(defaultMachine('dmitriys-macbook-pro')).toBe(first);
    for (const name of [first, second, defaultMachine('a'.repeat(80)), defaultMachine('box')]) {
      expect(MACHINE_PATTERN.test(name)).toBe(true);
    }
    expect(defaultMachine('box')).toBe('box');
    expect(defaultMachine('sixteen-chars-ab')).toBe('sixteen-chars-ab');
    expect(defaultMachine('Valorkins-MacBook-Pro.local').startsWith('valorkins-')).toBe(true);
  });

  it('[AD-CHO-14] --jobs sweep,watch: sweep on claude, watch on codex, one write with both job lines (valid)', async () => {
    const found = await jobsAsked(['claude', '1', 'codex', '1'], ['sweep', 'watch']);
    const { answer, choices } = jobsOf(found);
    expect(found.prompter.asked).toStrictEqual([
      'Harness for the sweep job (claude, codex):',
      'Which model for the sweep job? (number):',
      'Harness for the watch job (claude, codex):',
      'Which model for the watch job? (number):',
    ]);
    expect(answer.jobs).toStrictEqual([SWEEP_LINE, WATCH_LINE]);
    expect(choices.map((choice) => choice.vendor)).toStrictEqual(['Anthropic', 'OpenAI']);
    expect(found.writes).toHaveLength(1);
  });

  it('[AD-CHO-15] a saved answer with the same jobs asks nothing and writes nothing (valid)', async () => {
    const answer = sampleAnswer({ machine: 'mbp', prefix: 'mbp', jobs: [SWEEP_LINE, WATCH_LINE] });
    const found = await jobsAsked([], ['sweep', 'watch'], { answer });
    expect(found.prompter.asked).toStrictEqual([]);
    expect(jobsOf(found).choices).toHaveLength(2);
    expect(found.writes).toHaveLength(0);
  });

  it('[AD-CHO-16] a saved sweep and --jobs sweep,watch: only the watch is asked (valid)', async () => {
    const answer = sampleAnswer({ machine: 'mbp', prefix: 'mbp', jobs: [SWEEP_LINE] });
    const found = await jobsAsked(['codex', '1'], ['sweep', 'watch'], { answer });
    expect(found.prompter.asked).toStrictEqual([
      'Harness for the watch job (claude, codex):',
      'Which model for the watch job? (number):',
    ]);
    expect(jobsOf(found).answer.jobs).toStrictEqual([SWEEP_LINE, WATCH_LINE]);
  });

  it('[AD-CHO-17] no --jobs: no question, the saved job lines stay and no choice is made (valid)', async () => {
    const answer = sampleAnswer({ machine: 'mbp', prefix: 'mbp', jobs: [SWEEP_LINE] });
    const found = await jobsAsked([], [], { answer });
    expect(jobsOf(found)).toStrictEqual({ answer, choices: [] });
    expect(found.prompter.asked).toStrictEqual([]);
    expect(found.writes).toHaveLength(0);
  });

  it('[AD-CHO-18] sweep and watch on two Anthropic models: the vendor line is printed and the watch is asked again (invalid)', async () => {
    const found = await jobsAsked(['claude', '1', 'claude', '2', 'codex', '1'], ['sweep', 'watch']);
    expect(found.prompter.said).toContain(JOB_VENDOR_SAY);
    expect(jobsOf(found).choices.map((choice) => choice.model)).toStrictEqual([
      'claude-sonnet-5-5',
      'gpt-6-luna',
    ]);
  });

  it('[AD-CHO-19] a saved job model that the harness no longer offers is asked again (invalid)', async () => {
    const old = { ...SWEEP_LINE, model: 'claude-opus-4' };
    const answer = sampleAnswer({ machine: 'mbp', prefix: 'mbp', jobs: [old] });
    const found = await jobsAsked(['claude', '1'], ['sweep'], { answer });
    expect(found.prompter.asked).toHaveLength(2);
    expect(jobsOf(found).answer.jobs).toStrictEqual([SWEEP_LINE]);
  });

  it('[AD-CHO-20] three vendor clashes: CheckFailed with the vendor rule (invalid)', async () => {
    const replies = ['claude', '1', 'claude', '2', 'claude', '2', 'claude', '2'];
    const found = await jobsAsked(replies, ['sweep', 'watch']);
    expect(jobFailure(found).message).toBe(VENDOR_LINE);
    expect(jobFailure(found).check).toBe('jobs');
    expect(found.writes).toHaveLength(0);
  });

  it('[AD-CHO-21] a job item with the job clean or the malformed harness Vim is dropped, and a saved vim line that no usable harness offers is asked again (exceptional)', async () => {
    const raw = [SWEEP_LINE, { ...SWEEP_LINE, job: 'clean' }, { ...WATCH_LINE, harness: 'Vim' }, 7];
    expect(decodeJobLines(raw)).toStrictEqual([SWEEP_LINE]);
    expect(decodeJobLines('x')).toStrictEqual([]);
    const text = JSON.stringify({
      ...sampleAnswer({ machine: 'mbp', prefix: 'mbp' }),
      jobs: [
        { ...SWEEP_LINE, job: 'clean' },
        { ...WATCH_LINE, harness: 'vim' },
      ],
    });
    const base = await asked(TWO_LINES, { saved: text });
    const found = await jobsAsked(['claude', '1'], ['sweep'], { answer: answerOf(base) });
    expect(found.prompter.asked).toHaveLength(2);
  });

  it('[AD-CHO-24] a saved job line with an unregistered harness id is decoded as foreign and offered no choice, a malformed id is dropped (invalid)', () => {
    const foreign = { ...WATCH_LINE, harness: 'pi' };
    expect(decodeJobLines([SWEEP_LINE, foreign])).toStrictEqual([SWEEP_LINE, foreign]);
    expect(
      jobChoiceOf(foreign, USABLE, { sweep: 5, watch: 15, polish: 30, heal: 30, triage: 10 }),
    ).toBeUndefined();
    expect(decodeJobLines([{ ...WATCH_LINE, harness: 'Pi' }])).toStrictEqual([]);
    expect(decodeJobLines([{ ...WATCH_LINE, harness: '' }])).toStrictEqual([]);
  });

  it('[AD-CHO-22] the input ends during a job question: CheckFailed "run pnpm contribute --setup in a terminal" (exceptional)', async () => {
    const found = await jobsAsked(['claude'], ['sweep']);
    expect(jobFailure(found).message).toBe('the input ended');
    expect(jobFailure(found).fix).toBe('run pnpm contribute --setup in a terminal');
  });

  it('[AD-CHO-60] --jobs sweep,watch,triage: the triage asks its own harness and model, may run on the vendor of the sweep with no clash, and the saved lines keep the order of the job names (valid)', async () => {
    const found = await jobsAsked(
      ['claude', '1', 'codex', '1', 'claude', '1'],
      ['triage', 'sweep', 'watch'],
    );
    const { answer, choices } = jobsOf(found);
    expect(found.prompter.asked).toStrictEqual([
      'Harness for the sweep job (claude, codex):',
      'Which model for the sweep job? (number):',
      'Harness for the watch job (claude, codex):',
      'Which model for the watch job? (number):',
      'Harness for the triage job (claude, codex):',
      'Which model for the triage job? (number):',
    ]);
    expect(found.prompter.said).not.toContain(JOB_VENDOR_SAY);
    expect(choices.map((choice) => [choice.job, choice.vendor, choice.everyMinutes])).toStrictEqual(
      [
        ['sweep', 'Anthropic', 5],
        ['watch', 'OpenAI', 15],
        ['triage', 'Anthropic', 10],
      ],
    );
    expect(answer.jobs).toStrictEqual([SWEEP_LINE, WATCH_LINE, TRIAGE_LINE]);
    expect(found.writes).toHaveLength(1);
  });

  it('[AD-CHO-61] a saved triage line is used with no question and no write, a saved line whose model no harness offers is asked again, and a triage line is decoded with its minutes (valid, invalid)', async () => {
    const answer = sampleAnswer({ machine: 'mbp', prefix: 'mbp', jobs: [TRIAGE_LINE] });
    const kept = await jobsAsked([], ['triage'], { answer });
    expect(kept.prompter.asked).toStrictEqual([]);
    expect(kept.writes).toHaveLength(0);
    expect(jobsOf(kept).choices.map((choice) => choice.job)).toStrictEqual(['triage']);
    const stale = sampleAnswer({
      machine: 'mbp',
      prefix: 'mbp',
      jobs: [{ ...TRIAGE_LINE, model: 'gone' }],
    });
    const again = await jobsAsked(['claude', '2'], ['triage'], { answer: stale });
    expect(again.prompter.asked).toStrictEqual([
      'Harness for the triage job (claude, codex):',
      'Which model for the triage job? (number):',
    ]);
    expect(jobsOf(again).answer.jobs).toStrictEqual([{ ...TRIAGE_LINE, model: 'claude-opus-5-5' }]);
    expect(decodeJobLines([TRIAGE_LINE, TRIAGE_LINE])).toStrictEqual([TRIAGE_LINE]);
    expect(decodeJobLines([{ ...TRIAGE_LINE, everyMinutes: 1.5 }])).toStrictEqual([]);
  });
});

const FAMILIES: UsableHarness = {
  harness: fakeHarness('claude'),
  version: '2.1.352',
  offer: {
    kept: [
      { model: 'opus', vendor: 'Anthropic' },
      { model: 'sonnet', vendor: 'Anthropic' },
    ],
    dropped: [],
  },
};
const OPUS_PLAN_REVIEW = {
  harness: 'claude',
  model: 'opus',
  workers: 10,
  states: ['plan', 'plan-review', 'red-review', 'code-review'],
} as const;
const SONNET_CODE = {
  harness: 'claude',
  model: 'sonnet',
  workers: 2,
  states: ['red', 'green'],
} as const;

function wide(lines: Answer['lines']): Answer {
  return sampleAnswer({ machine: 'mbp', prefix: 'mbp', lines });
}

describe('answer lines with stages and no worker cap: unit tests generated from this BDD description: Given a saved answer whose lines may name stages and a config with no cap or a cap, When the answer is decoded, checked and asked for, Then a line with stages is kept as written, two lines of one model with different stages are valid, a repeated pair and a bad stage list are refused with the line named, 21 and 33 workers pass with no cap, a cap refuses the total above it, a family name offers every exact id of its family, and an exact id that no family offers is refused (AD-CHO-70 to AD-CHO-77)', () => {
  it('[AD-CHO-70] a saved answer of 21 workers with two staged lines is used with no question, keeps its stages, and passes with no cap and with a cap of 24 (valid)', async () => {
    const answer = wide([
      { harness: 'claude', model: 'opus', workers: 9 },
      OPUS_PLAN_REVIEW,
      SONNET_CODE,
    ]);
    expect(answerProblem(answer, 'octo', [FAMILIES])).toBeUndefined();
    expect(answerProblem(answer, 'octo', [FAMILIES], 24)).toBeUndefined();
    const found = await run(
      readOrAsk(
        { setup: false, login: 'octo', usable: [FAMILIES], host: 'mbp', maxWorkers: 24 },
        {
          prompter: fakePrompter([]),
          answers: fakeFiles({ answer: JSON.stringify(answer) }).answers,
          now: () => SAMPLE_TIME,
        },
      ),
    );
    expect(found).toStrictEqual({ kind: 'ok', value: answer });
  });

  it('[AD-CHO-71] one model on a line with stages and on a line with none is valid, and so are two lines of one model with different stages (valid)', () => {
    expect(
      answerProblem(
        wide([{ harness: 'claude', model: 'opus', workers: 1 }, OPUS_PLAN_REVIEW]),
        'octo',
        [FAMILIES],
      ),
    ).toBeUndefined();
    expect(
      answerProblem(
        wide([
          { ...OPUS_PLAN_REVIEW, states: ['plan'] },
          { ...OPUS_PLAN_REVIEW, states: ['code-review'] },
        ]),
        'octo',
        [FAMILIES],
      ),
    ).toBeUndefined();
  });

  it('[AD-CHO-72] a line that repeats a harness, a model and a set of stages is refused, also when the stages stand in another order (invalid)', () => {
    const twice = 'a harness, model and set of stages appear twice';
    expect(
      answerProblem(
        wide([
          { harness: 'claude', model: 'opus', workers: 1 },
          { harness: 'claude', model: 'opus', workers: 1 },
        ]),
        'octo',
        [FAMILIES],
      ),
    ).toBe(twice);
    expect(
      answerProblem(
        wide([
          { ...OPUS_PLAN_REVIEW, states: ['plan', 'merge'] },
          { ...OPUS_PLAN_REVIEW, states: ['merge', 'plan'] },
        ]),
        'octo',
        [FAMILIES],
      ),
    ).toBe(twice);
  });

  it('[AD-CHO-73] an unknown stage, an empty list and a repeated stage refuse the answer and name the line (invalid)', () => {
    const messageOf = (states: readonly string[]): string => {
      const text = JSON.stringify(
        wide([
          { harness: 'claude', model: 'sonnet', workers: 1 },
          { harness: 'claude', model: 'opus', workers: 1, states },
        ]),
      );
      const decoded = decodeAnswer(text);
      return decoded.kind === 'failure' ? decoded.error.message : 'ok';
    };
    expect(messageOf(['plan', 'building'])).toBe(
      'answer.json is not valid: line 2 (claude opus): states names building, which is not a stage; use plan, plan-review, red, red-review, green, code-review, merge, decide',
    );
    expect(messageOf([])).toBe(
      'answer.json is not valid: line 2 (claude opus): states is empty; name at least one stage or drop it',
    );
    expect(messageOf(['plan', 'red', 'plan'])).toBe(
      'answer.json is not valid: line 2 (claude opus): states names plan twice',
    );
    expect(messageOf(['plan'])).toBe('ok');
    const notList = decodeAnswer(
      JSON.stringify({ ...wide([]), lines: [{ ...SONNET_CODE, states: 'red' }] }),
    );
    expect(notList.kind).toBe('failure');
  });

  it('[AD-CHO-74] a saved answer with a bad stage list is not replaced by the questions, and --setup asks again (exceptional)', async () => {
    const bad = JSON.stringify(wide([{ ...SONNET_CODE, states: ['red', 'nope'] }]));
    const found = await asked([], { saved: bad });
    expect(failureOf(found).message).toBe(
      'answer.json is not valid: line 1 (claude sonnet): states names nope, which is not a stage; use plan, plan-review, red, red-review, green, code-review, merge, decide',
    );
    expect(found.prompter.asked).toStrictEqual([]);
    const kept = await run(found.files.answers.read());
    expect(kept.kind === 'ok' ? kept.value : undefined).toBe(bad);
    const again = await asked(TWO_LINES, { saved: bad, setup: true });
    expect(answerOf(again).lines).toHaveLength(2);
  });

  it('[AD-CHO-75] with no cap 33 and 5000 workers are in range, with a cap of 24 the total of 25 is refused and 24 passes (invalid)', () => {
    const count = (workers: number): Answer =>
      wide([{ harness: 'claude', model: 'claude-sonnet-5-5', workers }]);
    expect(answerProblem(count(33), 'octo', USABLE)).toBeUndefined();
    expect(answerProblem(count(5000), 'octo', USABLE)).toBeUndefined();
    expect(answerProblem(count(24), 'octo', USABLE, 24)).toBeUndefined();
    expect(answerProblem(count(25), 'octo', USABLE, 24)).toBe('25 workers is out of range');
    expect(answerProblem(count(0), 'octo', USABLE)).toBe('0 workers is out of range');
  });

  it('[AD-CHO-76] the question with no cap takes 33 and says 0 or more, and the question with a cap names the range (valid)', async () => {
    const open = await asked(['', 'mbp', '33', '1', 'n', '0']);
    expect(open.prompter.asked).toContain('How many workers on claude? (0 or more):');
    expect(answerOf(open).lines[0]?.workers).toBe(33);
    const capped = await asked(['', 'mbp', '25', '24', '1', 'n', '0'], { maxWorkers: 24 });
    expect(capped.prompter.asked).toContain('How many workers on claude? (0 to 24):');
    expect(answerOf(capped).lines[0]?.workers).toBe(24);
  });

  it('[AD-CHO-77] a family name offers its exact ids, and an id of a family that no line of the offer names is refused (valid, invalid)', () => {
    const line = (model: string): Answer => wide([{ harness: 'claude', model, workers: 1 }]);
    expect(answerProblem(line('opus'), 'octo', [FAMILIES])).toBeUndefined();
    expect(answerProblem(line('claude-opus-5-5'), 'octo', [FAMILIES])).toBeUndefined();
    expect(answerProblem(line('claude-sonnet-9-9'), 'octo', [FAMILIES])).toBeUndefined();
    expect(answerProblem(line('claude-haiku-5-5'), 'octo', [FAMILIES])).toBe(
      'claude no longer offers claude-haiku-5-5',
    );
    expect(answerProblem(line('fable'), 'octo', [FAMILIES])).toBe('claude no longer offers fable');
  });
});
