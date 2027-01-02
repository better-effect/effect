import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { ok, run } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';
import type { UsableHarness } from '../src/checks.ts';
import {
  answerProblem,
  decodeAnswer,
  defaultMachine,
  PREFIX_QUESTION,
  readOrAsk,
} from '../src/choose.ts';
import { askJobs, decodeJobLines, jobChoiceOf, vendorSay } from '../src/choose-jobs.ts';
import { STAGES_QUESTION, stagesParser } from '../src/choose-stages.ts';
import { askModel, vendorLineOf } from '@better-effect/zf-job-contract';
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

const TWO_LINES = ['', 'mbp', '2', '1', '', 'n', '1', '1', ''];

function saved(over: Partial<Answer> = {}): string {
  return JSON.stringify(sampleAnswer({ machine: 'mbp', prefix: 'mbp', ...over }));
}

const MINUTES: Readonly<Record<JobName, number>> = {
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
  over: { readonly answer?: Answer; readonly setup?: boolean; readonly pair?: boolean } = {},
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
        ...(over.pair
          ? {
              plugins: [
                {
                  name: 'polish',
                  model: { phrase: 'polish' },
                  prepare: askModel,
                  fallbackMinutes: 360,
                },
                {
                  name: 'heal',
                  model: { phrase: 'heal' },
                  otherVendorThan: 'polish',
                  prepare: askModel,
                  fallbackMinutes: 60,
                },
              ],
            }
          : {}),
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

const PAIR = { job: 'heal', other: 'polish' } as const;
const POLISH_LINE = {
  job: 'polish',
  harness: 'claude',
  model: 'claude-sonnet-5-5',
  everyMinutes: 360,
} as const;
const HEAL_LINE = {
  job: 'heal',
  harness: 'codex',
  model: 'gpt-6-luna',
  everyMinutes: 60,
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
    const found = await asked(TWO_LINES);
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
      'How many workers on claude? (0 or more):',
      'Which model? (number):',
      STAGES_QUESTION,
      'One more line for claude? (y/n):',
      'How many workers on codex? (0 or more):',
      'Which model? (number):',
      STAGES_QUESTION,
    ]);
    const stageList = [
      '  1. all: every stage',
      '  2. plan',
      '  3. plan-review',
      '  4. red',
      '  5. red-review',
      '  6. green',
      '  7. code-review',
      '  8. merge',
      '  9. decide',
      '  10. review: plan-review, red-review, code-review',
      '  11. implementation: red, green',
    ];
    expect(found.prompter.said).toStrictEqual([
      '  1. claude-sonnet-5-5 (Anthropic)',
      '  2. claude-opus-5-5 (Anthropic)',
      ...stageList,
      '  1. gpt-6-luna (OpenAI)',
      ...stageList,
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
    expect(found.prompter.asked).toHaveLength(9);
    expect(answerOf(found).lines[0]?.model).toBe('claude-sonnet-5-5');
    const other = await asked(TWO_LINES, { saved: saved({ login: 'someone' }) });
    expect(other.prompter.asked).toHaveLength(9);
    const gone = saved({ lines: [{ harness: 'grok', model: 'grok-4.7', workers: 1 }] });
    expect((await asked(TWO_LINES, { saved: gone })).prompter.asked).toHaveLength(9);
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

  it('[AD-CHO-07] a saved answer with a total of 11 workers is used with no question, and a count that is no whole number is asked again (invalid)', async () => {
    const eleven = saved({
      lines: [
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 6 },
        { harness: 'codex', model: 'gpt-6-luna', workers: 5 },
      ],
    });
    const decoded = decodeAnswer(eleven);
    if (decoded.kind !== 'ok') return unreachable('expected a decoded answer');
    expect(answerProblem(decoded.value, 'octo', USABLE)).toBeUndefined();
    expect((await asked([], { saved: eleven })).prompter.asked).toStrictEqual([]);
    const found = await asked(['', 'mbp', '-1', '2', '1', '', 'no', '0']);
    expect(found.prompter.said).toContain(
      'contribute: "-1" is not valid. Expected a whole number, 0 or more.',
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
    expect(found.prompter.asked).toHaveLength(9);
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
      { job: 'polish', harness: 'claude', model: 'claude-sonnet-5-5', everyMinutes: 30 },
    ] as const;
    const found = await asked(TWO_LINES, { saved: saved({ jobs }), setup: true });
    expect(found.prompter.asked).toHaveLength(9);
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

  it('[AD-CHO-26] 9 workers typed on one harness are accepted, and 11 are accepted too (valid)', async () => {
    const nine = await asked(['', 'mbp', '9', '1', '', 'n', '1', '1', '']);
    expect(answerOf(nine).lines).toStrictEqual([
      { harness: 'claude', model: 'claude-sonnet-5-5', workers: 9 },
      { harness: 'codex', model: 'gpt-6-luna', workers: 1 },
    ]);
    expect(nine.prompter.asked).toContain('How many workers on codex? (0 or more):');
    const eleven = await asked(['', 'mbp', '11', '1', '', 'n', '0']);
    expect(eleven.prompter.said.filter((line) => line.startsWith('contribute:'))).toStrictEqual([]);
    expect(answerOf(eleven).lines).toStrictEqual([
      { harness: 'claude', model: 'claude-sonnet-5-5', workers: 11 },
    ]);
  });

  it('[AD-CHO-27] a saved answer of 11 workers on one line is in range, and a line of 0 workers is refused (invalid)', () => {
    const eleven = sampleAnswer({
      machine: 'mbp',
      prefix: 'mbp',
      lines: [{ harness: 'claude', model: 'claude-sonnet-5-5', workers: 11 }],
    });
    expect(answerProblem(eleven, 'octo', USABLE)).toBeUndefined();
    const none = sampleAnswer({
      machine: 'mbp',
      prefix: 'mbp',
      lines: [{ harness: 'claude', model: 'claude-sonnet-5-5', workers: 0 }],
    });
    expect(answerProblem(none, 'octo', USABLE)).toBe('0 workers is out of range');
  });

  it('[AD-CHO-28] 40 workers on the first harness still ask each of its models and the second harness (exceptional)', async () => {
    const found = await asked(['', 'mbp', '40', '1', '', 'y', '3', '1', '', '14', '1', '']);
    expect(found.prompter.asked).toStrictEqual([
      'Machine name ([a-z][a-z0-9-]{0,15}) [mbp-local]:',
      PREFIX_QUESTION,
      'How many workers on claude? (0 or more):',
      'Which model? (number):',
      STAGES_QUESTION,
      'One more line for claude? (y/n):',
      'How many workers on claude? (0 or more):',
      'Which model? (number):',
      STAGES_QUESTION,
      'How many workers on codex? (0 or more):',
      'Which model? (number):',
      STAGES_QUESTION,
    ]);
    expect(answerOf(found).lines).toStrictEqual([
      { harness: 'claude', model: 'claude-sonnet-5-5', workers: 40 },
      { harness: 'claude', model: 'claude-opus-5-5', workers: 3 },
      { harness: 'codex', model: 'gpt-6-luna', workers: 14 },
    ]);
  });

  it('[AD-CHO-29] the stages typed for a line are saved on that line in the order of the process, and a line with no stages typed takes every stage (valid)', async () => {
    const found = await asked([
      '',
      'mbp',
      '1',
      '2',
      'plan-review, plan',
      'y',
      '10',
      '1',
      'red green',
      '3',
      '1',
      'all',
    ]);
    const answer = answerOf(found);
    expect(answer.lines).toStrictEqual([
      { harness: 'claude', model: 'claude-opus-5-5', workers: 1, states: ['plan', 'plan-review'] },
      { harness: 'claude', model: 'claude-sonnet-5-5', workers: 10, states: ['red', 'green'] },
      { harness: 'codex', model: 'gpt-6-luna', workers: 3 },
    ]);
    expect(decodeAnswer(JSON.stringify(answer))).toStrictEqual({ kind: 'ok', value: answer });
    expect(answerProblem(answer, 'octo', USABLE)).toBeUndefined();
    expect((await asked([], { saved: JSON.stringify(answer) })).prompter.asked).toStrictEqual([]);
  });

  it('[AD-CHO-30] a stage name that the process does not have is asked again, and a saved line with no stage or an unknown stage is refused (invalid)', async () => {
    const found = await asked(['', 'mbp', '1', '1', 'plan, coding', 'plan', 'n', '0']);
    expect(found.prompter.said).toContain(
      'contribute: "plan, coding" is not valid. Expected numbers from 1 to 11, or names of the list.',
    );
    expect(answerOf(found).lines).toStrictEqual([
      { harness: 'claude', model: 'claude-sonnet-5-5', workers: 1, states: ['plan'] },
    ]);
    expect(stagesParser('')).toBe('all');
    expect(stagesParser('ALL')).toBe('all');
    expect(stagesParser('decide merge code-review green red-review red plan-review plan')).toBe(
      'all',
    );
    expect(stagesParser('plan,,')).toStrictEqual(['plan']);
    expect(stagesParser('plan,review')).toStrictEqual([
      'plan',
      'plan-review',
      'red-review',
      'code-review',
    ]);
    expect(stagesParser('Implementation')).toStrictEqual(['red', 'green']);
    expect(stagesParser('review, code-review, merge')).toStrictEqual([
      'plan-review',
      'red-review',
      'code-review',
      'merge',
    ]);
    expect(stagesParser('2 10')).toStrictEqual([
      'plan',
      'plan-review',
      'red-review',
      'code-review',
    ]);
    expect(stagesParser('11')).toStrictEqual(['red', 'green']);
    expect(stagesParser('9, 2, merge')).toStrictEqual(['plan', 'merge', 'decide']);
    expect(stagesParser('1')).toBe('all');
    expect(stagesParser('2 1')).toBe('all');
    expect(stagesParser('0')).toBeUndefined();
    expect(stagesParser('12')).toBeUndefined();
    expect(stagesParser('reviews')).toBeUndefined();
    expect(stagesParser('constructor')).toBeUndefined();
    const line = { harness: 'claude', model: 'claude-sonnet-5-5', workers: 1 } as const;
    const empty = sampleAnswer({ machine: 'mbp', prefix: 'mbp', lines: [{ ...line, states: [] }] });
    expect(answerProblem(empty, 'octo', USABLE)).toBe(
      'the line of claude-sonnet-5-5 names no stage',
    );
    const unknown = JSON.stringify({ ...empty, lines: [{ ...line, states: ['coding'] }] });
    expect(decodeAnswer(unknown).kind).toBe('failure');
  });

  it('[AD-CHO-31] a prompter with a menu gets the stage menu and no typed stages question: the marks give the stages, no mark gives every stage, and a prompter whose menu gives nothing gets the numbered list (valid)', async () => {
    const menus: (readonly string[])[] = [];
    const marks = [[0, 8], [], undefined];
    const base = fakePrompter(['', 'mbp', '1', '1', 'y', '1', '1', '1', '1', '4 6']);
    const prompter = {
      ...base,
      choose: (_question: string, options: readonly string[]) => async () => {
        menus.push(options);
        return Promise.resolve(ok(marks[menus.length - 1]));
      },
    };
    const files = fakeFiles({});
    const result = await run(
      readOrAsk(
        { setup: false, login: 'octo', usable: USABLE, host: 'mbp.local' },
        { prompter, answers: files.answers, now: () => SAMPLE_TIME },
      ),
    );
    if (result.kind !== 'ok') return unreachable(`expected an answer, got ${result.kind}`);
    expect(result.value.lines).toStrictEqual([
      {
        harness: 'claude',
        model: 'claude-sonnet-5-5',
        workers: 1,
        states: ['plan', 'plan-review', 'red-review', 'code-review'],
      },
      { harness: 'claude', model: 'claude-opus-5-5', workers: 1 },
      { harness: 'codex', model: 'gpt-6-luna', workers: 1, states: ['red', 'green'] },
    ]);
    expect(menus[0]).toStrictEqual([
      'plan',
      'plan-review',
      'red',
      'red-review',
      'green',
      'code-review',
      'merge',
      'decide',
      'review: plan-review, red-review, code-review',
      'implementation: red, green',
    ]);
    expect(base.asked.filter((question) => question === STAGES_QUESTION)).toHaveLength(1);
    expect(base.said).toContain('Stages: plan, plan-review, red-review, code-review');
    expect(base.said).toContain('Stages: every stage');
    return undefined;
  });

  it('[AD-CHO-32] --setup offers the machine, the prefix and the lines of last time: Enter keeps each, and n to the lines asks them again (valid)', async () => {
    const lines = [
      { harness: 'claude', model: 'claude-opus-5-5', workers: 3, states: ['plan'] },
      { harness: 'codex', model: 'gpt-6-luna', workers: 2 },
    ] as const;
    const last = saved({ machine: 'dev1', prefix: 'dev', lines });
    const kept = await asked(['', '', '', 'y'], { saved: last, setup: true });
    expect(kept.prompter.asked).toStrictEqual([
      'Machine name ([a-z][a-z0-9-]{0,15}) [dev1]:',
      'Prefix of your slots ([a-z][a-z0-9]{0,15}) [dev]:',
      'Keep these lines for claude? (y/n) [y]:',
      'Keep these lines for codex? (y/n) [y]:',
    ]);
    expect(kept.prompter.said).toStrictEqual([
      'Last time on claude:',
      '  claude-opus-5-5  x3  stages: plan',
      'Last time on codex:',
      '  gpt-6-luna  x2  stages: every stage',
    ]);
    expect(answerOf(kept)).toMatchObject({ machine: 'dev1', prefix: 'dev', lines });
    const changed = await asked(['dev2', '', 'n', '4', '1', '', 'n', ''], {
      saved: last,
      setup: true,
    });
    expect(answerOf(changed)).toMatchObject({
      machine: 'dev2',
      prefix: 'dev',
      lines: [{ harness: 'claude', model: 'claude-sonnet-5-5', workers: 4 }, lines[1]],
    });
  });

  it('[AD-CHO-33] a line of last time whose model is gone and an answer of another login are not offered (invalid)', async () => {
    const gone = saved({
      lines: [
        { harness: 'claude', model: 'claude-opus-4', workers: 1 },
        { harness: 'codex', model: 'gpt-6-luna', workers: 2 },
      ],
    });
    const found = await asked(['', '', '0', ''], { saved: gone, setup: true });
    expect(found.prompter.asked).toStrictEqual([
      'Machine name ([a-z][a-z0-9-]{0,15}) [mbp]:',
      'Prefix of your slots ([a-z][a-z0-9]{0,15}) [mbp]:',
      'How many workers on claude? (0 or more):',
      'Keep these lines for codex? (y/n) [y]:',
    ]);
    expect(answerOf(found).lines).toStrictEqual([
      { harness: 'codex', model: 'gpt-6-luna', workers: 2 },
    ]);
    const other = await asked(TWO_LINES, { saved: saved({ login: 'someone' }), setup: true });
    expect(other.prompter.asked[0]).toBe('Machine name ([a-z][a-z0-9-]{0,15}) [mbp-local]:');
    expect(other.prompter.asked[1]).toBe(PREFIX_QUESTION);
    expect(other.prompter.asked).not.toContain('Keep these lines for claude? (y/n) [y]:');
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

  it('[AD-CHO-14] --jobs polish,heal: polish on claude, heal on codex, one write with both job lines (valid)', async () => {
    const found = await jobsAsked(['claude', '1', 'codex', '1'], ['polish', 'heal']);
    const { answer, choices } = jobsOf(found);
    expect(found.prompter.asked).toStrictEqual([
      'Harness for the polish job (claude, codex):',
      'Which model for the polish job? (number):',
      'Harness for the heal job (claude, codex):',
      'Which model for the heal job? (number):',
    ]);
    expect(answer.jobs).toStrictEqual([POLISH_LINE, HEAL_LINE]);
    expect(choices.map((choice) => choice.vendor)).toStrictEqual(['Anthropic', 'OpenAI']);
    expect(found.writes).toHaveLength(1);
  });

  it('[AD-CHO-15] a saved answer with the same jobs asks nothing and writes nothing (valid)', async () => {
    const answer = sampleAnswer({ machine: 'mbp', prefix: 'mbp', jobs: [POLISH_LINE, HEAL_LINE] });
    const found = await jobsAsked([], ['polish', 'heal'], { answer });
    expect(found.prompter.asked).toStrictEqual([]);
    expect(jobsOf(found).choices).toHaveLength(2);
    expect(found.writes).toHaveLength(0);
  });

  it('[AD-CHO-16] a saved polish and --jobs polish,heal: only the heal is asked (valid)', async () => {
    const answer = sampleAnswer({ machine: 'mbp', prefix: 'mbp', jobs: [POLISH_LINE] });
    const found = await jobsAsked(['codex', '1'], ['polish', 'heal'], { answer });
    expect(found.prompter.asked).toStrictEqual([
      'Harness for the heal job (claude, codex):',
      'Which model for the heal job? (number):',
    ]);
    expect(jobsOf(found).answer.jobs).toStrictEqual([POLISH_LINE, HEAL_LINE]);
  });

  it('[AD-CHO-17] no --jobs: no question, the saved job lines stay and no choice is made (valid)', async () => {
    const answer = sampleAnswer({ machine: 'mbp', prefix: 'mbp', jobs: [POLISH_LINE] });
    const found = await jobsAsked([], [], { answer });
    expect(jobsOf(found)).toStrictEqual({ answer, choices: [] });
    expect(found.prompter.asked).toStrictEqual([]);
    expect(found.writes).toHaveLength(0);
  });

  it('[AD-CHO-18] polish and heal on two Anthropic models: the vendor line is printed and the heal is asked again (invalid)', async () => {
    const found = await jobsAsked(
      ['claude', '1', 'claude', '2', 'codex', '1'],
      ['polish', 'heal'],
      { pair: true },
    );
    expect(found.prompter.said).toContain(vendorSay(PAIR));
    expect(jobsOf(found).choices.map((choice) => choice.model)).toStrictEqual([
      'claude-sonnet-5-5',
      'gpt-6-luna',
    ]);
  });

  it('[AD-CHO-19] a saved job model that the harness no longer offers is asked again (invalid)', async () => {
    const old = { ...POLISH_LINE, model: 'claude-opus-4' };
    const answer = sampleAnswer({ machine: 'mbp', prefix: 'mbp', jobs: [old] });
    const found = await jobsAsked(['claude', '1'], ['polish'], { answer });
    expect(found.prompter.asked).toHaveLength(2);
    expect(jobsOf(found).answer.jobs).toStrictEqual([POLISH_LINE]);
  });

  it('[AD-CHO-20] three vendor clashes: CheckFailed with the vendor rule (invalid)', async () => {
    const replies = ['claude', '1', 'claude', '2', 'claude', '2', 'claude', '2'];
    const found = await jobsAsked(replies, ['polish', 'heal'], { pair: true });
    expect(jobFailure(found).message).toBe(vendorLineOf(PAIR));
    expect(jobFailure(found).check).toBe('jobs');
    expect(found.writes).toHaveLength(0);
  });

  it('[AD-CHO-21] a job item with the job clean or the malformed harness Vim is dropped, and a saved vim line that no usable harness offers is asked again (exceptional)', async () => {
    const raw = [
      POLISH_LINE,
      { ...POLISH_LINE, job: 'clean' },
      { ...HEAL_LINE, harness: 'Vim' },
      7,
    ];
    expect(decodeJobLines(raw)).toStrictEqual([POLISH_LINE]);
    expect(decodeJobLines('x')).toStrictEqual([]);
    const text = JSON.stringify({
      ...sampleAnswer({ machine: 'mbp', prefix: 'mbp' }),
      jobs: [
        { ...POLISH_LINE, job: 'clean' },
        { ...HEAL_LINE, harness: 'vim' },
      ],
    });
    const base = await asked(TWO_LINES, { saved: text });
    const found = await jobsAsked(['claude', '1'], ['polish'], { answer: answerOf(base) });
    expect(found.prompter.asked).toHaveLength(2);
  });

  it('[AD-CHO-24] a saved job line with an unregistered harness id is decoded as foreign and offered no choice, a malformed id is dropped (invalid)', () => {
    const foreign = { ...HEAL_LINE, harness: 'pi' };
    expect(decodeJobLines([POLISH_LINE, foreign])).toStrictEqual([POLISH_LINE, foreign]);
    expect(jobChoiceOf(foreign, USABLE, { polish: 30, heal: 30, triage: 10 })).toBeUndefined();
    expect(decodeJobLines([{ ...HEAL_LINE, harness: 'Pi' }])).toStrictEqual([]);
    expect(decodeJobLines([{ ...HEAL_LINE, harness: '' }])).toStrictEqual([]);
  });

  it('[AD-CHO-22] the input ends during a job question: CheckFailed "run pnpm contribute --setup in a terminal" (exceptional)', async () => {
    const found = await jobsAsked(['claude'], ['polish']);
    expect(jobFailure(found).message).toBe('the input ended');
    expect(jobFailure(found).fix).toBe('run pnpm contribute --setup in a terminal');
  });

  it('[AD-CHO-60] --jobs polish,heal,triage: the triage asks its own harness and model, may run on the vendor of the polish with no clash, and the saved lines keep the order of the job names (valid)', async () => {
    const found = await jobsAsked(
      ['claude', '1', 'codex', '1', 'claude', '1'],
      ['triage', 'polish', 'heal'],
    );
    const { answer, choices } = jobsOf(found);
    expect(found.prompter.asked).toStrictEqual([
      'Harness for the polish job (claude, codex):',
      'Which model for the polish job? (number):',
      'Harness for the heal job (claude, codex):',
      'Which model for the heal job? (number):',
      'Harness for the triage job (claude, codex):',
      'Which model for the triage job? (number):',
    ]);
    expect(found.prompter.said).not.toContain(vendorSay(PAIR));
    expect(choices.map((choice) => [choice.job, choice.vendor, choice.everyMinutes])).toStrictEqual(
      [
        ['polish', 'Anthropic', 360],
        ['heal', 'OpenAI', 60],
        ['triage', 'Anthropic', 10],
      ],
    );
    expect(answer.jobs).toStrictEqual([POLISH_LINE, HEAL_LINE, TRIAGE_LINE]);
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
