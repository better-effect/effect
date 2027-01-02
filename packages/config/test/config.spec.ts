import { describe, expect, it, rs } from '@rstest/core';
import { map, run } from '@better-effect/core';
import {
  array,
  boolean,
  maxValue,
  number,
  object,
  optional,
  pipe,
  string,
  transform,
  unknown,
} from 'valibot';
import { z } from 'zod/mini';
import { ConfigError, config } from '../src/index.ts';
import type { ConfigRecord } from '../src/index.ts';
import { defectOf, flushAll, throwNow } from '../../kernel/test/support/ops.ts';
import { assertFailure, assertOk } from '../../kernel/test/support/outcomes.ts';
import { thenableOf } from '../../kernel/test/support/thenable.ts';
import { Host, WithDefaults, recorder, validator, withoutPrototype } from './support/config.ts';

const DEFAULT_PORT = 3001;

const Database = object({
  database: object({ host: string(), port: number() }, 'the database needs a host and a port'),
  items: array(object({ name: string() }, 'an item needs a name')),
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
});
