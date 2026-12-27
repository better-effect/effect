import { ok } from 'node:assert/strict';
import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { MEMORY_BIN, MEMORY_HOME, memorySetup } from '@better-effect/zf-harness-contract/testkit';
import type { LogRecord } from '@better-effect/zf-harness-contract/otel';
import { claudeEvent } from '../src/otel/events.ts';
import { claudeTarget, claudeTelemetry } from '../src/otel/index.ts';
import { claudeUsage } from '../src/otel/usage.ts';

const NOW = Date.parse('2026-12-20T10:00:00Z');
const SETTINGS = `${MEMORY_HOME}/.claude/settings.json`;
const SEED = '{\n  "theme": "dark"\n}\n';

function record(attributes: LogRecord['attributes']): LogRecord {
  return { service: 'claude-code', time: NOW, body: '', attributes };
}

describe('claude otel: unit tests generated from this BDD description: Given the Claude event mapper, the usage reader and the setup target, When a record, an env or a settings file goes in, Then the event, the usage and the printed lines match what the adapter gave before the move, and a missing session, an unknown event or a broken settings file gives nothing or a named failure (CLO-01, CLO-02, CLO-03, CLO-04, CLO-05, CLO-06, CLO-07, CLO-08, CLO-09)', () => {
  it('[CLO-01] the entry names the harness, its vendor, its service and its session key, and has no quirks and no trace reader (valid)', () => {
    expect(claudeTelemetry.harness).toBe('claude');
    expect(claudeTelemetry.vendor).toBe('anthropic');
    expect(claudeTelemetry.logs?.ownsService('claude-code')).toBe(true);
    expect(claudeTelemetry.logs?.ownsService('codex_cli_rs')).toBe(false);
    expect(claudeTelemetry.provider).toBeUndefined();
    expect(claudeTelemetry.modelVendors.map((each) => each.vendor)).toStrictEqual(['anthropic']);
    expect(claudeTelemetry.services).toStrictEqual(['claude-code']);
    expect(claudeTelemetry.logs?.sessionKey).toBe('session.id');
    expect(claudeTelemetry.traces).toBeUndefined();
    expect(claudeTelemetry.quirks).toStrictEqual({
      slotPromptResetsReads: false,
      oneShotIsIdle: false,
      sharedProcess: false,
    });
    expect(claudeTarget.id).toBe('claude');
    expect(claudeTarget.displayName).toBe('Claude Code');
  });

  it('[CLO-02] an api_request record gives a model-end event and a usage event whose input adds the cache creation tokens (valid)', () => {
    const request = record({
      'event.name': 'api_request',
      model: 'claude-x',
      input_tokens: 10,
      cache_creation_tokens: 5,
      cache_read_tokens: 7,
      output_tokens: 3,
      cost_usd: 0.25,
      ttft_ms: 120,
    });
    expect(claudeEvent(request, 'ses-1')).toMatchObject({
      key: { harness: 'claude', sessionID: 'ses-1' },
      kind: 'model-end',
      model: 'claude-x',
      firstToken: 120,
      tokensIn: 15,
      tokensCached: 7,
      tokensOut: 3,
      cost: 0.25,
    });
    expect(
      claudeUsage({ ...request, attributes: { ...request.attributes, 'session.id': 'ses-1' } }),
    ).toStrictEqual({
      harness: 'claude',
      sessionID: 'ses-1',
      time: NOW,
      model: 'claude-x',
      tokensIn: 15,
      tokensCacheWrite: 5,
      tokensCached: 7,
      tokensOut: 3,
      cost: 0.25,
    });
  });

  it('[CLO-03] a record of another event gives no usage, an unknown event gives an other event, and a rejected tool decision is not a tool start (invalid, exceptional)', () => {
    expect(
      claudeUsage(record({ 'event.name': 'user_prompt', 'session.id': 'ses-1' })),
    ).toBeUndefined();
    expect(claudeUsage(record({ 'event.name': 'api_request', 'session.id': '' }))).toBeUndefined();
    expect(claudeEvent(record({ 'event.name': 'mystery' }), 'ses-1').kind).toBe('other');
    expect(
      claudeEvent(
        record({ 'event.name': 'tool_decision', decision: 'reject', tool_use_id: 'u1' }),
        'ses-1',
      ).kind,
    ).toBe('other');
    expect(
      claudeEvent(
        record({ 'event.name': 'tool_decision', decision: 'accept', tool_use_id: 'u1' }),
        'ses-1',
      ),
    ).toMatchObject({ kind: 'tool-start', id: 'u1' });
  });

  it('[CLO-04] enable then check passes, a second enable writes nothing, and disable gives the seeded file back byte for byte (valid)', async () => {
    const bed = memorySetup(
      { [SETTINGS]: SEED },
      { executable: (target) => target === `${MEMORY_BIN}/claude` },
    );
    expect((await run(claudeTarget.enable(bed.setup))).kind).toBe('ok');
    expect(bed.files.get(SETTINGS)).not.toBe(SEED);
    bed.lines.length = 0;
    await run(claudeTarget.check(bed.setup));
    expect(bed.lines).toStrictEqual([`OK   Claude Code (${SETTINGS} env)`]);
    const enabled = bed.files.get(SETTINGS);
    bed.lines.length = 0;
    await run(claudeTarget.enable(bed.setup));
    expect(bed.lines).toStrictEqual([]);
    expect(bed.files.get(SETTINGS)).toBe(enabled);
    await run(claudeTarget.disable(bed.setup));
    expect(bed.files.get(SETTINGS)).toBe(SEED);
  });

  it('[CLO-10] with CLAUDE_CONFIG_DIR the setup writes the settings file of that folder and not the one of the home (valid)', async () => {
    const named = `${MEMORY_HOME}/cfg/settings.json`;
    const bed = memorySetup(
      { [named]: SEED, [SETTINGS]: SEED },
      {
        executable: (target) => target === `${MEMORY_BIN}/claude`,
        env: { CLAUDE_CONFIG_DIR: `${MEMORY_HOME}/cfg` },
      },
    );
    expect((await run(claudeTarget.enable(bed.setup))).kind).toBe('ok');
    expect(bed.files.get(named)).not.toBe(SEED);
    expect(bed.files.get(SETTINGS)).toBe(SEED);
    bed.lines.length = 0;
    await run(claudeTarget.check(bed.setup));
    expect(bed.lines).toStrictEqual([`OK   Claude Code (${named} env)`]);
  });

  it('[CLO-09] a blank CLAUDE_CONFIG_DIR and an unset one both use the settings file of the home (invalid, exceptional)', async () => {
    for (const env of [{ CLAUDE_CONFIG_DIR: '  ' }, {}]) {
      const bed = memorySetup(
        { [SETTINGS]: SEED },
        { executable: (target) => target === `${MEMORY_BIN}/claude`, env },
      );
      await run(claudeTarget.enable(bed.setup));
      expect(bed.files.get(SETTINGS)).not.toBe(SEED);
    }
  });

  it('[CLO-05] a home without Claude prints the SKIP line and writes nothing, and a settings file that is not JSON gives a failure that names the file (invalid, exceptional)', async () => {
    const empty = memorySetup({});
    await run(claudeTarget.check(empty.setup));
    await run(claudeTarget.enable(empty.setup));
    expect(empty.lines).toStrictEqual([
      'SKIP Claude Code is not installed',
      'SKIP Claude Code is not installed',
    ]);
    expect([...empty.files.keys()]).toStrictEqual([]);
    const broken = memorySetup({ [SETTINGS]: '{ not json' });
    const result = await run(claudeTarget.check(broken.setup));
    expect(result.kind).toBe('failure');
    ok(result.kind === 'failure');
    expect(result.error.message).toBe(`${SETTINGS}: the text is not JSON`);
    expect(broken.files.get(SETTINGS)).toBe('{ not json');
  });

  it('[CLO-06] an api_request with 100 input, 20 cache creation, 300 cache read and 50 output tokens gives a model-end event with 120 in, 300 cached and 50 out, and the entry reports tokens (valid)', () => {
    const request = record({
      'event.name': 'api_request',
      model: 'claude-x',
      input_tokens: 100,
      cache_creation_tokens: 20,
      cache_read_tokens: 300,
      output_tokens: 50,
    });
    expect(claudeEvent(request, 'ses-1')).toMatchObject({
      kind: 'model-end',
      tokensIn: 120,
      tokensCached: 300,
      tokensOut: 50,
    });
    expect(claudeTelemetry.tokens).toBe('reported');
  });

  it('[CLO-07] an api_request with no cache attributes gives 0 cached tokens and an event of another kind has none (invalid)', () => {
    const request = record({
      'event.name': 'api_request',
      model: 'claude-x',
      input_tokens: 10,
      output_tokens: 3,
    });
    expect(claudeEvent(request, 'ses-1')).toMatchObject({ tokensIn: 10, tokensCached: 0 });
    expect(
      claudeEvent(record({ 'event.name': 'user_prompt', prompt: 'go' }), 'ses-1'),
    ).toMatchObject({ kind: 'prompt', tokensCached: 0 });
  });

  it('[CLO-08] keeps the cache creation count apart inside the model-end and the usage event while the input stays fresh input plus writes, and a request with no cache attribute has 0 writes (valid, invalid)', () => {
    const request = record({
      'event.name': 'api_request',
      'session.id': 'ses-1',
      model: 'claude-x',
      input_tokens: 100,
      cache_creation_tokens: 20,
      cache_read_tokens: 300,
      output_tokens: 50,
    });
    expect(claudeEvent(request, 'ses-1')).toMatchObject({ tokensIn: 120, tokensCacheWrite: 20 });
    expect(claudeUsage(request)).toMatchObject({ tokensIn: 120, tokensCacheWrite: 20 });
    const bare = record({
      'event.name': 'api_request',
      'session.id': 'ses-1',
      model: 'claude-x',
      input_tokens: 10,
    });
    expect(claudeEvent(bare, 'ses-1')).toMatchObject({ tokensIn: 10, tokensCacheWrite: 0 });
    expect(claudeUsage(bare)).toMatchObject({ tokensIn: 10, tokensCacheWrite: 0 });
    expect(
      Object.hasOwn(
        claudeEvent(record({ 'event.name': 'user_prompt' }), 'ses-1'),
        'tokensCacheWrite',
      ),
    ).toBe(false);
  });
});
