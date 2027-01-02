import { readFileSync } from 'node:fs';
import path from 'node:path';
import { op, run } from '@better-effect/kernel';
import { isArray, isRecord, isRecordOrArray } from '@better-effect/kernel/guards';
import { describe, expect, it } from '@rstest/core';
import { DEFAULT_START, UsageError } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import type { KnownKeys } from '../src/cli-config-known-keys.ts';
import { settingsOf } from '../src/supervisor-renew.ts';
import { CONFIG_FILE, STUB_RUN, filesOf, started } from './support/start-rig.ts';

const FILE = path.resolve(import.meta.dirname, '../../../config/ze-factory.json');
const NO_VALID = 'the config file has no valid';
const OTHER_READER: readonly string[] = [
  'chatBridge',
  'commitAllow',
  'gateReuse.ignores',
  'gates',
  'jobOptions',
  'jobRights',
  'localGates',
];

function committed(): Readonly<Record<string, unknown>> {
  const root: unknown = JSON.parse(readFileSync(FILE, 'utf8'));
  return isRecord(root) ? root : {};
}

function messageIn(text: string): string | undefined {
  const found = decodeConfig(text);
  return found.kind === 'failure' ? found.error.message : undefined;
}

function configMessageOf(root: unknown): string | undefined {
  return messageIn(JSON.stringify(root));
}

function sectionsIn(value: unknown, at: readonly string[]): readonly (readonly string[])[] {
  if (!isRecordOrArray(value) || OTHER_READER.includes(at.join('.'))) return [];
  const inner = Object.entries(value).flatMap(([key, each]) => sectionsIn(each, [...at, key]));
  return isArray(value) ? inner : [at, ...inner];
}

function withOddKey(value: unknown, at: readonly string[]): unknown {
  const [name, ...rest] = at;
  if (isArray(value)) {
    return value.map((item, index) => (String(index) === name ? withOddKey(item, rest) : item));
  }
  if (!isRecord(value)) return value;
  return name === undefined
    ? { ...value, zzOdd: 1 }
    : { ...value, [name]: withOddKey(value[name], rest) };
}

async function settingsFor(root: unknown): Promise<unknown> {
  const text = JSON.stringify(root);
  const read = () => op('fake-read')(async () => Promise.resolve(text));
  const found = await run(settingsOf({ config: 'c.json', read })());
  return found.kind === 'ok' ? found.value : undefined;
}

describe('unknown keys of the config file: a key that no reader knows is refused and named by its dotted path', () => {
  it('[CKNK-01] [regression] the committed file is accepted, and so are other names in its open maps (valid)', () => {
    const root = committed();
    expect(configMessageOf(root)).toBeUndefined();
    const open = {
      gates: { 'my gate': { limitMinutes: 5 } },
      gateReuse: { ignores: { vocabulary: ['^docs/'] } },
      github: { actsFor: { 'other-app[bot]': 'octo' } },
    };
    expect(configMessageOf({ ...root, ...open })).toBeUndefined();
  });

  it('[CKNK-02] one odd key on the root or in any section of the committed file is named by its path (invalid)', () => {
    const root = committed();
    const sections = sectionsIn(root, []);
    expect(sections.length).toBeGreaterThan(50);
    for (const at of sections) {
      expect(configMessageOf(withOddKey(root, at))).toBe(
        `${NO_VALID} ${[...at, 'zzOdd'].join('.')} (an unknown key)`,
      );
    }
  });

  it('[CKNK-03] two unknown keys and one wrong value are named in one message (invalid)', () => {
    const root = { ...committed(), measureMinutes: 0, roomPool: { maxSzie: 3 }, roomPoool: {} };
    expect(configMessageOf(root)).toBe(
      `${NO_VALID} measureMinutes, roomPool.maxSzie (an unknown key), roomPoool (an unknown key)`,
    );
  });

  it('[CKNK-04] a wrong key in the entry of a gate and a unit that gateReuse.ignores does not know are named (invalid)', () => {
    const gates = { 'my gate': { limitMinutes: 5, hangMinute: 1 } };
    expect(configMessageOf({ ...committed(), gates })).toBe(
      `${NO_VALID} gates.my gate.hangMinute (an unknown key)`,
    );
    const gateReuse = { ignores: { zzOdd: [] } };
    expect(configMessageOf({ ...committed(), gateReuse })).toBe(
      `${NO_VALID} gateReuse.ignores.zzOdd`,
    );
  });

  it('[CKNK-05] [regression] the runner leaves the keys of chatBridge to the bridge (valid)', () => {
    expect(configMessageOf({ ...committed(), chatBridge: { zzOdd: 1 } })).toBeUndefined();
  });

  it('[CKNK-06] own keys with the names __proto__ and constructor are unknown keys (exceptional)', () => {
    const root = JSON.stringify({ ...sampleConfig(), disk: {} });
    const odd = '{"__proto__":1,"constructor":2}';
    expect(messageIn(root.replace('"disk":{}', `"disk":${odd}`))).toBe(
      `${NO_VALID} disk.__proto__ (an unknown key), disk.constructor (an unknown key)`,
    );
  });

  it('[CKNK-07] a start and a dry start stop with the path of the key (invalid)', async () => {
    const text = JSON.stringify({ ...sampleConfig(), roomPool: { maxSzie: 3 } });
    const files = filesOf({ [CONFIG_FILE]: text });
    const message = `${NO_VALID} roomPool.maxSzie (an unknown key)`;
    const start = await started(STUB_RUN, [], { files });
    const error = start.result.kind === 'failure' ? start.result.error : undefined;
    expect(error).toBeInstanceOf(UsageError);
    expect(error).toMatchObject({ message });
    const dry = await started(['--dry-start', '--config', CONFIG_FILE], [], { files });
    expect(dry.result).toStrictEqual({ kind: 'ok', value: { kind: 'done', code: 1 } });
    expect(dry.prompter.said.some((line) => line.includes(message))).toBe(true);
  });

  it('[CKNK-08] an unknown key at any place does not change the settings of the supervisor, and a wrong start value gives the default (valid, exceptional)', async () => {
    const start = { renewSupervisor: true };
    for (const odd of [
      { zzOdd: 1 },
      { start: { ...start, zzOdd: 1 } },
      { commitAllow: [{ issue: 1, path: '.github/workflows/a.yml', zzOdd: 1 }] },
      { localGates: { zzOdd: ['a'] } },
      { orderSpeed: { prepareSteps: { zzOdd: [] } } },
    ]) {
      expect(await settingsFor({ ...sampleConfig(), start, ...odd })).toStrictEqual({
        ...DEFAULT_START,
        renewSupervisor: true,
      });
    }
    const wrong = { ...start, healthyMinutes: 'x' };
    expect(await settingsFor({ ...sampleConfig(), start: wrong })).toStrictEqual(DEFAULT_START);
  });

  it('[CKNK-09] [regression] the table type asks for an entry of each key, also of an optional key (valid)', () => {
    interface Sample {
      readonly a: string;
      readonly b?: number;
    }
    const full: KnownKeys<Sample> = { a: 'value', b: 'value' };
    // @ts-expect-error -- the key b has no entry
    const short: KnownKeys<Sample> = { a: 'value' };
    expect([full, short].map((table) => Object.keys(table))).toStrictEqual([['a', 'b'], ['a']]);
  });
});
