import assert from 'node:assert/strict';
import { run, ok, err } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { MEMORY_BIN, MEMORY_HOME, memorySetup } from '@better-effect/zf-harness-contract/testkit';
import { OtelReportError, SetupError } from '@better-effect/zf-harness-contract/otel';
import type { LogRecord, UsageFiles } from '@better-effect/zf-harness-contract/otel';
import { grokLogEvent } from '../src/otel/events.ts';
import { grokTarget, grokTelemetry } from '../src/otel/index.ts';
import { GROK_BLOCK } from '../src/otel/setup-grok.ts';
import { grokEvents } from '../src/otel/session-events.ts';

const NOW = Date.parse('2026-12-20T10:00:00Z');
const CONFIG = `${MEMORY_HOME}/.grok/config.toml`;
const SEED = 'model = "grok-x"\n\n[ui]\ntheme = "dark"\n';
const OWN = '[telemetry]\ntrace_upload = false\n';

function record(attributes: LogRecord['attributes']): LogRecord {
  return { service: 'grok-cli', time: NOW, body: '', attributes };
}

function filesOf(found: 'none' | 'broken'): UsageFiles {
  return {
    queryRows: () => ok(undefined),
    nestedFiles: () =>
      found === 'none' ? ok([]) : err(new OtelReportError({ message: 'unreadable' })),
    readLines: () => ok(undefined),
    realPath: (target) => ok(target),
  };
}

