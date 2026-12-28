import { err, run } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { MEMORY_BIN, MEMORY_HOME, memorySetup } from '@better-effect/zf-harness-contract/testkit';
import { SetupError } from '@better-effect/zf-harness-contract/otel';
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

describe('codex otel: unit tests generated from this BDD description: Given the Codex event mapper, the usage reader and the setup target, When a record, a CODEX_HOME or a config file goes in, Then the event, the usage and the printed lines match what the adapter gave before the move, and a missing conversation, a record of another kind or a second otel table gives nothing or a failure line, and a config with the block of the old shell script passes the check, gets one block with the new marker on enable and loses every marker line on disable, and a block whose settings are lost, changed or false fails the check until enable repairs it (CDO-10), and each Codex home gets its own otel table back when the home variable changes between two installs and the removal (CDO-11), while the saved text of an old install goes only to a home that is sure (CDO-12), and a config that cannot be read is not written (CDO-13), and a block that lost a marker keeps the saved text until it is whole again (CDO-14), and two names of one home give its text back once (CDO-15), and a config with no markers keeps its record while a setting of the director is there (CDO-16), and an [otel] table or key that was moved outside the markers stays with its record (CDO-17), and the check asks for the keys inside the markers as the removal does (CDO-18) (CDO-01, CDO-02, CDO-03, CDO-04, CDO-05, CDO-06, CDO-07, CDO-08, CDO-09)', () => {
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

  it('[CDO-06] a Codex home with no config file gets the block once, a second enable changes nothing, and disable leaves the file that enable created empty (valid, exceptional)', async () => {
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
    expect(bed.files.get(CONFIG)).toBe('\n');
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

  it('[CDO-11] two homes each get their own otel table back, also when no variable names them at the removal (valid, exceptional)', async () => {
    const own = (name: string) => `model = "${name}"\n\n[otel]\nenvironment = "${name}"\n`;
    const seed = {
      [CONFIG]: own('standard'),
      '/a/config.toml': own('a'),
      '/b/config.toml': own('b'),
    };
    const bed = memorySetup(seed);
    const named = (home: string) => ({ ...bed.setup, env: { CODEX_HOME: home } });
    for (const setup of [named(' '), named('/a'), named('/b/'), named('/b')]) {
      await run(codexTarget.enable(setup));
    }
    for (const file of Object.keys(seed)) expect(bed.files.get(file)).toContain('# >>> better');
    await run(codexTarget.disable(bed.setup));
    for (const [file, text] of Object.entries(seed)) expect(bed.files.get(file)).toBe(text);
    expect(bed.setup.report.failed).toBe(false);
    await run(codexTarget.enable(named('/a')));
    for (const text of [own('later'), 'model = "a"\n', own('a')]) {
      bed.files.set('/a/config.toml', text);
      await run(codexTarget.enable(named('/a')));
      const refused = text === own('later');
      expect(bed.files.get('/a/config.toml')?.includes('# >>> better')).toBe(!refused);
      expect(bed.setup.report.failed).toBe(true);
    }
    await run(codexTarget.disable(named('/b')));
    expect(bed.files.get('/a/config.toml')).toBe(own('a'));
  });

  it('[CDO-12] the saved text of an old install goes to the one home with a block, and nothing changes when no home, two homes or a damaged home fit (valid, invalid, exceptional)', async () => {
    const legacy = `${MEMORY_HOME}/.better-effect/otel/prior-codex-otel.toml`;
    const mine = '[otel]\nenvironment = "mine"\n';
    const moved = { env: { CODEX_HOME: '/b' } };
    const one = memorySetup({ [CONFIG]: OLD_CONFIG, [legacy]: mine }, moved);
    await run(codexTarget.disable(one.setup));
    expect(one.files.get(CONFIG)).toBe(`${SEED}\n${mine}`);
    expect(one.files.has(legacy)).toBe(false);
    const damaged = OLD_CONFIG.replace(/# >>>.*\n/u, '');
    const pair = { [CONFIG]: OLD_CONFIG, [legacy]: mine };
    for (const [seed, why] of [
      [{ [legacy]: mine }, 'it is not clear which one'],
      [{ ...pair, '/b/config.toml': OLD_CONFIG }, 'it is not clear which one'],
      [{ ...pair, '/b/config.toml': damaged }, '/b/config.toml is left as it is: the marker'],
    ] as const) {
      const bed = memorySetup(seed, moved);
      await run(codexTarget.disable(bed.setup));
      expect(bed.lines).toHaveLength(1);
      expect(bed.lines[0]).toContain(why);
      expect(Object.fromEntries(bed.files)).toStrictEqual(seed);
      bed.files.delete('/b/config.toml');
      bed.files.set(CONFIG, OLD_CONFIG);
      await run(codexTarget.disable(bed.setup));
      expect(bed.files.get(CONFIG)).toBe(`${SEED}\n${mine}`);
      expect(bed.files.has(legacy)).toBe(false);
    }
  });

  it('[CDO-13] a config that is there but cannot be read is not written (exceptional)', async () => {
    const bed = memorySetup({ [CONFIG]: SEED });
    const denied = err(new SetupError({ message: 'denied', code: 1 }));
    const system = { ...bed.setup.system, readText: () => denied };
    await run(codexTarget.enable({ ...bed.setup, system }));
    expect(bed.lines).toStrictEqual([`FAIL Codex (${CONFIG} is left as it is: it cannot be read)`]);
    expect([...bed.files]).toStrictEqual([[CONFIG, SEED]]);
  });

  it('[CDO-14] a block that lost a marker is not removed, not written again and keeps the saved text for the retry (invalid, exceptional)', async () => {
    const own = `${SEED}\n[otel]\nenvironment = "mine"\n`;
    const bed = memorySetup({ [CONFIG]: own });
    const prior = () => bed.files.get(bed.setup.paths.prior);
    await run(codexTarget.enable(bed.setup));
    const [whole = '', saved] = [bed.files.get(CONFIG), prior()];
    expect(saved).toContain('mine');
    for (const lost of [/# >>>.*\n/u, /# <<<.*\n/u]) {
      const text = whole.replace(lost, '');
      bed.files.set(CONFIG, text);
      for (const act of [codexTarget.disable, codexTarget.enable]) {
        await run(act(bed.setup));
        expect(bed.lines.at(-1)).toContain('is left as it is');
        expect([bed.files.get(CONFIG), prior()]).toStrictEqual([text, saved]);
      }
    }
    const bare = whole.replaceAll(/# (?:>>>|<<<).*\n/gu, '');
    bed.files.set(CONFIG, bare);
    for (const act of [codexTarget.disable, codexTarget.enable]) {
      await run(act(bed.setup));
      expect(bed.lines.at(-1)).toContain('lost the markers of the director');
      expect([bed.files.get(CONFIG), prior()]).toStrictEqual([bare, saved]);
    }
    bed.files.set(CONFIG, whole);
    await run(codexTarget.disable(bed.setup));
    expect(bed.files.get(CONFIG)).toBe(own);
    expect(prior()).not.toContain('mine');
  });

  it('[CDO-15] a standard home that is a link to the named home gets its own text back once (exceptional)', async () => {
    const own = `${SEED}\n[otel]\nenvironment = "mine"\n`;
    const bed = memorySetup(
      { [CONFIG]: own },
      { executable: (target) => target === `${MEMORY_BIN}/codex` },
    );
    const real = (file: string) => (file === '/a/config.toml' ? CONFIG : file);
    const { fileState, readText, writeText } = bed.setup.system;
    const system: typeof bed.setup.system = {
      ...bed.setup.system,
      fileState: (file) => fileState(real(file)),
      readText: (file) => readText(real(file)),
      writeText: (file, text, mode) => writeText(real(file), text, mode),
    };
    const setup = { ...bed.setup, system };
    for (const env of [{}, { CODEX_HOME: '/a' }]) {
      await run(codexTarget.enable({ ...setup, env: { CODEX_HOME: '/a' } }));
      expect(bed.files.get(CONFIG)).toContain('# >>> better-effect otel');
      await run(codexTarget.disable({ ...setup, env }));
      expect(bed.files.get(CONFIG)).toBe(own);
    }
    expect(bed.setup.report.failed).toBe(false);
  });

  it('[CDO-16] a config with no markers keeps its record while any [otel] setting of the director is there (invalid)', async () => {
    const bed = memorySetup({ [CONFIG]: SEED });
    await run(codexTarget.enable(bed.setup));
    const prior = bed.files.get(bed.setup.paths.prior);
    const bare = (bed.files.get(CONFIG) ?? '').replaceAll(/# (?:>>>|<<<).*\n/gu, '');
    for (const text of [
      bare.replace('log_user_prompt = true', 'log_user_prompt = false'),
      `${SEED}\n[otel]\nenvironment = "x"\n`,
    ]) {
      bed.files.set(CONFIG, text);
      for (const act of [codexTarget.disable, codexTarget.enable]) {
        await run(act(bed.setup));
        expect(bed.lines.at(-1)).toContain('lost the markers of the director');
        expect(bed.files.get(CONFIG)).toBe(text);
        expect(bed.files.get(bed.setup.paths.prior)).toBe(prior);
      }
    }
    bed.files.set(CONFIG, SEED);
    await run(codexTarget.disable(bed.setup));
    expect(bed.files.get(bed.setup.paths.prior)).not.toContain(CONFIG);
  });

  it('[CDO-17] an [otel] table or key that was moved outside the markers stays, and so does the saved text (invalid, exceptional)', async () => {
    const own = `${SEED}\n[otel]\ntrace_exporter = "x"\n`;
    const bed = memorySetup({ [CONFIG]: own });
    await run(codexTarget.enable(bed.setup));
    const whole = bed.files.get(CONFIG) ?? '';
    const prior = bed.files.get(bed.setup.paths.prior);
    for (const moved of [
      whole.replace(/(# >>>.*\n)([\s\S]*?)(# <<<.*\n)/u, '$1$3$2'),
      whole.replace(/(log_user_prompt = true\n)([\s\S]*?)(# <<<.*\n)/u, '$2$3$1'),
    ]) {
      expect(moved).not.toBe(whole);
      bed.files.set(CONFIG, moved);
      bed.lines.length = 0;
      await run(codexTarget.disable(bed.setup));
      expect(bed.lines).toHaveLength(1);
      expect(bed.lines[0]).toContain(
        `FAIL Codex (${CONFIG} is left as it is: it has settings of the director outside`,
      );
      expect(bed.files.get(CONFIG)).toBe(moved);
      expect(bed.files.get(bed.setup.paths.prior)).toBe(prior);
    }
    bed.files.set(CONFIG, whole);
    await run(codexTarget.disable(bed.setup));
    expect(bed.files.get(CONFIG)).toBe(own);
  });

  it('[CDO-18] the check and the removal agree on a block with a key outside its markers (valid, invalid)', async () => {
    const moved = CODEX_BLOCK.replace(
      /(log_user_prompt = true)\n([\s\S]*)\n(# <<<.*)$/u,
      '$2\n$3\n$1',
    );
    expect(moved).not.toBe(CODEX_BLOCK);
    for (const [text, line] of [
      [CODEX_BLOCK, `OK   Codex (${CONFIG}, one [otel] table)`],
      [moved, `FAIL Codex (${CONFIG} is left as it is: it has settings of the director outside`],
    ] as const) {
      const bed = memorySetup({ [CONFIG]: `${text}\n` });
      await run(codexTarget.check(bed.setup));
      expect(bed.lines).toHaveLength(1);
      expect(bed.lines[0]).toContain(line);
      const checked = bed.lines[0]?.startsWith('FAIL') === true;
      await run(codexTarget.disable(bed.setup));
      expect(bed.lines.some((each, at) => at > 0 && each.startsWith('FAIL'))).toBe(checked);
    }
  });
});
