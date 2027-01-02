import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run } from '@better-effect/kernel';
import type { CheckLine, MachineReport } from '../src/checks.ts';
import type { JobChoice, JobLine } from '@better-effect/zf-model';
import type { JobLease } from '@better-effect/zf-jobs';
import { Declined } from '@better-effect/zf-model';
import {
  checkLine,
  confirm,
  GO_AGAIN,
  GO_PROMPT,
  isGo,
  NO_CAP,
  NOTHING_STARTED,
  statusLines,
  jobSummaryLines,
  summaryLines,
  untakenLines,
} from '../src/summary.ts';
import type { JobSummaryInput, SummaryInput } from '../src/summary.ts';
import { codexHarness } from '@better-effect/zf-harness-codex';
import { herdrHost } from '@better-effect/zf-session-host-herdr';
import { fakeHarness, probeHost } from '@better-effect/zf-harness-contract/testkit';
import {
  fakePrompter,
  sampleAnswer,
  sampleFlags,
  sampleSlot,
  sampleState,
  SAMPLE_REPOSITORY,
} from '@better-effect/zf-testkit';

const TESTED = '0.1.23';

const REPORT: MachineReport = {
  lines: [],
  login: 'octo',
  coreVersion: TESTED,
  policy: undefined,
  usable: [
    {
      harness: fakeHarness('claude'),
      version: '2.1.352',
      offer: { kept: [{ model: 'claude-sonnet-5-5', vendor: 'Anthropic' }], dropped: [] },
    },
    {
      harness: fakeHarness('codex'),
      version: '0.178.0',
      offer: { kept: [{ model: 'gpt-6-luna', vendor: 'OpenAI' }], dropped: [] },
    },
  ],
  telemetry: true,
};

const ANSWER = sampleAnswer({
  machine: 'mbp',
  prefix: 'mbp',
  lines: [
    { harness: 'claude', model: 'claude-sonnet-5-5', workers: 2 },
    { harness: 'codex', model: 'gpt-6-luna', workers: 1 },
  ],
});

const CODEX_WARNING = codexHarness(probeHost()).session.startNotice ?? '';
const NOTICES = [{ id: 'codex', text: CODEX_WARNING }];

function input(over: Partial<SummaryInput> = {}): SummaryInput {
  return {
    report: REPORT,
    answer: ANSWER,
    slots: ['mbp-worker-1', 'mbp-worker-2', 'mbp-worker-3'],
    flags: sampleFlags(),
    hold: undefined,
    repository: SAMPLE_REPOSITORY,
    host: herdrHost,
    placement: undefined,
    notices: NOTICES,
    ...over,
  };
}

const SWEEP_CHOICE: JobChoice = {
  job: 'sweep',
  harness: 'claude',
  model: 'claude-sonnet-5-5',
  vendor: 'Anthropic',
  everyMinutes: 360,
};
const WATCH_CHOICE: JobChoice = {
  job: 'watch',
  harness: 'codex',
  model: 'gpt-6-luna',
  vendor: 'OpenAI',
  everyMinutes: 10,
};
const WATCH_CHOICE_CLAUDE: JobChoice = {
  job: 'watch',
  harness: 'claude',
  model: 'claude-sonnet-5-5',
  vendor: 'Anthropic',
  everyMinutes: 10,
};
const SWEEP_SAVED: JobLine = {
  job: 'sweep',
  harness: 'claude',
  model: 'claude-sonnet-5-5',
  everyMinutes: 360,
};
const SUMMARY_NOW = Date.parse('2026-12-18T10:00:00.000Z');

function jobInput(over: Partial<JobSummaryInput> = {}): JobSummaryInput {
  return {
    choices: [SWEEP_CHOICE, WATCH_CHOICE],
    saved: [],
    prefix: 'mbp',
    repository: SAMPLE_REPOSITORY,
    login: 'octo',
    leases: undefined,
    agentIDOf: (slot) => `octo/mbp/${slot}`,
    now: SUMMARY_NOW,
    ...over,
  };
}

function heldLease(
  job: JobLease['job'],
  holder: string,
  vendor: string,
  leaseUntil = '2026-12-18T12:00:00.000Z',
): JobLease {
  return {
    id: 1,
    issue: 7,
    createdAt: '2026-12-18T09:00:00.000Z',
    updatedAt: '2026-12-18T09:50:00.000Z',
    author: 'ann',
    job,
    holder,
    model: 'm',
    vendor,
    leaseUntil,
    run: undefined,
  };
}

