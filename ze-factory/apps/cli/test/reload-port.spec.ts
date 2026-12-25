import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { Answer } from '@better-effect/zf-model';
import { DEFAULT_PRICES, readPrices } from '@better-effect/zf-pricing';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import { sampleAnswer, sampleConfig } from '@better-effect/zf-testkit';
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
    flags: { config: 'ze-factory/config/ze-factory.json', allowUnpriced: false },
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

describe('reload port: unit tests generated from this BDD description: Given the checks of the start, When the runner reads its config or answer.json again, Then the path of the config is the path in the repository, a good text decodes, and a wrong value, another login, a harness or a model that the start did not offer and a model with no price are refused with the reason', () => {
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
    const flags = { config: undefined, allowUnpriced: true };
    expect(saidOf(answerOf(lines), { report: reportOf(MODEL, ['codex']), flags })).toBe('ok');
    const unpriced = answerOf([{ harness: 'claude', model: 'claude-free', workers: 1 }]);
    expect(saidOf(unpriced, { report: reportOf('claude-free') })).not.toBe('ok');
  });
});
