import { run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { MEMORY_BIN, MEMORY_HOME, memorySetup } from '@better-effect/zf-harness-contract/testkit';
import type { LogRecord } from '@better-effect/zf-harness-contract/otel';
import { codexEvent } from '../src/otel/events.ts';
import { codexTarget, codexTelemetry } from '../src/otel/index.ts';
import { CODEX_BLOCK } from '../src/otel/setup-codex.ts';
import { codexUsage } from '../src/otel/usage.ts';

const NOW = Date.parse('2026-12-20T10:00:00Z');
const CONFIG = `${MEMORY_HOME}/.codex/config.toml`;
const SEED = 'model = "gpt-x"\n';
const OLD_BLOCK = [
  '# >>> better-effect otel (tools/scripts/setup-otel.sh)',
  '[otel]',
  'environment = "better-effect"',
  'log_user_prompt = true',
  'exporter = { otlp-http = { endpoint = "http://127.0.0.1:4318/v1/logs", protocol = "binary" } }',
  '# <<< better-effect otel',
].join('\n');
const OLD_CONFIG = `${SEED}\n${OLD_BLOCK}\n`;

function markerLines(text: string | undefined): readonly string[] {
  return (text ?? '').split('\n').filter((line) => line.includes('better-effect otel'));
}

function record(attributes: LogRecord['attributes']): LogRecord {
  return { service: 'codex_cli_rs', time: NOW, body: '', attributes };
}

const COMPLETED = {
  'event.name': 'codex.sse_event',
  'event.kind': 'response.completed',
  'conversation.id': 'conv-1',
  model: 'gpt-x',
  input_token_count: 100,
  cached_token_count: 40,
  output_token_count: 9,
};

describe('codex otel: unit tests generated from this BDD description: Given the Codex event mapper, the usage reader and the setup target, When a record, a CODEX_HOME or a config file goes in, Then the event, the usage and the printed lines match what the adapter gave before the move, and a missing conversation, a record of another kind or a second otel table gives nothing or a failure line, and a config with the block of the old shell script passes the check, gets one block with the new marker on enable and loses every marker line on disable, and a block whose settings are lost, changed or false fails the check until enable repairs it (CDO-10) (CDO-01, CDO-02, CDO-03, CDO-04, CDO-05, CDO-06, CDO-07, CDO-08, CDO-09)', () => {
  it('[CDO-01] the entry names the harness, its vendor, both service names, its session key and both quirks (valid)', () => {
    expect(codexTelemetry.harness).toBe('codex');
    expect(codexTelemetry.vendor).toBe('openai');
    expect(codexTelemetry.logs?.ownsService('codex_cli_rs')).toBe(true);
    expect(codexTelemetry.logs?.ownsService('codex-app-server')).toBe(true);
    expect(codexTelemetry.logs?.ownsService('claude-code')).toBe(false);
    expect(
      ['codex', 'codex_exec', 'codex-tui'].map((name) => codexTelemetry.logs?.ownsService(name)),
    ).toStrictEqual([true, true, true]);
    expect(
      ['codexia', 'codex!', 'Codex', 'xcodex', 'codex_', ''].map((name) =>
        codexTelemetry.logs?.ownsService(name),
      ),
    ).toStrictEqual([false, false, false, false, false, false]);
    expect(codexTelemetry.provider).toBeUndefined();
    expect(codexTelemetry.modelVendors.map((each) => each.vendor)).toStrictEqual(['openai']);
    expect(codexTelemetry.services).toStrictEqual(['codex_cli_rs', 'codex-app-server']);
    expect(codexTelemetry.logs?.sessionKey).toBe('conversation.id');
    expect(codexTelemetry.quirks).toStrictEqual({
      slotPromptResetsReads: true,
      oneShotIsIdle: true,
      sharedProcess: true,
    });
    expect(codexTarget.displayName).toBe('Codex');
  });

  it('[CDO-02] a completed response gives a model-end event and a usage event whose input leaves out the cached tokens (valid)', () => {
    const completed = record(COMPLETED);
    expect(codexEvent(completed, 'conv-1')).toMatchObject({
      key: { harness: 'codex', sessionID: 'conv-1' },
      kind: 'model-end',
      tokensIn: 60,
      tokensCached: 40,
      tokensOut: 9,
    });
    expect(codexUsage(completed)).toStrictEqual({
      harness: 'codex',
      sessionID: 'conv-1',
      time: NOW,
      model: 'gpt-x',
      tokensIn: 60,
      tokensCached: 40,
      tokensOut: 9,
      cost: 0,
    });
  });

  it('[CDO-03] another event kind, a missing conversation and a failed request give no usage and the right event kind (invalid, exceptional)', () => {
    expect(codexUsage(record({ ...COMPLETED, 'event.kind': 'response.created' }))).toBeUndefined();
    expect(codexUsage(record({ ...COMPLETED, 'conversation.id': '' }))).toBeUndefined();
    expect(codexUsage(record({ 'event.name': 'codex.user_prompt' }))).toBeUndefined();
    expect(
      codexEvent(
        record({ 'event.name': 'codex.api_request', 'http.response.status_code': 503 }),
        'conv-1',
      ),
    ).toMatchObject({ kind: 'model-error', status: '503' });
    expect(
      codexEvent(
        record({ 'event.name': 'codex.api_request', 'http.response.status_code': 200 }),
        'conv-1',
      ).kind,
    ).toBe('other');
    expect(
      codexEvent(record({ 'event.name': 'codex.user_prompt', prompt: 'go' }), 'c'),
    ).toMatchObject({
      kind: 'prompt',
      text: 'go',
    });
  });

  it('[CDO-04] enable then check passes, a second enable writes nothing, and disable gives the seeded file back byte for byte (valid)', async () => {
    const bed = memorySetup(
      { [CONFIG]: SEED },
      { executable: (target) => target === `${MEMORY_BIN}/codex` },
    );
    expect((await run(codexTarget.enable(bed.setup))).kind).toBe('ok');
    expect(bed.files.get(CONFIG)).not.toBe(SEED);
    bed.lines.length = 0;
    await run(codexTarget.check(bed.setup));
    expect(bed.lines).toStrictEqual([`OK   Codex (${CONFIG}, one [otel] table)`]);
    const enabled = bed.files.get(CONFIG);
    bed.lines.length = 0;
    await run(codexTarget.enable(bed.setup));
    expect(bed.lines).toStrictEqual([]);
    expect(bed.files.get(CONFIG)).toBe(enabled);
    await run(codexTarget.disable(bed.setup));
    expect(bed.files.get(CONFIG)).toBe(SEED);
    expect(bed.files.has(`${MEMORY_HOME}/.better-effect/otel/prior-codex-otel.toml`)).toBe(false);
  });

  it('[CDO-05] CODEX_HOME moves the config file, a home without Codex prints the SKIP line, and a config without our block fails the check (valid, invalid, exceptional)', async () => {
    const moved = memorySetup(
      { '/elsewhere/config.toml': SEED },
      {
        executable: (target) => target === `${MEMORY_BIN}/codex`,
        env: { CODEX_HOME: '/elsewhere' },
      },
    );
    await run(codexTarget.enable(moved.setup));
    expect(moved.files.get('/elsewhere/config.toml')).not.toBe(SEED);
    expect(moved.files.has(CONFIG)).toBe(false);
    const empty = memorySetup({});
    await run(codexTarget.check(empty.setup));
    expect(empty.lines).toStrictEqual(['SKIP Codex is not installed']);
    const bare = memorySetup({ [CONFIG]: SEED });
    await run(codexTarget.check(bare.setup));
    expect(bare.lines).toStrictEqual([`FAIL Codex (${CONFIG}: our block is missing or damaged)`]);
    expect(bare.setup.report.failed).toBe(true);
  });

  it('[CDO-06] a Codex home with no config file gets the block once, a second enable changes nothing, and disable removes the file that enable created (valid, exceptional)', async () => {
    const bed = memorySetup(
      { [`${MEMORY_HOME}/.codex/history.jsonl`]: '' },
      { executable: (target) => target === `${MEMORY_BIN}/codex` },
    );
    await run(codexTarget.enable(bed.setup));
    const first = bed.files.get(CONFIG);
    expect(first?.startsWith('# >>> better-effect otel')).toBe(true);
    bed.lines.length = 0;
    await run(codexTarget.enable(bed.setup));
    expect(bed.lines).toStrictEqual([]);
    expect(bed.files.get(CONFIG)).toBe(first);
    await run(codexTarget.disable(bed.setup));
    expect(bed.files.has(CONFIG)).toBe(false);
  });

  it('[CDO-07] a response.completed with 1000 input and 800 cached tokens gives a model-end event with 200 in and 800 cached, and the entry reports tokens (valid)', () => {
    const completed = record({ ...COMPLETED, input_token_count: 1000, cached_token_count: 800 });
    expect(codexEvent(completed, 'conv-1')).toMatchObject({
      kind: 'model-end',
      tokensIn: 200,
      tokensCached: 800,
      tokensOut: 9,
    });
    expect(codexTelemetry.tokens).toBe('reported');
  });

  it('[CDO-08] cached tokens over the input give 0 in and a response with no cached count gives all input as in (exceptional)', () => {
    const over = record({ ...COMPLETED, input_token_count: 100, cached_token_count: 130 });
    expect(codexEvent(over, 'conv-1')).toMatchObject({ tokensIn: 0, tokensCached: 130 });
    const { cached_token_count: dropped, ...rest } = COMPLETED;
    expect(dropped).toBe(40);
    const plain = record({ ...rest, input_token_count: 100 });
    expect(codexEvent(plain, 'conv-1')).toMatchObject({ tokensIn: 100, tokensCached: 0 });
  });

  it('[CDO-09] a config with the block of the old shell script passes the check, gets one block with the new marker on enable and loses every marker line on disable (valid)', async () => {
    const bed = memorySetup(
      { [CONFIG]: OLD_CONFIG },
      { executable: (target) => target === `${MEMORY_BIN}/codex` },
    );
    await run(codexTarget.check(bed.setup));
    expect(bed.lines).toStrictEqual([`OK   Codex (${CONFIG}, one [otel] table)`]);
    expect((await run(codexTarget.enable(bed.setup))).kind).toBe('ok');
    const enabled = bed.files.get(CONFIG);
    expect(markerLines(enabled)).toStrictEqual([
      '# >>> better-effect otel (pnpm setup-otel)',
      '# <<< better-effect otel',
    ]);
    expect((enabled ?? '').split('\n').filter((line) => line === '[otel]')).toHaveLength(1);
    expect(enabled).toContain('model = "gpt-x"');
    bed.lines.length = 0;
    await run(codexTarget.enable(bed.setup));
    expect(bed.lines).toStrictEqual([]);
    expect(bed.files.get(CONFIG)).toBe(enabled);
    await run(codexTarget.disable(bed.setup));
    expect(markerLines(bed.files.get(CONFIG))).toStrictEqual([]);
    expect(bed.files.get(CONFIG)?.trim()).toBe(SEED.trim());
  });

  it('[CDO-10] a block marker with a lost, changed or false otel setting fails the check, and enable repairs it (invalid)', async () => {
    const start = '# >>> better-effect otel (pnpm setup-otel)';
    const end = '# <<< better-effect otel';
    const damaged = [
      `${start}\notel = false\n${end}\n`,
      `${start}\n[otel]\nenvironment = "better-effect"\n${end}\n`,
      `${CODEX_BLOCK.replace('4318', '9999')}\n`,
    ];
    for (const text of damaged) {
      const bed = memorySetup({ [CONFIG]: text });
      await run(codexTarget.check(bed.setup));
      expect(bed.lines).toStrictEqual([`FAIL Codex (${CONFIG}: our block is missing or damaged)`]);
      await run(codexTarget.enable(bed.setup));
      await run(codexTarget.check(bed.setup));
      expect(bed.lines.at(-1)).toBe(`OK   Codex (${CONFIG}, one [otel] table)`);
    }
  });
});
