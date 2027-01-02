import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { Answer } from '@better-effect/zf-model';
import { DEFAULT_PRICES, readPrices } from '@better-effect/zf-pricing';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import { sampleAnswer, sampleConfig } from '@better-effect/zf-testkit';
import { JOB_KEY_OFF, JOB_NOT_OFFERED } from '../src/jobs-to-start.ts';
import { reloadPortOf } from '../src/reload-port.ts';
import type { ReloadInput } from '../src/reload-port.ts';

const MODEL = 'claude-sonnet-5-5';
const CLAUDE = fakeHarness('claude');

function reportOf(model: string, leftOut: readonly string[] = []): ReloadInput['report'] {
  const offer = { kept: [{ model, vendor: 'Anthropic' }], dropped: [] };
  return { usable: [{ harness: CLAUDE, version: '1', offer }], leftOut };
}

function portOf(over: Partial<ReloadInput> = {}) {
  return reloadPortOf({
    flags: { config: 'ze-factory/config/ze-factory.json', allowUnpriced: false, jobs: [] },
    cwd: '/clone',
    mainClone: '/clone',
    login: 'octo',
    report: reportOf(MODEL),
    prices: { file: DEFAULT_PRICES, read: () => readPrices(DEFAULT_PRICES) },
    harnesses: [CLAUDE],
    ...over,
  });
}

function answerOf(lines: Answer['lines'], login = 'octo'): string {
  return JSON.stringify({ ...sampleAnswer({ machine: 'mbp', prefix: 'mbp' }), login, lines });
}

const GOOD: Answer['lines'] = [{ harness: 'claude', model: MODEL, workers: 2 }];

function saidOf(text: string, over: Partial<ReloadInput> = {}): string {
  const found = portOf(over).answerOf(text);
  return found.kind === 'ok' ? 'ok' : found.error.message;
}

describe('reload port: unit tests generated from this BDD description: Given the checks of the start, When the runner reads its config or answer.json again, Then the path of the config is the path in the repository, a good text decodes, and a wrong value, another login, a harness or a model that the start did not offer and a model with no price are refused with the reason, and the jobs of the file are planned by the config key jobs.fromAnswer, the --jobs flag and the offer of the start', () => {
  it('[AD-RLP-01] the config path is relative to the clone and a config decodes as at a start (valid, invalid)', () => {
    const port = portOf();
    expect(port.configPath).toBe('ze-factory/config/ze-factory.json');
    expect(port.configOf(JSON.stringify(sampleConfig()))).toStrictEqual(ok(sampleConfig()));
    expect(port.configOf('{').kind).toBe('failure');
  });

  it('[AD-RLP-02] a team of offered and priced models is taken (valid)', () => {
    expect(saidOf(answerOf(GOOD))).toBe('ok');
  });

  it('[AD-RLP-03] a text that is not JSON, another login, a model and a harness that are not offered are refused (invalid)', () => {
    expect(saidOf('{')).toContain('is not JSON');
    expect(saidOf(answerOf(GOOD, 'other'))).toContain('is for other, not octo');
    expect(saidOf(answerOf([{ harness: 'claude', model: 'claude-old', workers: 1 }]))).toContain(
      'no longer offers claude-old',
    );
    expect(saidOf(answerOf([{ harness: 'codex', model: 'gpt-6-luna', workers: 1 }]))).toContain(
      'codex is not usable',
    );
  });

  it('[AD-RLP-04] the line of a harness that the start left out does not refuse the team, and a model with no price does (exceptional)', () => {
    const lines: Answer['lines'] = [...GOOD, { harness: 'codex', model: 'gpt-6-luna', workers: 1 }];
    const flags = { config: undefined, allowUnpriced: true, jobs: [] };
    expect(saidOf(answerOf(lines), { report: reportOf(MODEL, ['codex']), flags })).toBe('ok');
    const unpriced = answerOf([{ harness: 'claude', model: 'claude-free', workers: 1 }]);
    expect(saidOf(unpriced, { report: reportOf('claude-free') })).not.toBe('ok');
  });

  it('[AD-RLP-05] a job line runs with jobs.fromAnswer or with its flag, and is left out with a reason when the key is off or the model is not offered (valid, invalid)', () => {
    const line = { job: 'triage', harness: 'claude', model: MODEL, everyMinutes: 10 } as const;
    const answer = sampleAnswer({ machine: 'mbp', prefix: 'mbp', jobs: [line] });
    const on = { ...sampleConfig(), jobs: { fromAnswer: true } };
    expect(portOf().jobsOf(answer, on)).toStrictEqual({ jobs: ['triage'], leftOut: [] });
    expect(portOf().jobsOf(answer, sampleConfig())).toStrictEqual({
      jobs: [],
      leftOut: [{ job: 'triage', reason: JOB_KEY_OFF }],
    });
    const flags = { config: undefined, allowUnpriced: false, jobs: ['triage'] } as const;
    expect(portOf({ flags }).jobsOf(answer, sampleConfig()).jobs).toStrictEqual(['triage']);
    const { leftOut, ...bare } = reportOf('claude-other');
    expect(leftOut).toStrictEqual([]);
    expect(portOf({ report: bare }).jobsOf(answer, on)).toStrictEqual({
      jobs: [],
      leftOut: [{ job: 'triage', reason: JOB_NOT_OFFERED }],
    });
  });

  it('[AD-RLP-06] a job line with the harness code needs no price, and the line of a real harness with no price is still refused by its model (valid, invalid)', () => {
    const later = { job: 'later-job', harness: 'code', model: 'none', everyMinutes: 10 } as const;
    const team = sampleAnswer({ machine: 'mbp', prefix: 'mbp', lines: GOOD });
    const textOf = (jobs: Answer['jobs']) => JSON.stringify({ ...team, login: 'octo', jobs });
    expect(saidOf(textOf([later]))).toBe('ok');
    const unpriced = { ...later, job: 'triage', harness: 'claude', model: 'claude-free' };
    expect(saidOf(textOf([later, unpriced]))).toContain('claude-free');
  });

  it('[AD-RLP-07] a reload ignores an unpriced retired job and checks each remaining job', () => {
    const line = { job: 'sweep', harness: 'claude', model: 'claude-free', everyMinutes: 5 };
    const text = (job: string) =>
      JSON.stringify({
        ...sampleAnswer({ machine: 'mbp', prefix: 'mbp', lines: GOOD }),
        login: 'octo',
        jobs: [{ ...line, job }],
      });
    expect(saidOf(text('sweep'))).toBe('ok');
    expect(saidOf(text('triage'))).toContain(line.model);
  });
});
