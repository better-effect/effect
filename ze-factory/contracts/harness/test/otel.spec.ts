import { op, run, yieldNow } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ok } from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import {
  amount,
  attributesOf,
  baseEvent,
  blank,
  envHas,
  envSet,
  envUnset,
  fileIs,
  hasTool,
  installedTarget,
  linesOf,
  listOf,
  millisOfNanos,
  mergeFile,
  mergeIfPresent,
  parseLine,
  priorHomeOf,
  readDoc,
  sameText,
  serviceOf,
  SetupReport,
  text,
  trimmed,
  withoutJsoncExtras,
  writeIfChanged,
} from '../src/otel/index.ts';
import type { OtelSetup, OtelTarget } from '../src/otel/index.ts';
import { memorySystem } from '../src/testkit/memory-system.ts';

const HOME = '/home/kit';
const NOW = Date.parse('2026-12-20T10:00:00Z');

function setupOver(
  seed: Readonly<Record<string, string>>,
  lines: string[],
  executable: (target: string) => boolean = () => false,
): { readonly setup: OtelSetup; readonly files: Map<string, string> } {
  const memory = memorySystem(seed, executable);
  const setup: OtelSetup = {
    paths: {
      home: HOME,
      base: `${HOME}/.better-effect/otel`,
      backups: `${HOME}/.better-effect/otel/backups`,
      prior: `${HOME}/.better-effect/otel/prior.json`,
      searchPath: '/kit/bin',
    },
    env: {},
    report: new SetupReport((line) => {
      lines.push(line);
    }),
    now: NOW,
    system: memory.system,
  };
  return { setup, files: memory.files };
}

function recorded(name: string, calls: string[]): () => Op<void> {
  return () =>
    op(`kit-${name}`)(async () => {
      await yieldNow();
      calls.push(name);
    });
}

const VARS = { KIT_ENABLE: '1' };

