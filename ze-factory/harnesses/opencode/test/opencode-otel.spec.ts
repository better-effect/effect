import assert from 'node:assert/strict';
import { run, ok, err } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { MEMORY_BIN, MEMORY_HOME, memorySetup } from '@better-effect/zf-harness-contract/testkit';
import { OtelReportError } from '@better-effect/zf-harness-contract/otel';
import type { UsageFiles } from '@better-effect/zf-harness-contract/otel';
import { messagesQuery, opencodeEvents } from '../src/otel/events.ts';
import { opencodeTarget, opencodeTelemetry } from '../src/otel/index.ts';

const CONFIG = `${MEMORY_HOME}/.config/opencode/opencode.json`;
const SEED = '{\n  "theme": "dark"\n}\n';
const NANOS = 1_766_224_800_000_000_000;

function span(
  attributes: readonly { key: string; value: { stringValue?: string; doubleValue?: number } }[],
) {
  return {
    resourceSpans: [
      {
        resource: { attributes: [{ key: 'service.name', value: { stringValue: 'opencode' } }] },
        scopeSpans: [{ spans: [{ endTimeUnixNano: String(NANOS), attributes }] }],
      },
    ],
  };
}

function filesOf(rows: 'empty' | 'broken'): UsageFiles {
  return {
    queryRows: () =>
      rows === 'empty' ? ok([]) : err(new OtelReportError({ message: 'no database' })),
    nestedFiles: () => ok([]),
    readLines: () => ok(undefined),
    realPath: (target) => ok(target),
  };
}

