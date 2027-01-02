import { describe, expect, it, rs } from '@rstest/core';
import { run } from '@better-effect/core';
import { ConfigError, config } from '../src/index.ts';
import type { ConfigRecord, SourceFunction } from '../src/index.ts';
import { throwNow } from '../../kernel/test/support/ops.ts';
import { assertFailure } from '../../kernel/test/support/outcomes.ts';
import { SOURCE_FAILED, recorder, withoutPrototype } from './support/config.ts';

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

describe('config', () => {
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
