import { describe, expect, it, rs } from '@rstest/core';
import { map, run } from '@better-effect/core';
import type { StandardResult, StandardSchema } from '@better-effect/schema';
import {
  array,
  boolean,
  maxValue,
  number,
  object,
  optional,
  picklist,
  pipe,
  string,
  transform,
  unknown,
} from 'valibot';
import { z } from 'zod/mini';
import { ConfigError, config } from '../src/index.ts';
import type { ConfigRecord, SourceFunction } from '../src/index.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { defectOf, flushAll, onAbort, reasonOf, throwNow } from '../../kernel/test/support/ops.ts';
import { assertFailure, assertOk } from '../../kernel/test/support/outcomes.ts';
import { thenableOf } from '../../kernel/test/support/thenable.ts';
import { collectUnhandled, settledProbe } from '../../kernel/test/support/unhandled.ts';

const SOURCE_FAILED = 'the config source failed';
const DEFAULT_PORT = 3001;

type Validate<Out> = (value: unknown) => StandardResult<Out> | Promise<StandardResult<Out>>;

function validator<Out>(validate: Validate<Out>): StandardSchema<unknown, Out> {
  return { '~standard': { version: 1, vendor: 'fixture', validate } };
}

interface Recorder {
  readonly schema: StandardSchema;
  readonly seen: unknown[];
}

function recorder(): Recorder {
  const seen: unknown[] = [];
  const schema = validator<unknown>((value) => {
    seen.push(value);
    return { value };
  });
  return { schema, seen };
}

function withoutPrototype(fields: ConfigRecord): object {
  const target = { ...fields };
  Reflect.setPrototypeOf(target, null);
  return target;
}

function recordWith(
  key: string,
  get: () => unknown,
  target: Record<string, unknown> = {},
): ConfigRecord {
  return Object.defineProperty(target, key, { configurable: true, enumerable: true, get });
}

function hideKey(record: ConfigRecord, key: string): void {
  Object.defineProperty(record, key, { enumerable: false });
}

function changedByFirst(change: (record: ConfigRecord, key: string) => void): ConfigRecord {
  const record: Record<string, unknown> = {};
  const first = (): string => {
    change(record, 'then');
    return 'first';
  };
  recordWith('first', first, record);
  return recordWith('then', () => 'captured', record);
}

async function nextTurn(change: () => void): Promise<void> {
  await Promise.resolve();
  change();
}

const FORMS: readonly ((record: ConfigRecord) => SourceFunction)[] = [
  (record) => () => record,
  (record) => async () => Promise.resolve(record),
];

const Host = object({ HOST: string('HOST must be text') });

const Database = object({
  database: object({ host: string(), port: number() }, 'the database needs a host and a port'),
  items: array(object({ name: string() }, 'an item needs a name')),
});

const WithDefaults = object({
  PORT: optional(number('PORT must be a number'), 3000),
  MODE: optional(picklist(['dev', 'prod'], 'MODE is not known'), 'dev'),
});

const WithLabel = object({
  HOST: string('HOST must be text'),
  LABEL: optional(string('LABEL must be text')),
});

const WithGroup = object({
  database: optional(
    object({ host: string(), port: number() }, 'the database group is not complete'),
    { host: 'localhost', port: 5432 },
  ),
});

const Ports = object({
  PRIMARY: optional(pipe(number(), maxValue(65_535, 'PRIMARY is out of range'))),
  SECONDARY: optional(pipe(number(), maxValue(65_535, 'SECONDARY is out of range'))),
});