describe('opencode otel: unit tests generated from this BDD description: Given the OpenCode trace reader, the usage sources and the setup target, When a trace line, an env or a config file goes in, Then the usage, the sources and the printed lines match what the adapter gave before the move, and a line of another service, an empty span or an unreadable database gives nothing (OCO-01, OCO-02, OCO-03, OCO-04, OCO-05, OCO-06, OCO-07)', () => {
  it('[OCO-01] the entry names the harness, its vendor and its trace service, and has no log reader (valid)', () => {
    expect(opencodeTelemetry.harness).toBe('opencode');
    expect(opencodeTelemetry.vendor).toBe('opencode');
    expect(opencodeTelemetry.logs).toBeUndefined();
    expect(opencodeTelemetry.traces?.service).toBe('opencode');
    expect(opencodeTelemetry.provider?.driver).toBe('opencode');
    expect(opencodeTelemetry.provider?.env['OTEL_EXPORTER_OTLP_PROTOCOL']).toBe('http/json');
    expect(opencodeTelemetry.modelVendors.map((each) => each.vendor)).toStrictEqual([
      'zhipu',
      'google',
    ]);
    expect(opencodeTelemetry.services).toStrictEqual(['opencode']);
    expect(opencodeTelemetry.traces?.marks).toStrictEqual(['gen_ai.usage', 'opencode.usage']);
    expect(opencodeTarget.displayName).toBe('OpenCode');
  });

  it('[OCO-02] a span with usage attributes gives one usage event whose input leaves out the cached tokens (valid)', () => {
    const line = span([
      { key: 'session.id', value: { stringValue: 'ses-o' } },
      { key: 'gen_ai.request.model', value: { stringValue: 'model-x' } },
      { key: 'gen_ai.usage.input_tokens', value: { doubleValue: 100 } },
      { key: 'gen_ai.usage.cache_read.input_tokens', value: { doubleValue: 30 } },
      { key: 'gen_ai.usage.output_tokens', value: { doubleValue: 5 } },
    ]);
    expect(opencodeTelemetry.traces?.usage(line)).toStrictEqual([
      {
        harness: 'opencode',
        sessionID: 'ses-o',
        time: Math.floor(NANOS / 1_000_000),
        model: 'model-x',
        tokensIn: 70,
        tokensCached: 30,
        tokensOut: 5,
        cost: 0,
      },
    ]);
  });

  it('[OCO-03] a line that is not a record, a span without a session or without any usage, and empty rows give nothing (invalid, exceptional)', () => {
    const usage = opencodeTelemetry.traces?.usage;
    expect(usage?.('text')).toStrictEqual([]);
    expect(
      usage?.(span([{ key: 'gen_ai.usage.input_tokens', value: { doubleValue: 4 } }])),
    ).toStrictEqual([]);
    expect(usage?.(span([{ key: 'session.id', value: { stringValue: 'ses-o' } }]))).toStrictEqual(
      [],
    );
    expect(opencodeEvents([], [])).toStrictEqual([]);
    expect(opencodeEvents('rows', undefined)).toStrictEqual([]);
  });

  it('[OCO-04] the usage source reads the named database or the one under the home, and an unreadable database gives no event (valid, exceptional)', async () => {
    expect(opencodeTelemetry.sources({}, filesOf('empty'))).toHaveLength(0);
    expect(opencodeTelemetry.sources({ HOME: '/nowhere' }, filesOf('empty'))).toHaveLength(1);
    expect(
      opencodeTelemetry.sources({ OPENCODE_DATABASE: '/nowhere/a.db' }, filesOf('empty')),
    ).toHaveLength(1);
    for (const rows of ['empty', 'broken'] as const) {
      const [source] = opencodeTelemetry.sources({ HOME: '/nowhere' }, filesOf(rows));
      expect(source).toBeDefined();
      assert(source !== undefined);
      expect(await run(source(0))).toStrictEqual({ kind: 'ok', value: [] });
    }
  });

  it('[OCO-05] enable then check passes, a second enable writes nothing, disable gives the seeded file back, and a home without OpenCode prints the SKIP line (valid, invalid)', async () => {
    const bed = memorySetup(
      { [CONFIG]: SEED },
      { executable: (target) => target === `${MEMORY_BIN}/opencode` },
    );
    expect((await run(opencodeTarget.enable(bed.setup))).kind).toBe('ok');
    expect(bed.files.get(CONFIG)).not.toBe(SEED);
    bed.lines.length = 0;
    await run(opencodeTarget.check(bed.setup));
    expect(bed.lines).toStrictEqual([`OK   OpenCode (${CONFIG})`]);
    const enabled = bed.files.get(CONFIG);
    bed.lines.length = 0;
    await run(opencodeTarget.enable(bed.setup));
    expect(bed.lines).toStrictEqual([]);
    expect(bed.files.get(CONFIG)).toBe(enabled);
    await run(opencodeTarget.disable(bed.setup));
    expect(bed.files.get(CONFIG)).toBe(SEED);
    const empty = memorySetup({});
    await run(opencodeTarget.enable(empty.setup));
    expect(empty.lines).toStrictEqual(['SKIP OpenCode is not installed']);
    expect([...empty.files.keys()]).toStrictEqual([]);
  });

  it('[OCO-06] a store row with tokens_cached gives a model-end event with the three counts, and the query asks for the cached column (valid)', () => {
    const row = {
      session: 'ses-o',
      type: 'assistant',
      created: 1000,
      completed: 3000,
      first_token: 1500,
      model: 'model-x',
      tokens_in: 70,
      tokens_cached: 30,
      tokens_out: 5,
      cost: 0,
    };
    const ends = opencodeEvents([row], []).filter((event) => event.kind === 'model-end');
    expect(ends).toHaveLength(1);
    expect(ends[0]).toMatchObject({ tokensIn: 70, tokensCached: 30, tokensOut: 5 });
    expect(opencodeEvents([{ ...row, tokens_cached: undefined }], [])[0]).toMatchObject({
      tokensCached: 0,
    });
    expect(messagesQuery(0)).toContain("json_extract(data,'$.tokens.cache.read') as tokens_cached");
  });

  it('[OCO-07] the entry declares that it reports no tokens, because the recorded rows hold no assistant row with token counts (valid)', () => {
    expect(opencodeTelemetry.tokens).toBe('none');
  });
});