describe('otel contract: unit tests generated from this BDD description: Given the OTel types and the pure helpers of the harness contract and an in-memory system, When records, attributes, model names, settings texts and setup steps go in, Then the OTLP readers give the attributes, the times and the lists and ignore bad input (OTL-01), the event kit gives blank events and zero for a bad number (OTL-02), the settings text loses its comments and trailing commas and a bad line gives nothing (OTL-04), a comma inside a string is never touched (OTL-11), the text helpers cut trailing newlines (OTL-05), the setup report prints its lines and remembers a change and a failure (OTL-06), a write backs up the old text once and an unchanged text writes nothing (OTL-07), a merge keeps the prior value and gives it back (OTL-08), a missing tool is skipped by an installed target and a found tool is checked (OTL-09), and the in-memory system reads, writes, removes and reports a missing file with its name (OTL-10)', () => {
  it('[OTL-01] the attribute list, the nanoseconds, the list of records and the service name are read, and bad values give the empty answer (valid, invalid)', () => {
    expect(
      attributesOf([
        { key: 'a', value: { stringValue: 'x' } },
        { key: 'b', value: { intValue: '7' } },
        { key: 'c', value: { doubleValue: 1.5 } },
        { key: 'd', value: { boolValue: true } },
        { key: 'e', value: { other: 1 } },
        { value: { stringValue: 'no key' } },
      ]),
    ).toStrictEqual({ a: 'x', b: 7, c: 1.5, d: true });
    expect(attributesOf('nope')).toStrictEqual({});
    expect(millisOfNanos('1500000')).toBe(1);
    expect(millisOfNanos('12x')).toBe(0);
    expect(millisOfNanos(7)).toBe(0);
    expect(listOf({ spans: [{ a: 1 }, 'x', { b: 2 }] }, 'spans')).toStrictEqual([
      { a: 1 },
      { b: 2 },
    ]);
    expect(listOf({ spans: 'x' }, 'spans')).toStrictEqual([]);
    expect(
      serviceOf({
        resource: { attributes: [{ key: 'service.name', value: { stringValue: 'svc' } }] },
      }),
    ).toBe('svc');
    expect(serviceOf({ resource: 7 })).toBe('');
  });

  it('[OTL-02] the event kit reads a text and a number from the attributes, gives zero for a bad number, and builds the blank events (valid, invalid)', () => {
    expect(text({ a: 5 }, 'a')).toBe('5');
    expect(text({}, 'a')).toBe('');
    expect(amount({ a: '12' }, 'a')).toBe(12);
    expect(amount({ a: 'x' }, 'a')).toBe(0);
    expect(amount({}, 'a')).toBe(0);
    const base = baseEvent('pi', 's-1', 9);
    expect(base).toStrictEqual({
      key: { harness: 'pi', sessionID: 's-1' },
      time: 9,
      kind: 'other',
      name: '',
      id: '',
      text: '',
      model: '',
      status: '',
      duration: 0,
      firstToken: 0,
      tokensIn: 0,
      tokensCached: 0,
      tokensOut: 0,
      cost: 0,
    });
    expect(
      blank('pi', 's-1', {
        service: 'x',
        time: 9,
        body: '',
        attributes: { tool_name: 'read', model: 'm', duration_ms: 4 },
      }),
    ).toStrictEqual({ ...base, name: 'read', model: 'm', duration: 4 });
  });

  it('[OTL-04] a settings text loses its comments and trailing commas, a comment mark inside a string stays, and a line that is not JSON gives nothing (valid, invalid)', () => {
    expect(
      withoutJsoncExtras('{\n  // line\n  "a": "x // y", /* block */\n  "b": [1, 2,],\n}'),
    ).toBe('{\n  \n  "a": "x // y", \n  "b": [1, 2]\n}');
    expect(parseLine('{"a":1}')).toStrictEqual({ a: 1 });
    expect(parseLine('not json')).toBeUndefined();
  });

  it('[OTL-11] a comma before a closing bracket inside a string stays, a trailing comma before a comment and a bracket goes, and an open text ends cleanly (valid, invalid, exceptional)', () => {
    expect(withoutJsoncExtras('{"c": "jq [.a, .b,]", "d": "x, }"}')).toBe(
      '{"c": "jq [.a, .b,]", "d": "x, }"}',
    );
    expect(withoutJsoncExtras('{"a": [1,\n // note\n /* more */ ], "b": 2,\n}')).toBe(
      '{"a": [1\n \n  ], "b": 2\n}',
    );
    expect(withoutJsoncExtras('{"a": 1, "b": 2}')).toBe('{"a": 1, "b": 2}');
    expect(withoutJsoncExtras('[1,')).toBe('[1,');
    expect(withoutJsoncExtras('[1, // tail')).toBe('[1, ');
  });

  it('[OTL-05] the text helpers split lines without the last empty one and compare texts without the trailing newlines (valid)', () => {
    expect(linesOf('a\nb\n')).toStrictEqual(['a', 'b']);
    expect(linesOf('a\nb')).toStrictEqual(['a', 'b']);
    expect(linesOf('')).toStrictEqual([]);
    expect(sameText('a\n\n', 'a')).toBe(true);
    expect(sameText('a', 'b')).toBe(false);
    expect(trimmed('a\n\n\n')).toBe('a');
  });

  it('[OTL-06] the setup report prints each kind of line and remembers a change and a failure (valid)', () => {
    const lines: string[] = [];
    const report = new SetupReport((line) => {
      lines.push(line);
    });
    report.pass('one');
    expect([report.changed, report.failed]).toStrictEqual([false, false]);
    report.change('two');
    report.skip('three');
    report.fail('four');
    report.say('five');
    expect(lines).toStrictEqual(['OK   one', 'changed: two', 'SKIP three', 'FAIL four', 'five']);
    expect([report.changed, report.failed]).toStrictEqual([true, true]);
  });

  it('[OTL-07] a write backs up the old text once, stamps the second backup, writes the new text with one newline and prints the change; the same text writes nothing (valid, exceptional)', async () => {
    const lines: string[] = [];
    const file = `${HOME}/.kit/config.toml`;
    const { setup, files } = setupOver({ [file]: 'old\n' }, lines);
    const first = await run(writeIfChanged(setup, file, 'new\n\n', 'kit config'));
    expect(first.kind).toBe('ok');
    expect(files.get(file)).toBe('new\n');
    expect([...files.keys()].toSorted()).toStrictEqual(
      [
        file,
        `${HOME}/.better-effect/otel/backups/kit__config.toml.orig`,
        `${HOME}/.better-effect/otel/backups/kit__config.toml.${stamp()}`,
      ].toSorted(),
    );
    expect(lines).toStrictEqual([`changed: kit config (${file})`]);
    lines.length = 0;
    const again = await run(writeIfChanged(setup, file, 'new', 'kit config'));
    expect(again.kind).toBe('ok');
    expect(lines).toStrictEqual([]);
    const created = setupOver({}, lines);
    await run(writeIfChanged(created.setup, file, 'fresh', 'kit config'));
    expect([...created.files.keys()]).toStrictEqual([file]);
  });

  it('[OTL-08] a merge sets the variables, remembers the prior value in the prior file, writes nothing the second time, and gives the prior value back; a text that is not JSON fails with the file name (valid, invalid)', async () => {
    const lines: string[] = [];
    const file = `${HOME}/.kit/settings.json`;
    const seed = { [file]: '{\n  "env": {\n    "KIT_ENABLE": "0"\n  }\n}\n' };
    const { setup, files } = setupOver(seed, lines);
    const home = priorHomeOf('kit', file, undefined);
    const set = (doc: Record<string, unknown>, prior: Parameters<typeof envSet>[1]): void => {
      envSet(doc, prior, VARS, home);
    };
    const unset = (doc: Record<string, unknown>, prior: Parameters<typeof envUnset>[1]): void => {
      envUnset(doc, prior, VARS, home);
    };
    await run(mergeFile(setup, file, set, 'kit env'));
    expect(JSON.parse(files.get(file) ?? '{}')).toStrictEqual({ env: { KIT_ENABLE: '1' } });
    expect(files.has(setup.paths.prior)).toBe(true);
    expect(lines).toStrictEqual([`changed: kit env (${file})`]);
    lines.length = 0;
    await run(mergeFile(setup, file, set, 'kit env'));
    expect(lines).toStrictEqual([]);
    const doc = await run(readDoc(setup, file));
    expect(doc.kind === 'ok' && envHas(doc.value, VARS)).toBe(true);
    await run(mergeIfPresent(setup, file, unset, 'removed kit env'));
    expect(files.get(file)).toBe(seed[file]);
    const missing = setupOver({}, []);
    await run(mergeIfPresent(missing.setup, file, unset, 'removed kit env'));
    expect(missing.files.size).toBe(0);
    const broken = setupOver({ [file]: '{ not json' }, []);
    const failed = await run(mergeFile(broken.setup, file, set, 'kit env'));
    expect(failed.kind).toBe('failure');
    ok(failed.kind === 'failure');
    expect(failed.error.message).toBe(`${file}: the text is not JSON`);
  });

  it('[OTL-09] a target of a tool that is not installed prints the skip line for the check and the enable, and a tool on the search path is checked (valid, invalid)', async () => {
    const lines: string[] = [];
    const calls: string[] = [];
    const target: OtelTarget = installedTarget({
      id: 'kit',
      displayName: 'Kit',
      detect: (setup) => hasTool(setup, 'kit', `${HOME}/.kit`),
      check: recorded('check', calls),
      enable: recorded('enable', calls),
      disable: recorded('disable', calls),
    });
    const bare = setupOver({}, lines);
    await run(target.check(bare.setup));
    await run(target.enable(bare.setup));
    expect(lines).toStrictEqual(['SKIP Kit is not installed', 'SKIP Kit is not installed']);
    expect(calls).toStrictEqual([]);
    const onPath = setupOver({}, [], (item) => item === '/kit/bin/kit');
    await run(target.check(onPath.setup));
    const folder = setupOver({ [`${HOME}/.kit/x`]: 'y' }, []);
    await run(target.enable(folder.setup));
    await run(target.disable(bare.setup));
    expect(calls).toStrictEqual(['check', 'enable', 'disable']);
  });

  it('[OTL-10] the in-memory system reads and writes text, tells a file from a folder and from nothing, removes a folder with its files, and names the file that is missing (valid, invalid)', () => {
    const { system, files } = memorySystem({ '/a/b/c.txt': 'x' }, (target) => target === '/bin/a');
    expect(system.fileState('/a/b/c.txt')).toStrictEqual({ kind: 'ok', value: 'file' });
    expect(system.fileState('/a/b')).toStrictEqual({ kind: 'ok', value: 'folder' });
    expect(system.fileState('/zz')).toStrictEqual({ kind: 'ok', value: 'missing' });
    expect(fileIs(system.fileState('/a/b'), 'folder')).toBe(true);
    expect(system.executableState('/bin/a')).toStrictEqual({ kind: 'ok', value: true });
    expect(system.readText('/a/b/c.txt')).toStrictEqual({ kind: 'ok', value: 'x' });
    const missing = system.readText('/none');
    expect(missing.kind === 'failure' ? missing.error.message : '').toBe('/none: no such file');
    system.writeText('/a/d.txt', 'y');
    system.removePath('/a/b');
    expect([...files.keys()]).toStrictEqual(['/a/d.txt']);
    const emptySettings = system.parseSettings('/f', '  ');
    expect(emptySettings).toStrictEqual({ kind: 'ok', value: {} });
    const listed = system.parseSettings('/f', '[1]');
    expect(listed.kind === 'failure' ? listed.error.message : '').toBe('/f is not a JSON object');
  });
});

function stamp(): string {
  const at = new Date(NOW);
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${String(at.getFullYear())}${two(at.getMonth() + 1)}${two(at.getDate())}-${two(at.getHours())}${two(at.getMinutes())}${two(at.getSeconds())}`;
}
