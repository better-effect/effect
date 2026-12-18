import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run } from '@better-effect/kernel';
import type { CheckLine, MachineReport } from '../agent-director/src/checks.ts';
import { Declined } from '../agent-director/src/errors.ts';
import {
  checkLine,
  confirm,
  GO_PROMPT,
  isGo,
  NO_CAP,
  NOTHING_STARTED,
  statusLines,
  summaryLines,
} from '../agent-director/src/summary.ts';
import type { SummaryInput } from '../agent-director/src/summary.ts';
import { fakeHarness } from './support/agent-director/fake-harness.ts';
import { fakePrompter } from './support/agent-director/fake-prompter.ts';
import {
  sampleAnswer,
  sampleFlags,
  sampleSlot,
  sampleState,
  SAMPLE_REPOSITORY,
} from './support/agent-director/fixtures.ts';

const TESTED = '0.9.5';

const REPORT: MachineReport = {
  lines: [],
  login: 'octo',
  herdrVersion: TESTED,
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
  integrationsToInstall: [],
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

function input(over: Partial<SummaryInput> = {}): SummaryInput {
  return {
    report: REPORT,
    answer: ANSWER,
    slots: ['mbp-worker-1', 'mbp-worker-2', 'mbp-worker-3'],
    flags: sampleFlags(),
    hold: undefined,
    repository: SAMPLE_REPOSITORY,
    tested: TESTED,
    ...over,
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

describe('summary: unit tests generated from this BDD description: Given the report, the answer, the flags and the slots, When the summary is built and the contributor is asked to go, Then the summary names the login, the lines, the caps and the repository, and only the word go continues', () => {
  it('[AD-SUM-01] the summary shows the login, both lines with vendor and count, the slots and the total; checkLine gives "FAIL herdr installed: … . Fix: brew install herdr" (valid)', () => {
    expect(summaryLines(input())).toStrictEqual([
      'Login: octo  Machine: mbp  Prefix: mbp',
      'claude  claude-sonnet-5-5  Anthropic  x2',
      'codex  gpt-6-luna  OpenAI  x1',
      'Slots: mbp-worker-1, mbp-worker-2, mbp-worker-3',
      'Workers: 3',
      'Herdr 0.9.5',
      NO_CAP,
      'This run writes to better-effect/effect as octo.',
    ]);
    const failed: CheckLine = {
      id: '1',
      name: 'herdr installed',
      level: 'FAIL',
      detail: 'herdr is not installed',
      fix: 'brew install herdr',
      stops: true,
    };
    expect(checkLine(failed)).toBe(
      'FAIL herdr installed: herdr is not installed. Fix: brew install herdr',
    );
    expect(checkLine({ ...failed, level: 'OK', detail: '0.9.5', fix: undefined })).toBe(
      'OK   herdr installed: 0.9.5',
    );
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

  it('[AD-SUM-08] another herdr version shows a WARN line (invalid)', () => {
    const lines = summaryLines(
      input({ report: { ...REPORT, herdrVersion: '0.8.0', integrationsToInstall: ['claude'] } }),
    );
    expect(lines).toContain('Herdr 0.8.0');
    expect(lines).toContain('WARN Herdr 0.8.0 is not the tested version 0.9.5');
    expect(lines).toContain('Herdr integration claude: will install');
  });

  it('[AD-SUM-09] the line "This run writes to <R> as <login>." is there, and with --dry-run the go line is not (valid)', () => {
    const lines = summaryLines(input({ flags: sampleFlags({ dryRun: true }) }));
    expect(lines).toContain('This run writes to better-effect/effect as octo.');
    expect(lines).toContain('Dry run: nothing is written to the tracker and no session starts.');
    expect(lines).toContain('Herdr: not checked (--dry-run)');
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
      'A stop by a person holds since 2026-12-18T09:00:00Z.',
      'slot          harness  model              phase  issue  session',
      'mbp-worker-1  claude   claude-sonnet-5-5  free   -      ready',
      'mbp-worker-2  codex    gpt-6-luna         free   -      ready',
    ]);
    if (statusLines(sampleState()).length !== 2) return unreachable('expected a header and a row');
    return undefined;
  });
});
