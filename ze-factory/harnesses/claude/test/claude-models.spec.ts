import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import type { HarnessHost } from '@better-effect/zf-harness-contract';
import { claudeHarness, CLAUDE_MODEL_ID } from '../src/claude.ts';
import { claudeTelemetry } from '../src/otel/index.ts';

const LISTED = [
  'opus',
  'sonnet',
  'haiku',
  'gpt-6-luna',
  'claude-opus-5-5',
  'fable',
  'mystery',
  'Opus',
];

function hostOf(listed: readonly string[]): HarnessHost {
  return {
    exec: () => async () => Promise.resolve(ok({ code: 0, stdout: '', stderr: '' })),
    env: {},
    userHome: '/home/kit',
    readText: () => async () => Promise.resolve(ok(undefined)),
    listedModels: (pattern) => listed.filter((id) => pattern.test(id)),
  };
}

const place = { root: '/run/one', writable: ['/run/one'], readOnly: [], confine: true };

describe('claude models: unit tests generated from this BDD description: Given the models that the models file lists, When the Claude harness lists its models and builds its start command, Then the family names opus, sonnet, haiku and fable are listed beside an exact claude id, a word of another vendor or another family is not listed, the start command passes the model word to --model as it is written, and the telemetry names Anthropic for a family name and for an exact id (CLMD-01 to CLMD-05)', () => {
  it('[CLMD-01] the family names and an exact claude id are listed in the order of the file (valid)', async () => {
    const listed = await run(claudeHarness(hostOf(LISTED)).models.list());
    expect(listed).toStrictEqual({
      kind: 'ok',
      value: ['opus', 'sonnet', 'haiku', 'claude-opus-5-5', 'fable'],
    });
  });

  it('[CLMD-02] a word of another vendor, an unknown family and a family with another case are not listed (invalid)', async () => {
    const listed = await run(
      claudeHarness(hostOf(['gpt-6-luna', 'mystery', 'Opus', 'opus5', 'claude', ''])).models.list(),
    );
    expect(listed).toStrictEqual({ kind: 'ok', value: [] });
    for (const word of ['mystery', 'Fable', 'Opus', 'opus5', 'claude', 'claude-', ' opus']) {
      expect(CLAUDE_MODEL_ID.test(word)).toBe(false);
    }
  });

  it('[CLMD-03] the start command passes a family name and an exact id to --model as they are written (valid)', () => {
    const claude = claudeHarness(hostOf([]));
    for (const model of ['opus', 'sonnet', 'haiku', 'fable', 'claude-opus-5-5']) {
      const words = claude.session.startCommand({ model, slot: 's', place });
      expect(words[words.indexOf('--model') + 1]).toBe(model);
    }
  });

  it('[CLMD-04] the telemetry gives Anthropic to a family name and an exact id and no vendor to other words (valid, invalid)', () => {
    const vendorOf = (model: string): string | undefined =>
      claudeTelemetry.modelVendors.find((known) => known.pattern.test(model))?.vendor;
    for (const model of ['opus', 'sonnet', 'haiku', 'fable', 'claude-opus-5-5', 'claude-haiku-4']) {
      expect(vendorOf(model)).toBe('anthropic');
    }
    for (const model of ['gpt-6-luna', 'opus-x', 'opusa', 'mystery']) {
      expect(vendorOf(model)).toBeUndefined();
    }
  });

  it('[CLMD-05] an empty list of the file gives an empty list of models (exceptional)', async () => {
    expect(await run(claudeHarness(hostOf([])).models.list())).toStrictEqual({
      kind: 'ok',
      value: [],
    });
  });
});