async function confirmed(replies: readonly string[]): Promise<{
  readonly kind: string;
  readonly said: readonly string[];
  readonly asked: readonly string[];
  readonly error: unknown;
}> {
  const prompter = fakePrompter(replies);
  const result = await run(confirm(prompter));
  return {
    kind: result.kind,
    said: prompter.said,
    asked: prompter.asked,
    error: result.kind === 'failure' ? result.error : undefined,
  };
}

describe('summary: unit tests generated from this BDD description: Given the report, the answer, the flags and the slots, When the summary is built and the contributor is asked to go, Then the summary names the login, the lines, the caps and the repository, says in one line whether the sessions show as tabs in a Herdr space or stay hidden, and only the word go continues', () => {
  it('[AD-SUM-01] the summary shows the login, both lines with vendor and count, the slots and the total; checkLine gives "FAIL herdr-core installed: … . Fix: install herdr-core (the hc command)" (valid)', () => {
    expect(summaryLines(input())).toStrictEqual([
      'Login: octo  Machine: mbp  Prefix: mbp',
      'claude  claude-sonnet-5-5  Anthropic  x2',
      'codex  gpt-6-luna  OpenAI  x1',
      'Slots: mbp-worker-1, mbp-worker-2, mbp-worker-3',
      'Workers: 3',
      'herdr-core 0.1.23',
      'Herdr window: the sessions stay hidden. Give --space <id> to show each one as a tab.',
      CODEX_WARNING,
      NO_CAP,
      'This run writes to better-effect/effect as octo.',
    ]);
    const failed: CheckLine = {
      id: '1',
      name: 'herdr-core installed',
      level: 'FAIL',
      detail: 'hc is not installed',
      fix: 'install herdr-core (the hc command)',
      stops: true,
    };
    expect(checkLine(failed)).toBe(
      'FAIL herdr-core installed: hc is not installed. Fix: install herdr-core (the hc command)',
    );
    expect(checkLine({ ...failed, level: 'OK', detail: '0.1.23', fix: undefined })).toBe(
      'OK   herdr-core installed: 0.1.23',
    );
  });

  it('[AD-SUM-06] a known space is named in one line, an unknown space says that the sessions stay hidden and names --space, and a dry run prints neither (valid, invalid)', () => {
    const known = summaryLines(input({ placement: 'sp7' }));
    expect(known.filter((line) => line.startsWith('Herdr window'))).toStrictEqual([
      'Herdr window: each session shows as a tab in the space sp7.',
    ]);
    const hidden = summaryLines(input());
    expect(hidden.filter((line) => line.startsWith('Herdr window'))).toStrictEqual([
      'Herdr window: the sessions stay hidden. Give --space <id> to show each one as a tab.',
    ]);
    const dry = summaryLines(input({ flags: sampleFlags({ dryRun: true }), placement: 'sp7' }));
    expect(dry.some((line) => line.startsWith('Herdr window'))).toBe(false);
  });

  it('[AD-SUM-02] "GO " with a space and capitals continues (valid)', async () => {
    expect(isGo('GO ')).toBe(true);
    const found = await confirmed(['GO ']);
    expect(found.kind).toBe('ok');
    expect(found.asked).toStrictEqual([GO_PROMPT]);
    expect(found.said).toStrictEqual([]);
  });

  it('[AD-SUM-03] "yes" fails with Declined and prints "Nothing started." (exceptional)', async () => {
    const found = await confirmed(['yes']);
    expect(found.kind).toBe('failure');
    expect(found.error).toBeInstanceOf(Declined);
    expect(found.said).toStrictEqual([NOTHING_STARTED]);
    expect(isGo('go now')).toBe(false);
  });

  it('[AD-SUM-04] the end of the input fails with Declined (exceptional)', async () => {
    const found = await confirmed([]);
    expect(found.kind).toBe('failure');
    expect(found.error).toBeInstanceOf(Declined);
    expect(found.said).toStrictEqual([NOTHING_STARTED]);
  });

  it('[AD-SUM-22] an empty answer to the go question is asked one more time: go then starts, and a second empty answer starts nothing (valid, invalid)', async () => {
    const started = fakePrompter(['', 'go']);
    expect((await run(confirm(started))).kind).toBe('ok');
    expect(started.asked).toStrictEqual([GO_PROMPT, GO_AGAIN]);
    const twice = fakePrompter(['  ', '', 'go']);
    expect((await run(confirm(twice))).kind).toBe('failure');
    expect(twice.asked).toStrictEqual([GO_PROMPT, GO_AGAIN]);
    expect(twice.said).toStrictEqual([NOTHING_STARTED]);
    const other = fakePrompter(['no', 'go']);
    expect((await run(confirm(other))).kind).toBe('failure');
    expect(other.asked).toStrictEqual([GO_PROMPT]);
  });

  it('[AD-SUM-05c] a codex line adds the warning about the config.toml of Codex, a claude line does not (valid)', () => {
    const lines = summaryLines(input());
    expect(lines.includes(CODEX_WARNING)).toBe(lines.some((line) => line.startsWith('codex ')));
  });

  it('[AD-SUM-05b] --states shows the allowed stages and no flag shows no line (valid)', () => {
    const lines = summaryLines(input({ flags: sampleFlags({ states: ['plan', 'red'] }) }));
    expect(lines).toContain('States: plan, red');
    expect(summaryLines(input()).some((line) => line.startsWith('States:'))).toBe(false);
  });

  it('[AD-SUM-05] --base-ref origin/issue-3562 --only 12 --max-items 1 shows the ref, the allow list and the cap (valid)', () => {
    const lines = summaryLines(
      input({
        flags: sampleFlags({
          baseRef: 'origin/issue-3562',
          only: [12, 13],
          maxItems: 1,
          maxItemsPerSlot: 2,
          maxMinutes: 30,
          maxPrs: 0,
          once: true,
        }),
      }),
    );
    expect(lines).toContain('Base ref: origin/issue-3562');
    expect(lines).toContain('Only: #12, #13');
    expect(lines).toContain('Cap: --max-items 1');
    expect(lines).toContain('Cap: --max-items-per-slot 2');
    expect(lines).toContain('Cap: --max-minutes 30');
    expect(lines).toContain('Cap: --max-prs 0');
    expect(lines).toContain('Cap: --once');
    expect(lines).not.toContain(NO_CAP);
  });

  it('[AD-SUM-06] no cap flag shows "no cap: the run goes on until a person stops it" (valid)', () => {
    expect(summaryLines(input())).toContain('no cap: the run goes on until a person stops it');
  });

  it('[AD-SUM-07] a hold shows "A stop by a person holds since <time>. Your go lifts it." (valid)', () => {
    const lines = summaryLines(input({ hold: { at: '2026-12-18T09:00:00Z', by: 'sigint' } }));
    expect(lines).toContain(
      'A stop by a person holds since 2026-12-18T09:00:00Z. Your go lifts it.',
    );
    expect(summaryLines(input({ hold: null }))).not.toContain(
      'A stop by a person holds since null. Your go lifts it.',
    );
  });

  it('[AD-SUM-08] another herdr-core version shows a WARN line (invalid)', () => {
    const lines = summaryLines(input({ report: { ...REPORT, coreVersion: '0.8.0' } }));
    expect(lines).toContain('herdr-core 0.8.0');
    expect(lines).toContain('WARN herdr-core 0.8.0 is not the tested version 0.1.23');
  });

  it('[AD-SUM-09] the line "This run writes to <R> as <login>." is there, and with --dry-run the go line is not (valid)', () => {
    const lines = summaryLines(input({ flags: sampleFlags({ dryRun: true }) }));
    expect(lines).toContain('This run writes to better-effect/effect as octo.');
    expect(lines).toContain('Dry run: nothing is written to the tracker and no session starts.');
    expect(lines).toContain('herdr-core: not checked (--dry-run)');
    expect(lines.join('\n')).not.toContain('Type go');
  });

  it('[AD-SUM-10] statusLines with no state file says so; with a state it gives one row per slot (valid)', () => {
    expect(statusLines(undefined)).toStrictEqual([
      'contribute: no state file. No agent-director ran on this machine.',
    ]);
    const state = sampleState({
      hold: { at: '2026-12-18T09:00:00Z', by: 'cap' },
      slots: [
        sampleSlot(),
        sampleSlot({ slot: 'mbp-worker-2', harness: 'codex', model: 'gpt-6-luna' }),
      ],
    });
    expect(statusLines(state)).toStrictEqual([
      'A cap stop holds since 2026-12-18T09:00:00Z.',
      'slot          harness  model              phase  issue  session',
      'mbp-worker-1  claude   claude-sonnet-5-5  free   -      ready',
      'mbp-worker-2  codex    gpt-6-luna         free   -      ready',
    ]);
    if (statusLines(sampleState()).length !== 2) return unreachable('expected a header and a row');
    return undefined;
  });

  it('[AD-SUM-11] with job choices the summary lists one line per job, the WARN about gh and git push and the note that job slots do not count (valid)', () => {
    const lines = jobSummaryLines(jobInput());
    expect(lines).toStrictEqual([
      'Job sweep  claude  claude-sonnet-5-5  Anthropic  every 360 min  slot mbp-sweep',
      'Job watch  codex  gpt-6-luna  OpenAI  every 10 min  slot mbp-watch',
      'WARN a job session keeps gh and git push: its model writes to better-effect/effect as octo itself.',
      'Job slots do not count in the workers.',
    ]);
    expect(summaryLines(input({ jobs: jobInput() }))).toContain(
      'Job slots do not count in the workers.',
    );
    expect(summaryLines(input()).join('\n')).not.toContain('Job ');
  });

  it('[AD-SUM-23] the WARN about the model of a job stands only when a chosen job has one (valid, invalid)', () => {
    const code: JobChoice = {
      job: 'broom',
      harness: 'code',
      model: 'none',
      everyMinutes: 10,
      vendor: 'code',
    };
    const warned = (choices: readonly JobChoice[]) =>
      jobSummaryLines(jobInput({ choices })).some((line) => line.startsWith('WARN a job session'));
    expect(warned([code])).toBe(false);
    expect(warned([code, WATCH_CHOICE_CLAUDE])).toBe(true);
    expect(jobSummaryLines(jobInput({ choices: [code] }))).toContain(
      'Job broom  code  none  code  every 10 min  slot mbp-broom',
    );
  });

  it('[AD-SUM-12] no choices and no saved job line gives no job line at all (valid)', () => {
    expect(jobSummaryLines(jobInput({ choices: [], saved: [] }))).toStrictEqual([]);
  });

  it('[AD-SUM-13] no choices but a saved job line says "Jobs: off" and that a lease of this machine is released after go (valid)', () => {
    expect(jobSummaryLines(jobInput({ choices: [], saved: [SWEEP_SAVED] }))).toStrictEqual([
      'Jobs: off. A lease of this machine for sweep is released after go.',
    ]);
  });

  it('[AD-SUM-14] a dry run with no lease says the lease is free, with a live lease of another holder says this machine waits as a standby (valid)', () => {
    const free = jobSummaryLines(jobInput({ leases: [] }));
    expect(free).toContain('Lease sweep: free; this machine takes it after go.');
    expect(free).toContain('Lease watch: free; this machine takes it after go.');
    const held = jobSummaryLines(
      jobInput({ leases: [heldLease('sweep', 'ann/laptop/ann-sweep', 'claude')] }),
    );
    expect(held).toContain(
      'Lease sweep: held by ann/laptop/ann-sweep until 2026-12-18T12:00:00.000Z; this machine waits as a standby.',
    );
  });

  it('[AD-SUM-15] a live lease of the counterpart job on the same vendor gives a WARN line with the vendor rule (invalid)', () => {
    const lines = jobSummaryLines(
      jobInput({
        choices: [WATCH_CHOICE_CLAUDE],
        leases: [heldLease('sweep', 'ann/laptop/ann-sweep', 'Anthropic')],
      }),
    );
    expect(lines).toContain(
      'WARN lease watch: the watch runs on a model of another vendor than the sweep (ann/laptop/ann-sweep uses Anthropic).',
    );
  });

  it('[AD-SUM-16] an expired lease counts as free (exceptional)', () => {
    const expired = heldLease(
      'sweep',
      'ann/laptop/ann-sweep',
      'claude',
      '2026-12-18T08:00:00.000Z',
    );
    expect(jobSummaryLines(jobInput({ leases: [expired] }))).toContain(
      'Lease sweep: free; this machine takes it after go.',
    );
  });

  it('[AD-SUM-17] a go lifts the hold of a person, a cap and a breaker; a team stop on the sweep log holds until it is removed (valid, invalid)', () => {
    const at = '2026-12-18T09:00:00Z';
    for (const by of ['sigint', 'stop-flag', 'stop-file'] as const) {
      expect(summaryLines(input({ hold: { at, by } }))).toContain(
        `A stop by a person holds since ${at}. Your go lifts it.`,
      );
    }
    expect(summaryLines(input({ hold: { at, by: 'cap' } }))).toContain(
      `A cap stop holds since ${at}. Your go lifts it.`,
    );
    expect(summaryLines(input({ hold: { at, by: 'breaker' } }))).toContain(
      `A breaker stop holds since ${at}. Your go lifts it.`,
    );
    const team = summaryLines(input({ hold: { at, by: 'sweep-log' } }));
    expect(team).toContain(
      `A team stop on the sweep log holds since ${at}. It holds until the team stop is removed.`,
    );
    expect(team.some((line) => line.includes('Your go lifts it'))).toBe(false);
    expect(statusLines(sampleState({ hold: { at, by: 'sweep-log' } }))[0]).toBe(
      `A team stop on the sweep log holds since ${at}.`,
    );
  });

  it('[AD-SUM-18] two codex lines give one notice and no codex line gives none (valid, invalid)', () => {
    const twice = sampleAnswer({
      lines: [
        { harness: 'codex', model: 'gpt-6-luna', workers: 1 },
        { harness: 'codex', model: 'gpt-6-sol', workers: 1 },
      ],
    });
    expect(
      summaryLines(input({ answer: twice })).filter((line) => line === CODEX_WARNING),
    ).toHaveLength(1);
    const claudeOnly = sampleAnswer({
      lines: [{ harness: 'claude', model: 'claude-sonnet-5-5', workers: 1 }],
    });
    expect(summaryLines(input({ answer: claudeOnly })).includes(CODEX_WARNING)).toBe(false);
    expect(CODEX_WARNING).not.toBe('');
  });

  it('[AD-SUM-19] a line of an unregistered harness gives no notice and no error, and two harnesses with a notice give both in registry order (exceptional)', () => {
    const foreign = sampleAnswer({ lines: [{ harness: 'pi', model: 'pi-1', workers: 1 }] });
    const lines = summaryLines(input({ answer: foreign }));
    expect(lines.includes(CODEX_WARNING)).toBe(false);
    expect(lines[1]).toBe('pi  pi-1  unknown  x1');
    const both = sampleAnswer({
      lines: [
        { harness: 'grok', model: 'grok-4', workers: 1 },
        { harness: 'codex', model: 'gpt-6-luna', workers: 1 },
      ],
    });
    const notices = [
      { id: 'codex', text: 'first' },
      { id: 'grok', text: 'second' },
    ];
    const shown = summaryLines(input({ answer: both, notices }));
    expect(shown.indexOf('first')).toBeGreaterThan(-1);
    expect(shown.indexOf('first')).toBeLessThan(shown.indexOf('second'));
  });

  it('[AD-SUM-20] the summary lists --allow-unpriced among the flags of the start when it is set, and not otherwise (valid)', () => {
    const plain = summaryLines(input({}));
    expect(plain.some((line) => line.includes('--allow-unpriced'))).toBe(false);
    const flagged = summaryLines(input({ flags: sampleFlags({ allowUnpriced: true }) }));
    expect(flagged).toContain('Cap: --allow-unpriced');
  });

  it('[AD-SUM-21] the summary shows the stages of a line, and names the stages that no worker of the machine takes (valid)', () => {
    const plain = summaryLines(input({}));
    expect(plain.some((line) => line.includes('stages:'))).toBe(false);
    expect(plain.some((line) => line.startsWith('No worker of this machine takes'))).toBe(false);
    const staged = sampleAnswer({
      machine: 'mbp',
      prefix: 'mbp',
      lines: [
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 2, states: ['red', 'green'] },
        { harness: 'codex', model: 'gpt-6-luna', workers: 1, states: ['red-review'] },
      ],
    });
    const shown = summaryLines(input({ answer: staged }));
    expect(shown).toContain('claude  claude-sonnet-5-5  Anthropic  x2  stages: red, green');
    expect(shown).toContain(
      'No worker of this machine takes: plan, plan-review, code-review, merge, decide. Another machine must take them.',
    );
    const open = sampleAnswer({
      machine: 'mbp',
      prefix: 'mbp',
      lines: [
        { harness: 'claude', model: 'claude-sonnet-5-5', workers: 2, states: ['red'] },
        { harness: 'codex', model: 'gpt-6-luna', workers: 1 },
      ],
    });
    expect(untakenLines(open)).toStrictEqual([]);
  });
});