describe('config', () => {
  it('[B-Config-coreother01-01] [regression] valid values give exactly the output of the validator', async () => {
    const schema = object({
      database: object({ host: string(), port: number() }),
      tags: array(string()),
      limit: pipe(string(), transform(Number)),
    });
    const source = {
      database: { host: 'db.local', port: 5432 },
      tags: ['blue', 'green'],
      limit: '12',
    };
    expect(await run(config(schema, source))).toStrictEqual({
      kind: 'ok',
      value: {
        database: { host: 'db.local', port: 5432 },
        tags: ['blue', 'green'],
        limit: 12,
      },
    });
  });

  it('[B-Config-coreother01-02] [regression] an absent nested key gives an issue with the full path from the root', async () => {
    const source = { database: { port: 5432 }, items: [{ name: 'first' }, {}] };
    const failure = assertFailure(await run(config(Database, source)));
    expect(failure).toBeInstanceOf(ConfigError);
    expect(failure.issues).toStrictEqual([
      { message: 'the database needs a host and a port', path: ['database', 'host'] },
      { message: 'an item needs a name', path: ['items', 1, 'name'] },
    ]);
  });

  it('[B-Config-coreother01-03] [regression] present invalid values stay issues at their keys and no default replaces them', async () => {
    const failure = assertFailure(await run(config(WithDefaults, { PORT: 'http', MODE: 'test' })));
    expect(failure).toBeInstanceOf(ConfigError);
    expect(failure.issues).toStrictEqual([
      { message: 'PORT must be a number', path: ['PORT'] },
      { message: 'MODE is not known', path: ['MODE'] },
    ]);
  });

  it('[B-Config-coreother01-04] [regression] a default is used only for an absent key', async () => {
    const absent = await run(config(WithDefaults, {}));
    const partial = await run(config(WithDefaults, { PORT: 8080, MODE: undefined }));
    const present = await run(config(WithDefaults, { PORT: 9090, MODE: 'prod' }));
    expect([absent, partial, present].map(assertOk)).toStrictEqual([
      { PORT: 3000, MODE: 'dev' },
      { PORT: 8080, MODE: 'dev' },
      { PORT: 9090, MODE: 'prod' },
    ]);
  });

  it('[B-Config-coreother01-05] [regression] an absent optional key gives undefined, a valid one its value, and an invalid one an issue', async () => {
    const absent = assertOk(await run(config(WithLabel, { HOST: 'a.local' })));
    const present = assertOk(await run(config(WithLabel, { HOST: 'b.local', LABEL: 'blue' })));
    const invalid = assertFailure(await run(config(WithLabel, { HOST: 'c.local', LABEL: 7 })));
    expect(absent.HOST).toBe('a.local');
    expect(absent.LABEL).toBeUndefined();
    expect(present).toStrictEqual({ HOST: 'b.local', LABEL: 'blue' });
    expect(invalid.issues).toStrictEqual([{ message: 'LABEL must be text', path: ['LABEL'] }]);
  });

  it('[B-Config-coreother01-06] [regression] a partial or empty group is an error and the fallback of the group is not used', async () => {
    const absent = await run(config(WithGroup, {}));
    const partial = await run(config(WithGroup, { database: { host: 'db.local' } }));
    const empty = await run(config(WithGroup, { database: {} }));
    const message = 'the database group is not complete';
    expect(assertOk(absent)).toStrictEqual({ database: { host: 'localhost', port: 5432 } });
    expect(assertFailure(partial).issues).toStrictEqual([{ message, path: ['database', 'port'] }]);
    expect(assertFailure(empty).issues).toStrictEqual([
      { message, path: ['database', 'host'] },
      { message, path: ['database', 'port'] },
    ]);
  });

  it('[B-Config-coreother01-07] [regression] a wrong container shape is an issue at that key, also for an optional field', async () => {
    const schema = object({
      tags: optional(array(string(), 'tags must be a list')),
      ports: optional(array(number(), 'ports must be a list'), [3000]),
      database: optional(object({ host: string() }, 'database must be a group')),
    });
    const source = { tags: 'blue,green', ports: { first: 8080 }, database: 'db.local' };
    const failure = assertFailure(await run(config(schema, source)));
    expect(failure.issues).toStrictEqual([
      { message: 'tags must be a list', path: ['tags'] },
      { message: 'ports must be a list', path: ['ports'] },
      { message: 'database must be a group', path: ['database'] },
    ]);
  });

  it('[B-Config-coreother01-09] [regression] an invalid primary key does not fall through to the secondary key', async () => {
    const portOf = (source: ConfigRecord) =>
      map(config(Ports, source), ({ PRIMARY, SECONDARY }) => PRIMARY ?? SECONDARY ?? DEFAULT_PORT);
    expect(assertOk(await run(portOf({ SECONDARY: 4000 })))).toBe(4000);
    expect(assertOk(await run(portOf({})))).toBe(DEFAULT_PORT);
    const failure = assertFailure(await run(portOf({ PRIMARY: 70_000, SECONDARY: 4000 })));
    expect(failure.issues).toStrictEqual([
      { message: 'PRIMARY is out of range', path: ['PRIMARY'] },
    ]);
  });

  it('[B-Config-coreother01-14] [regression] a permissive schema gets the raw value', async () => {
    const schema = object({ LIMIT: unknown(), LEVELS: unknown() });
    const outcome = await run(config(schema, { LIMIT: '8080', LEVELS: ['1', 2] }));
    expect(assertOk(outcome)).toStrictEqual({ LIMIT: '8080', LEVELS: ['1', 2] });
  });

  it('[B-Config-coreother01-15] [regression] a transform that changes the shape returns its output', async () => {
    const address = pipe(
      string(),
      transform((text) => {
        const [host = '', port = ''] = text.split(':');
        return { host, port };
      }),
    );
    const owner = pipe(
      object({ first: string(), last: string() }),
      transform((name) => `${name.last}, ${name.first}`),
    );
    const source = { address: 'db.local:5432', owner: { first: 'Ada', last: 'Byron' } };
    const outcome = await run(config(object({ address, owner }), source));
    expect(assertOk(outcome)).toStrictEqual({
      address: { host: 'db.local', port: '5432' },
      owner: 'Byron, Ada',
    });
  });

  it('[B-Config-coreother01-16] [regression] unrelated keys cause no failure and are not in the result', async () => {
    const source = { SHELL: '/bin/sh', HOST: 'a.local', NESTED: { deep: [1] } };
    expect(assertOk(await run(config(Host, source)))).toStrictEqual({ HOST: 'a.local' });
  });

  it('[B-ConfigProvider-coreother01-01] [regression] a function source is called once for each run, with the signal of the run', async () => {
    const signals: AbortSignal[] = [];
    const answers = [{ HOST: 'a.local' }, Promise.resolve({ HOST: 'b.local' })];
    const pending = deferred<ConfigRecord>();
    const target = config(Host, (signal): ConfigRecord | Promise<ConfigRecord> => {
      signals.push(signal);
      return answers[signals.length - 1] ?? pending.promise;
    });
    expect(assertOk(await run(target))).toStrictEqual({ HOST: 'a.local' });
    expect(signals).toHaveLength(1);
    expect(assertOk(await run(target))).toStrictEqual({ HOST: 'b.local' });
    expect(signals).toHaveLength(2);
    const stop = new Error('stop');
    const controller = abortController();
    const running = run(target, {}, { signal: controller.signal });
    await flushAll();
    expect(signals).toHaveLength(3);
    expect(signals[2]?.aborted).toBe(false);
    controller.abort(stop);
    expect(signals[2]?.aborted).toBe(true);
    expect(signals[2]?.reason).toBe(stop);
    expect(reasonOf(await running)).toBe(stop);
  });

  it('[B-ConfigProvider-coreother01-02] [regression] a source that throws or rejects gives a ConfigError with the same cause, also when each key has a default', async () => {
    const thrown = new Error('disk is gone');
    const rejected = { code: 'EACCES' };
    const throwing = assertFailure(await run(config(WithDefaults, () => throwNow(thrown))));
    const rejecting = assertFailure(
      await run(
        config(WithDefaults, async () => {
          await flushAll(1);
          return throwNow(rejected);
        }),
      ),
    );
    expect(throwing).toBeInstanceOf(ConfigError);
    expect(rejecting).toBeInstanceOf(ConfigError);
    expect(throwing.cause).toBe(thrown);
    expect(rejecting.cause).toBe(rejected);
    expect([throwing.issues, rejecting.issues]).toStrictEqual([
      [{ message: SOURCE_FAILED, path: [] }],
      [{ message: SOURCE_FAILED, path: [] }],
    ]);
  });

  it('[B-ConfigProvider-coreother01-05] [regression] numbers, booleans and bigints reach the validator as they are', async () => {
    const { schema, seen } = recorder();
    const outcome = await run(config(schema, { limit: 42, debug: false, size: 9n }));
    expect(outcome.kind).toBe('ok');
    expect(seen).toStrictEqual([withoutPrototype({ limit: 42, debug: false, size: 9n })]);
  });

  it('[CNFG-01] [regression] three invalid fields give one error with three issues in the order of the validator', async () => {
    const schema = object({
      PORT: number('PORT must be a number'),
      HOST: string('HOST must be text'),
      MODE: boolean('MODE must be true or false'),
    });
    const outcome = await run(config(schema, { MODE: 'on', HOST: 1, PORT: 'http' }));
    const failure = assertFailure(outcome);
    expect(failure).toBeInstanceOf(ConfigError);
    expect(failure.issues).toStrictEqual([
      { message: 'PORT must be a number', path: ['PORT'] },
      { message: 'HOST must be text', path: ['HOST'] },
      { message: 'MODE must be true or false', path: ['MODE'] },
    ]);
    expect(failure.message).toBe(
      'PORT: PORT must be a number\nHOST: HOST must be text\nMODE: MODE must be true or false',
    );
  });

  it('[CNFG-04] [regression] a coercing schema returns its number and a text schema keeps the text', async () => {
    const source = { PORT: '8080' };
    const coerced = await run(config(z.object({ PORT: z.coerce.number() }), source));
    const text = await run(config(object({ PORT: string() }), source));
    expect(assertOk(coerced)).toStrictEqual({ PORT: 8080 });
    expect(assertOk(text)).toStrictEqual({ PORT: '8080' });
  });

  it('[CNFG-05] [regression] a ConfigError that a source throws, rejects with, returns or resolves with is the failure itself and the validator is not called', async () => {
    const given = new ConfigError({ issues: [{ message: 'no file', path: ['file'] }] });
    const sources: Readonly<Record<string, SourceFunction>> = {
      throws: () => throwNow(given),
      rejects: async () => {
        await flushAll(1);
        return throwNow(given);
      },
      returns: () => given,
      resolves: async () => Promise.resolve(given),
    };
    const { schema, seen } = recorder();
    const same: (readonly [string, boolean])[] = [];
    for (const [form, source] of Object.entries(sources)) {
      same.push([form, assertFailure(await run(config(schema, source))) === given]);
    }
    expect(same).toStrictEqual([
      ['throws', true],
      ['rejects', true],
      ['returns', true],
      ['resolves', true],
    ]);
    expect(seen).toStrictEqual([]);
  });

  it('[CNFG-08] [regression] an abort while the source is pending ends aborted at once and a late answer changes nothing', async () => {
    const answer = deferred<ConfigRecord>();
    const { schema, seen } = recorder();
    const stop = new Error('stop');
    const controller = abortController();
    const running = run(
      config(schema, async () => answer.promise),
      {},
      { signal: controller.signal },
    );
    const probe = settledProbe(running);
    await flushAll();
    expect(probe.isDone()).toBe(false);
    controller.abort(stop);
    await flushAll();
    expect(probe.isDone()).toBe(true);
    answer.resolve({ HOST: 'late.local' });
    await flushAll();
    expect(reasonOf(await running)).toBe(stop);
    expect(seen).toStrictEqual([]);
  });

  it('[CNFG-09] [regression] an abort while the validator is pending ends aborted at once', async () => {
    const answer = deferred<StandardResult<string>>();
    const calls: unknown[] = [];
    const slow = validator<string>(async (value) => {
      calls.push(value);
      return answer.promise;
    });
    const stop = new Error('stop');
    const controller = abortController();
    const running = run(config(slow, { HOST: 'a.local' }), {}, { signal: controller.signal });
    const probe = settledProbe(running);
    await flushAll();
    expect(calls).toHaveLength(1);
    expect(probe.isDone()).toBe(false);
    controller.abort(stop);
    await flushAll();
    expect(probe.isDone()).toBe(true);
    answer.resolve({ value: 'late' });
    await flushAll();
    expect(reasonOf(await running)).toBe(stop);
  });

  it('[CNFG-10] [regression] a validator that throws or rejects is a defect with the thrown value', async () => {
    const thrown = new Error('validator exploded');
    const rejected = new Error('validator rejected');
    const throwing = validator<string>(() => throwNow(thrown));
    const rejecting = validator<string>(async () => {
      await flushAll(1);
      return throwNow(rejected);
    });
    expect(defectOf(await run(config(throwing, { HOST: 'a.local' })))).toBe(thrown);
    expect(defectOf(await run(config(rejecting, { HOST: 'a.local' })))).toBe(rejected);
  });

  it('[CNFG-11] [regression] building the op reads nothing and two runs read twice', async () => {
    const reads: string[] = [];
    const record = {
      get HOST(): string {
        reads.push('record');
        return 'a.local';
      },
    };
    const fromRecord = config(Host, record);
    const fromFunction = config(Host, () => {
      reads.push('function');
      return { HOST: 'b.local' };
    });
    await flushAll();
    expect(reads).toStrictEqual([]);
    const values: unknown[] = [];
    for (const target of [fromRecord, fromRecord, fromFunction, fromFunction]) {
      values.push(assertOk(await run(target)));
    }
    expect(values).toStrictEqual([
      { HOST: 'a.local' },
      { HOST: 'a.local' },
      { HOST: 'b.local' },
      { HOST: 'b.local' },
    ]);
    expect(reads).toStrictEqual(['record', 'record', 'function', 'function']);
  });

  it('[CNFG-12] [regression] a thenable output of the validator is returned as it is and is not awaited', async () => {
    const thenable = thenableOf(1);
    const then = rs.spyOn(thenable, 'then');
    const schema = validator<PromiseLike<number>>(() => ({ value: thenable }));
    const outcome = await run(config(schema, { HOST: 'a.local' }));
    expect(assertOk(outcome) === thenable).toBe(true);
    expect(then).not.toHaveBeenCalled();
  });

  it('[CNFG-20] [regression] a thrown error whose name getter throws becomes the cause of one ConfigError', async () => {
    const hostile = new Error('hostile');
    Object.defineProperty(hostile, 'name', { get: () => throwNow(new Error('name exploded')) });
    const failure = assertFailure(await run(config(Host, () => throwNow(hostile))));
    expect(failure).toBeInstanceOf(ConfigError);
    expect(failure.cause === hostile).toBe(true);
    expect(failure.issues).toStrictEqual([{ message: SOURCE_FAILED, path: [] }]);
  });

  it('[CNFG-21] [regression] a record with the keys name and issues is data, not a failure, and each key is read once', async () => {
    const reads: string[] = [];
    const record = {
      get name(): string {
        reads.push('name');
        return 'ConfigError';
      },
      get issues(): readonly unknown[] {
        reads.push('issues');
        return [];
      },
    };
    const { schema, seen } = recorder();
    const direct = await run(config(schema, record));
    const returned = await run(config(schema, () => record));
    expect([direct.kind, returned.kind]).toStrictEqual(['ok', 'ok']);
    const data = withoutPrototype({ name: 'ConfigError', issues: [] });
    expect(seen).toStrictEqual([data, data]);
    expect(reads).toStrictEqual(['name', 'issues', 'name', 'issues']);
  });

  it('[CNFG-22] [regression] a thrown error with the name ConfigError and no list of issues becomes the cause of a new ConfigError', async () => {
    const bare = Object.assign(new Error('no list'), { name: 'ConfigError' });
    const text = Object.assign(new Error('text'), { name: 'ConfigError', issues: 'none' });
    for (const thrown of [bare, text]) {
      const failure = assertFailure(await run(config(Host, () => throwNow(thrown))));
      expect(failure).toBeInstanceOf(ConfigError);
      expect(failure.cause).toBe(thrown);
      expect(failure.issues).toStrictEqual([{ message: SOURCE_FAILED, path: [] }]);
    }
  });

  it('[CNFG-23] [regression] a late rejection of an abandoned source does not leak', async () => {
    const answer = deferred<ConfigRecord>();
    const stop = new Error('stop');
    const controller = abortController();
    const unhandled = await collectUnhandled(async () => {
      const target = config(Host, async () => answer.promise);
      const running = run(target, {}, { signal: controller.signal });
      await flushAll();
      controller.abort(stop);
      await flushAll();
      answer.reject(new Error('late failure'));
      await flushAll();
      expect(reasonOf(await running)).toBe(stop);
    });
    expect(unhandled).toStrictEqual([]);
  });

  it('[CNFG-26] a function source reads a noncallable then key once per run', async () => {
    const { schema, seen } = recorder();
    let reads = 0;
    const record = recordWith('then', () => {
      reads += 1;
      return reads;
    });
    const returned = config(schema, () => record);
    expect((await run(returned)).kind).toBe('ok');
    expect((await run(returned)).kind).toBe('ok');
    expect(reads).toBe(2);
    const handedOver: number[] = [];
    const promised = config(schema, (): ConfigRecord | Promise<ConfigRecord> => {
      const answer = Promise.resolve(record);
      handedOver.push(reads);
      return answer;
    });
    expect((await run(promised)).kind).toBe('ok');
    expect((await run(promised)).kind).toBe('ok');
    expect(handedOver).toStrictEqual([3, 5]);
    expect(reads).toBe(6);
    const texts = seen.map((value) => JSON.stringify(value));
    expect(texts).toStrictEqual(['{"then":1}', '{"then":2}', '{"then":4}', '{"then":6}']);
  });

  it('[CNFG-27] [regression] a callable then key is read once and called on its own object, and a promise that it gives is awaited', async () => {
    const { schema, seen } = recorder();
    const then = rs.fn((resolve: (value: unknown) => void) => {
      resolve(Promise.resolve({ HOST: 'a.local' }));
    });
    let reads = 0;
    const source = recordWith('then', () => {
      reads += 1;
      return then;
    });
    expect((await run(config(schema, () => source))).kind).toBe('ok');
    expect(reads).toBe(1);
    expect(then).toHaveBeenCalledTimes(1);
    expect(then.mock.contexts[0] === source).toBe(true);
    expect(seen).toStrictEqual([withoutPrototype({ HOST: 'a.local' })]);
  });

  it('[CNFG-28] [regression] a then key that throws while it is read is the cause of one ConfigError', async () => {
    const { schema, seen } = recorder();
    const thrown = new Error('then exploded');
    const source = recordWith('then', () => throwNow(thrown));
    const failure = assertFailure(await run(config(schema, () => source)));
    expect(failure).toBeInstanceOf(ConfigError);
    expect(failure.cause).toBe(thrown);
    expect(failure.issues).toStrictEqual([{ message: SOURCE_FAILED, path: [] }]);
    expect(seen).toStrictEqual([]);
  });

  it('[CNFG-29] abort wins when the pending source rejects with a distinct error during abort', async () => {
    const answer = deferred<ConfigRecord>();
    const { schema, seen } = recorder();
    const rejected: Error[] = [];
    const target = config(schema, (signal): ConfigRecord | Promise<ConfigRecord> => {
      onAbort(signal, () => {
        const failed = new Error('source stopped');
        rejected.push(failed);
        answer.reject(failed);
      });
      return answer.promise;
    });
    const stop = new Error('stop');
    const controller = abortController();
    const running = run(target, {}, { signal: controller.signal });
    await flushAll();
    controller.abort(stop);
    const outcome = await running;
    expect(rejected).toHaveLength(1);
    expect(seen).toStrictEqual([]);
    expect(outcome.kind).toBe('aborted');
    expect(reasonOf(outcome)).toBe(stop);
  });

  it('[CNFG-33] [regression] a then function that throws is the cause of one ConfigError, and a throw after its answer changes nothing', async () => {
    const { schema, seen } = recorder();
    const thrown = new Error('then exploded');
    const early = recordWith('then', () => () => throwNow(thrown));
    const late = recordWith('then', () => (resolve: (value: unknown) => void) => {
      resolve({ HOST: 'a.local' });
      throwNow(thrown);
    });
    expect(assertFailure(await run(config(schema, () => early))).cause).toBe(thrown);
    expect((await run(config(schema, () => late))).kind).toBe('ok');
    expect(seen).toStrictEqual([withoutPrototype({ HOST: 'a.local' })]);
  });

  it('[CNFG-34] a then key that an earlier getter hides is left out, for a returned and a promised record', async () => {
    const { schema, seen } = recorder();
    for (const form of FORMS) {
      expect((await run(config(schema, form(changedByFirst(hideKey))))).kind).toBe('ok');
    }
    const left = withoutPrototype({ first: 'first' });
    expect(seen).toStrictEqual([left, left]);
  });

  it('[CNFG-35] [regression] a then key that an earlier getter deletes is left out, for a returned and a promised record', async () => {
    const { schema, seen } = recorder();
    const drop = (record: ConfigRecord, key: string): void => {
      Reflect.deleteProperty(record, key);
    };
    for (const form of FORMS) {
      expect((await run(config(schema, form(changedByFirst(drop))))).kind).toBe('ok');
    }
    const left = withoutPrototype({ first: 'first' });
    expect(seen).toStrictEqual([left, left]);
  });

  it('[CNFG-36] [regression] a hidden or inherited then getter that installs an own then key gives only the installed value', async () => {
    const { schema, seen } = recorder();
    const installing = (record: Record<string, unknown>) => (): string => {
      recordWith('then', () => 'public', record);
      return 'private';
    };
    const hidden: Record<string, unknown> = {};
    hideKey(recordWith('then', installing(hidden), hidden), 'then');
    const inherited: Record<string, unknown> = {};
    Reflect.setPrototypeOf(inherited, recordWith('then', installing(inherited)));
    for (const record of [hidden, inherited]) {
      expect((await run(config(schema, () => record))).kind).toBe('ok');
    }
    const installed = withoutPrototype(recordWith('then', () => 'public'));
    expect(seen).toStrictEqual([installed, installed]);
  });

  it('[CNFG-37] [regression] a then function is called in a later job, after the work that the source queued', async () => {
    const { schema, seen } = recorder();
    const current = { HOST: 'early' };
    const queued: Promise<void>[] = [];
    const answer = recordWith('then', () => (resolve: (value: unknown) => void) => {
      resolve({ ...current });
    });
    const change = (): void => {
      current.HOST = 'ready';
    };
    const source: SourceFunction = () => {
      queued.push(nextTurn(change));
      return answer;
    };
    expect((await run(config(schema, source))).kind).toBe('ok');
    await Promise.all(queued);
    expect(seen).toStrictEqual([withoutPrototype({ HOST: 'ready' })]);
  });

  it('[CNFG-38] [regression] a nested thenable keeps the then function and the turn that it had when it was given', async () => {
    const { schema, seen } = recorder();
    const current = { HOST: 'initial' };
    const queued: Promise<void>[] = [];
    const calls: string[] = [];
    const answering = (resolve: (value: unknown) => void): void => {
      calls.push('nested');
      resolve({ ...current });
    };
    const change = (): void => {
      current.HOST = 'changed';
    };
    const nested: Record<string, unknown> = {};
    recordWith('then', () => answering, nested);
    const source = recordWith('then', () => (resolve: (value: unknown) => void) => {
      resolve(nested);
      recordWith('then', () => 'replaced', nested);
      queued.push(nextTurn(change));
      calls.push('outer done');
    });
    expect((await run(config(schema, () => source))).kind).toBe('ok');
    await Promise.all(queued);
    expect(calls).toStrictEqual(['outer done', 'nested']);
    expect(seen).toStrictEqual([withoutPrototype({ HOST: 'initial' })]);
  });

  it('[CNFG-39] a record with the prototype of Error is data, and its name and its issues are read once', async () => {
    const { schema, seen } = recorder();
    const reads: string[] = [];
    const errorLike = (key: string, fields: Record<string, unknown>): ConfigRecord => {
      const get = (): string => `data${reads.push(key)}`;
      Reflect.setPrototypeOf(fields, Error.prototype);
      return recordWith(key, get, fields);
    };
    for (const form of FORMS) {
      const named = form(errorLike('name', {}));
      const listed = form(errorLike('issues', { name: 'ConfigError' }));
      expect((await run(config(schema, named))).kind).toBe('ok');
      expect((await run(config(schema, listed))).kind).toBe('ok');
    }
    expect(reads).toStrictEqual(['name', 'issues', 'name', 'issues']);
    expect(seen).toStrictEqual(
      [
        { name: 'data1' },
        { name: 'ConfigError', issues: 'data2' },
        { name: 'data3' },
        { name: 'ConfigError', issues: 'data4' },
      ].map(withoutPrototype),
    );
  });

  it('[CNFG-40] [regression] only the first answer of a thenable counts, and the then key of a later answer is not read', async () => {
    const { schema, seen } = recorder();
    const reads: string[] = [];
    const late = recordWith('then', () => reads.push('late'));
    const refused = new Error('refused');
    type Settler = (value: unknown) => void;
    const given = recordWith('then', () => (resolve: Settler) => {
      resolve({ HOST: 'a.local' });
      resolve(late);
    });
    const rejecting = recordWith('then', () => (resolve: Settler, reject: Settler) => {
      reject(refused);
      resolve(late);
    });
    expect((await run(config(schema, () => given))).kind).toBe('ok');
    expect(assertFailure(await run(config(schema, () => rejecting))).cause).toBe(refused);
    expect(seen).toStrictEqual([withoutPrototype({ HOST: 'a.local' })]);
    expect(reads).toStrictEqual([]);
  });

  it('[CNFG-41] a name getter of a returned record that throws is read once and gives an issue at its key', async () => {
    const { schema, seen } = recorder();
    const thrown: Error[] = [];
    const fields: Record<string, unknown> = {};
    Reflect.setPrototypeOf(fields, Error.prototype);
    const get = (): never => {
      const next = new Error(`read ${thrown.length + 1}`);
      thrown.push(next);
      return throwNow(next);
    };
    const record = recordWith('name', get, fields);
    const failure = assertFailure(await run(config(schema, () => record)));
    expect(failure.issues).toStrictEqual([
      { message: 'the config value cannot be read', path: ['name'] },
    ]);
    expect(thrown).toHaveLength(1);
    expect(failure.cause).toBe(thrown[0]);
    expect(seen).toStrictEqual([]);
  });
});