describe('grok otel: unit tests generated from this BDD description: Given the Grok event mapper, the usage sources and the setup target, When a record, an env or a config file goes in, Then the event, the sources and the printed lines match what the adapter gave before the move, and a config with its own telemetry table or an unreadable store gives a failure line or no event, and a block whose keys are lost or changed fails the check until enable repairs it (GKO-09), and the block leaves each Grok home that had it, also when the home variable changed after the install (GKO-10), and a config that cannot be read is not written (GKO-11) (GKO-01, GKO-02, GKO-03, GKO-04, GKO-05, GKO-06, GKO-07, GKO-08), and a block that lost a marker keeps its record until it is whole again (GKO-12), and a block with an unpaired marker fails the check (GKO-13), and keys that were moved outside the markers fail the removal (GKO-14), and two names of one session folder or config give one source and one removal (GKO-15), and the check asks for the keys inside the markers as the removal does, while a table of the person with no markers passes (GKO-16)', () => {
  it('[GKO-01] the entry names the harness, its vendor, its service and its session key, and has no trace reader (valid)', () => {
    expect(grokTelemetry.harness).toBe('grok');
    expect(grokTelemetry.vendor).toBe('xai');
    expect(grokTelemetry.logs?.ownsService('grok-cli')).toBe(true);
    expect(grokTelemetry.logs?.ownsService('opencode')).toBe(false);
    expect(grokTelemetry.provider?.driver).toBe('grok');
    expect(grokTelemetry.provider?.env['GROK_EXTERNAL_OTEL']).toBe('1');
    expect(grokTelemetry.modelVendors.map((each) => each.vendor)).toStrictEqual(['xai']);
    expect(grokTelemetry.services).toStrictEqual(['grok-cli']);
    expect(grokTelemetry.logs?.sessionKey).toBe('session.id');
    expect(grokTelemetry.traces).toBeUndefined();
    expect(grokTarget.displayName).toBe('Grok');
  });

  it('[GKO-02] a log record gives an other event with the tool name and the duration, and no usage (valid, invalid)', () => {
    const event = grokLogEvent(record({ tool_name: 'read', duration_ms: 12 }), 'ses-g');
    expect(event).toMatchObject({
      key: { harness: 'grok', sessionID: 'ses-g' },
      kind: 'other',
      name: 'read',
      duration: 12,
    });
    expect(grokTelemetry.logs?.usage(record({ tool_name: 'read' }))).toBeUndefined();
  });

  it('[GKO-03] the usage sources come from GROK_SESSIONS alone, or from the home and the profile, and an empty or unreadable store gives no event (valid, invalid, exceptional)', async () => {
    expect(grokTelemetry.sources({}, filesOf('none'))).toHaveLength(0);
    expect(grokTelemetry.sources({ HOME: '/nowhere' }, filesOf('none'))).toHaveLength(2);
    expect(grokTelemetry.sources({ GROK_SESSIONS: '/nowhere/s' }, filesOf('none'))).toHaveLength(1);
    for (const found of ['none', 'broken'] as const) {
      const [source] = grokTelemetry.sources({ HOME: '/nowhere' }, filesOf(found));
      expect(source).toBeDefined();
      assert(source !== undefined);
      expect(await run(source(0))).toStrictEqual({ kind: 'ok', value: [] });
    }
  });

  it('[GKO-04] enable then check passes, a second enable writes nothing, and disable gives the seeded file back byte for byte (valid)', async () => {
    const bed = memorySetup(
      { [CONFIG]: SEED },
      { executable: (target) => target === `${MEMORY_BIN}/grok` },
    );
    expect((await run(grokTarget.enable(bed.setup))).kind).toBe('ok');
    expect(bed.files.get(CONFIG)).not.toBe(SEED);
    bed.lines.length = 0;
    await run(grokTarget.check(bed.setup));
    expect(bed.lines).toStrictEqual([`OK   Grok (${CONFIG}, otel block in the config)`]);
    const enabled = bed.files.get(CONFIG);
    bed.lines.length = 0;
    await run(grokTarget.enable(bed.setup));
    expect(bed.lines).toStrictEqual([]);
    expect(bed.files.get(CONFIG)).toBe(enabled);
    await run(grokTarget.disable(bed.setup));
    expect(bed.files.get(CONFIG)).toBe(SEED);
  });

  it('[GKO-05] a config with its own telemetry table and no otel keys fails the check and the enable and stays as it was, and a home without Grok prints the SKIP line (invalid, exceptional)', async () => {
    const bed = memorySetup({ [CONFIG]: OWN });
    const line = `FAIL Grok (${CONFIG} has its own [telemetry] table: set the otel_* keys by hand)`;
    await run(grokTarget.check(bed.setup));
    await run(grokTarget.enable(bed.setup));
    expect(bed.lines).toStrictEqual([line, line]);
    expect(bed.files.get(CONFIG)).toBe(OWN);
    expect(bed.setup.report.failed).toBe(true);
    const empty = memorySetup({});
    await run(grokTarget.check(empty.setup));
    expect(empty.lines).toStrictEqual(['SKIP Grok is not installed']);
  });

  it('[GKO-06] a recorded turn_completed line gives a model-end event with 14650 in, 10112 cached and 61 out, and the entry reports tokens (valid)', () => {
    const line = {
      timestamp: 1_797_225_585,
      timestamp_us: 1_797_225_585_815_329,
      params: {
        sessionId: 's-24',
        update: {
          sessionUpdate: 'turn_completed',
          usage: {
            inputTokens: 24_762,
            outputTokens: 61,
            totalTokens: 24_823,
            cachedReadTokens: 10_112,
            cacheCreationTokens: 0,
          },
        },
      },
    };
    const ends = grokEvents([line], '').filter((event) => event.kind === 'model-end');
    expect(ends).toHaveLength(1);
    expect(ends[0]).toMatchObject({ tokensIn: 14_650, tokensCached: 10_112, tokensOut: 61 });
    expect(grokTelemetry.tokens).toBe('reported');
  });

  it('[GKO-07] a usage with no cachedReadTokens gives 0 cached and all input as in, and cached over input gives 0 in (invalid, exceptional)', () => {
    const turn = (usage: Readonly<Record<string, number>>): readonly unknown[] => [
      {
        timestamp_us: 1_797_225_585_815_329,
        params: { sessionId: 's-1', update: { sessionUpdate: 'turn_completed', usage } },
      },
    ];
    const end = (usage: Readonly<Record<string, number>>) =>
      grokEvents(turn(usage), '').find((event) => event.kind === 'model-end');
    expect(end({ inputTokens: 500, outputTokens: 5 })).toMatchObject({
      tokensIn: 500,
      tokensCached: 0,
    });
    expect(end({ inputTokens: 50, outputTokens: 5, cachedReadTokens: 80 })).toMatchObject({
      tokensIn: 0,
      tokensCached: 80,
    });
  });

  it('[GKO-08] a usage record with modelCalls gives an event with that count of requests, and a missing, zero, negative or non-numeric count leaves it out (valid, invalid, exceptional)', () => {
    const end = (usage: Readonly<Record<string, unknown>>) =>
      grokEvents(
        [
          {
            timestamp_us: 1_797_225_585_815_329,
            params: {
              sessionId: 's-1',
              update: {
                sessionUpdate: 'turn_completed',
                usage: { inputTokens: 500, outputTokens: 5, ...usage },
              },
            },
          },
        ],
        '',
      ).find((event) => event.kind === 'model-end');
    expect(end({ modelCalls: 40 })).toMatchObject({ requests: 40, tokensIn: 500 });
    expect(end({ modelCalls: 1 })?.requests).toBe(1);
    for (const modelCalls of [undefined, 0, -2, Number.NaN, '40', null]) {
      const event = end({ modelCalls });
      expect(event).toBeDefined();
      expect(event).not.toHaveProperty('requests');
    }
  });

  it('[GKO-09] a block marker with a lost or changed otel key fails the check, and enable repairs it (invalid)', async () => {
    const damaged = [
      GROK_BLOCK.replace('otel_enabled = true', 'otel_enabled = false'),
      GROK_BLOCK.replace('telemetry.otel_protocol = "http/protobuf"\n', ''),
    ];
    for (const text of damaged) {
      const bed = memorySetup({ [CONFIG]: `${text}\n` });
      await run(grokTarget.check(bed.setup));
      expect(bed.lines).toStrictEqual([
        `FAIL Grok (${CONFIG}: our otel block is missing or damaged)`,
      ]);
      await run(grokTarget.enable(bed.setup));
      await run(grokTarget.check(bed.setup));
      expect(bed.lines.at(-1)).toBe(`OK   Grok (${CONFIG}, otel block in the config)`);
    }
  });

  it('[GKO-10] the removal finds the block in the standard home and in each recorded home, whatever the variable names now (valid, exceptional)', async () => {
    const seed = { [CONFIG]: SEED, '/a/config.toml': SEED, '/b/config.toml': SEED };
    const bed = memorySetup(seed);
    const named = (home: string) => ({ ...bed.setup, env: { GROK_HOME: home } });
    for (const now of [bed.setup, named('/b'), named('/none')]) {
      await run(grokTarget.enable(bed.setup));
      await run(grokTarget.enable(named('/a')));
      expect(bed.files.get('/a/config.toml')).toContain('telemetry.otel_enabled');
      await run(grokTarget.disable(now));
      for (const [file, text] of Object.entries(seed)) expect(bed.files.get(file)).toBe(text);
    }
    const old = memorySetup({ [CONFIG]: `${GROK_BLOCK}\n\n${SEED}` }, { env: { GROK_HOME: '/b' } });
    await run(grokTarget.disable(old.setup));
    expect(old.files.get(CONFIG)).toBe(SEED);
    expect(old.setup.report.failed).toBe(false);
  });

  it('[GKO-11] a config that is there but cannot be read is not written (exceptional)', async () => {
    const bed = memorySetup({ [CONFIG]: SEED });
    const denied = err(new SetupError({ message: 'denied', code: 1 }));
    const system = { ...bed.setup.system, readText: () => denied };
    await run(grokTarget.enable({ ...bed.setup, system }));
    expect(bed.lines).toStrictEqual([`FAIL Grok (${CONFIG} is left as it is: it cannot be read)`]);
    expect([...bed.files]).toStrictEqual([[CONFIG, SEED]]);
  });

  it('[GKO-12] a block that lost a marker stays with a FAIL line and its record, and goes when it is whole again (invalid, exceptional)', async () => {
    const bed = memorySetup({ '/a/config.toml': SEED }, { env: { GROK_HOME: '/a' } });
    await run(grokTarget.enable(bed.setup));
    const whole = bed.files.get('/a/config.toml') ?? '';
    const prior = bed.files.get(bed.setup.paths.prior);
    const bare = whole.replaceAll(/# (?:>>>|<<<).*\n/gu, '');
    for (const text of [
      whole.replace(/# >>>.*\n/u, ''),
      whole.replace(/# <<<.*\n/u, ''),
      bare,
      bare.replace('http/protobuf', 'grpc'),
      `${SEED}\n[telemetry]\notel_enabled = false\n`,
    ]) {
      bed.files.set('/a/config.toml', text);
      const failed = bed.lines.length;
      await run(grokTarget.disable({ ...bed.setup, env: {} }));
      expect(bed.lines).toHaveLength(failed + 1);
      expect(bed.lines.at(-1)).toContain('FAIL Grok (/a/config.toml');
      expect(bed.files.get('/a/config.toml')).toBe(text);
      expect(bed.files.get(bed.setup.paths.prior)).toBe(prior);
    }
    bed.files.set('/a/config.toml', whole);
    await run(grokTarget.disable({ ...bed.setup, env: {} }));
    expect(bed.files.get('/a/config.toml')).toBe(SEED);
  });

  it('[GKO-13] a block with an unpaired marker fails the check, and the whole block passes (valid, invalid, exceptional)', async () => {
    const start = '# >>> better-effect otel grok (pnpm setup-otel)\n';
    const end = '# <<< better-effect otel grok';
    for (const text of [
      GROK_BLOCK.replace(start, ''),
      GROK_BLOCK.replace(end, ''),
      `${GROK_BLOCK}\n${end}`,
    ]) {
      const bed = memorySetup({ [CONFIG]: `${text}\n` });
      await run(grokTarget.check(bed.setup));
      expect(bed.lines).toStrictEqual([
        `FAIL Grok (${CONFIG}: our otel block is missing or damaged)`,
      ]);
    }
  });

  it('[GKO-14] keys that were moved outside the markers fail the removal and stay with their record (invalid)', async () => {
    const bed = memorySetup({ [CONFIG]: SEED });
    await run(grokTarget.enable(bed.setup));
    const whole = bed.files.get(CONFIG) ?? '';
    const prior = bed.files.get(bed.setup.paths.prior);
    for (const moved of [
      whole.replace(/(# >>>.*\n)((?:telemetry\..*\n)+)(# <<<.*\n)/u, '$1$3$2'),
      whole.replace(/(# >>>.*\n)(telemetry\..*\n)/u, '$2$1'),
    ]) {
      expect(moved).not.toBe(whole);
      bed.files.set(CONFIG, moved);
      bed.lines.length = 0;
      await run(grokTarget.disable(bed.setup));
      expect(bed.lines).toHaveLength(1);
      expect(bed.lines[0]).toContain(
        `FAIL Grok (${CONFIG} is left as it is: it has settings of the director outside`,
      );
      expect(bed.files.get(CONFIG)).toBe(moved);
      expect(bed.files.get(bed.setup.paths.prior)).toBe(prior);
    }
  });

  it('[GKO-15] a symlinked home counts once for usage and removal, and a folder that cannot be resolved counts as itself (valid, exceptional)', async () => {
    const env = { HOME: '/nowhere', GROK_HOME: '/link' };
    const standard = '/nowhere/.grok';
    const realPath = (target: string) => ok(target.replace('/link', standard));
    expect(grokTelemetry.sources(env, filesOf('none'))).toHaveLength(3);
    expect(grokTelemetry.sources(env, { ...filesOf('none'), realPath })).toHaveLength(2);
    const unresolved = () => err(new OtelReportError({ message: 'no such folder' }));
    const files = { ...filesOf('none'), realPath: unresolved };
    expect(grokTelemetry.sources(env, files)).toHaveLength(3);
    const linked = `${MEMORY_HOME}/link/config.toml`;
    const bed = memorySetup(
      { [CONFIG]: `${GROK_BLOCK}\n\n${SEED}`, [linked]: `${GROK_BLOCK}\n\n${SEED}` },
      { env: { GROK_HOME: `${MEMORY_HOME}/link` } },
    );
    const system = {
      ...bed.setup.system,
      realPath: (target: string) => ok(target.replace(/\/link(?=\/|$)/u, '/.grok')),
    };
    await run(grokTarget.disable({ ...bed.setup, system }));
    expect(bed.lines).toStrictEqual([`changed: removed Grok otel keys (${linked})`]);
  });

  it('[GKO-16] the check and the removal agree on a block, and a table with no markers passes (valid, invalid)', async () => {
    const lines = GROK_BLOCK.split('\n').filter((line) => !line.startsWith('#'));
    const own = ['[telemetry]', ...lines.map((line) => line.slice('telemetry.'.length))].join('\n');
    const moved = GROK_BLOCK.replace(/(.*)\n(# <<<.*)$/u, '$2\n$1');
    expect(moved).not.toBe(GROK_BLOCK);
    for (const [text, line] of [
      [GROK_BLOCK, `OK   Grok (${CONFIG}, otel block in the config)`],
      [own, `OK   Grok (${CONFIG}, otel keys in its own [telemetry] table)`],
      [moved, `FAIL Grok (${CONFIG} is left as it is: it has settings of the director outside`],
    ] as const) {
      const bed = memorySetup({ [CONFIG]: `${text}\n` });
      await run(grokTarget.check(bed.setup));
      expect(bed.lines).toHaveLength(1);
      expect(bed.lines[0]).toContain(line);
      const checked = bed.lines[0]?.startsWith('FAIL') === true;
      await run(grokTarget.disable(bed.setup));
      expect(bed.lines.some((each, at) => at > 0 && each.startsWith('FAIL'))).toBe(checked);
    }
  });
});
