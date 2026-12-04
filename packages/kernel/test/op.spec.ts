/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
import { describe, expect, it } from '@rstest/core';
import { err, ok } from '../src/result.ts';
import type { Result } from '../src/result.ts';
import type { Clock, Op, RunContext } from '../src/types.ts';
import { op } from '../src/op.ts';
import { NamedError } from '../src/named-error.ts';
import { deferred } from './support/deferred.ts';
import { abortListenerCount } from './support/listeners.ts';
import { manualClock } from './support/manual-clock.ts';
import { settledPlain, untilAborted } from './support/ops.ts';

class NotFound extends NamedError('NotFound')<{ id: string }> {}
class ConfigError extends NamedError('ConfigError')<{
  path: string;
  message: string;
}> {}
class PatchRejected extends NamedError('PatchRejected')<{ file: string }> {}
class MigrationFailed extends NamedError('MigrationFailed')<{
  file?: string;
  cause: unknown;
}> {}

/** Throws any value untouched (an Error is not required for the defect path). */
function throwValue(value: unknown): never {
  throw value;
}

/** Local stand-in for settle: classifies the ending of a raw op call. */
async function settle<A, E, R>(
  target: Op<A, E, R>,
  deps: R,
  ctx?: RunContext,
): Promise<Result<A, E>> {
  try {
    const result = await target(deps, ctx);
    return result;
  } catch (thrown) {
    const signal = ctx?.signal;
    if (signal?.aborted === true && Object.is(thrown, signal.reason)) {
      return { kind: 'aborted', reason: thrown };
    }
    return { kind: 'defect', defect: thrown };
  }
}

/** Lets pending continuations run. */
function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/** Tracks whether a promise has settled, without awaiting it. */
function track(promise: Promise<unknown>): { readonly settled: () => boolean } {
  let done = false;
  const finish = (): void => {
    done = true;
  };
  promise.then(finish, finish);
  return { settled: () => done };
}

const NONE = {};

describe('core/op', () => {
  // ---------------------------------------------------------------- laziness and repeatability

  it('[B-Effect-coreconc02-01] building an op and calling a factory runs nothing', () => {
    let counter = 0;
    const factory = (x: number) =>
      op('factory')(async () => {
        counter += 1;
        return Promise.resolve(x);
      });
    const built = factory(1);
    expect(counter).toBe(0);
    const wrapped: Op<number, never, object> = async (deps, ctx) => {
      const result = await built(deps, ctx);
      return result.kind === 'ok' ? ok(result.value + 1) : result;
    };
    expect(typeof wrapped).toBe('function');
    expect(counter).toBe(0);
  });

  it('[B-Effect-coreconc02-01] each run executes the body once with fresh state', async () => {
    let executions = 0;
    const counting = op('counting')(async () => {
      executions += 1;
      let n = 0;
      n += 1;
      return Promise.resolve(n);
    });
    expect(await counting(NONE)).toEqual(ok(1));
    expect(await counting(NONE)).toEqual(ok(1));
    expect(executions).toBe(2);
  });

  it('[B-Effect-coreconc02-01] sub-ops run in await order, mixing resolved and truly async ones', async () => {
    const log: string[] = [];
    const gate = deferred<undefined>();
    const a = op('a')(async () => {
      log.push('a');
      return Promise.resolve(1);
    });
    const b = op('b')(async () => {
      log.push('b');
      await gate.promise;
      return 2;
    });
    const main = op('main')(async ({ use }) => (await use(a)) + (await use(b)));
    const running = main(NONE);
    await flush();
    expect(log).toEqual(['a', 'b']);
    gate.resolve(undefined);
    expect(await running).toEqual(ok(3));
    expect(log).toEqual(['a', 'b']);
  });

  it('[B-Effect-coreconc02-01] an op stored as a method reads this', async () => {
    const addFive = op('addFive')(async () => Promise.resolve(5));
    const holder = {
      value: 10,
      build() {
        return op('op-626')(async (ctx) => (await ctx.use(addFive)) + this.value);
      },
    };
    expect(await holder.build()(NONE)).toEqual(ok(15));
  });

  it('[B-Effect-coreconc02-01] a loop of one hundred awaited sub-ops', async () => {
    const sub = (i: number) => op('sub')(async () => Promise.resolve(i));
    const total = op('total')(async ({ use }) => {
      let sum = 0;
      for (let i = 0; i < 100; i += 1) {
        sum += await use(sub(i));
      }
      return sum;
    });
    expect(await total(NONE)).toEqual(ok(4950));
  });

  it('[B-Effect-coreconc02-01] construction has no side effects even when the body starts synchronously', async () => {
    const log: string[] = [];
    const factory = () =>
      op('factory')(async () => {
        log.push('ran');
        await Promise.resolve();
        return 0;
      });
    const built = factory();
    expect(log).toEqual([]);
    await built(NONE);
    expect(log).toEqual(['ran']);
  });

  it('[B-Effect-coreconc02-01] the call returns a promise and never throws synchronously', async () => {
    const boom = new Error('before first await');
    const throwing = op('throwing')((): Promise<number> => throwValue(boom));
    const pending = throwing(NONE);
    expect(pending).toBeInstanceOf(Promise);
    await expect(pending).rejects.toBe(boom);
  });

  // ---------------------------------------------------------------- results of a body

  it('[B-Effect-coreconc01-14] use yields the value of the sub-op', async () => {
    const sub = op('sub')(async () => Promise.resolve(1));
    const main = op('main')(async ({ use }) => use(sub));
    const result = await main(NONE);
    expect(result).toEqual(ok(1));
  });

  it("[B-Effect-coreconc01-14] use hands over this run's deps and context", async () => {
    const deps = { tag: 'd' };
    const clock = manualClock();
    const random = (): number => 0.5;
    let seenDeps: object | undefined;
    const sub = async (
      received: { tag: string },
      ctx?: RunContext,
    ): Promise<Result<readonly [string, boolean, boolean], never>> => {
      seenDeps = received;
      return Promise.resolve(
        ok([received.tag, ctx?.clock === clock, ctx?.random === random] as const),
      );
    };
    const main = op<{ deps: { tag: string } }>('main')(async ({ use }) => use(sub));
    const result = await main(deps, { clock, random });
    expect(result).toEqual(ok(['d', true, true]));
    expect(Object.is(seenDeps, deps)).toBe(true);
  });

  it("[B-Effect-coreconc01-14] the body's return value becomes the ok result", async () => {
    const value = { n: 1 };
    const main = op('main')(async () => Promise.resolve(value));
    const result = await main(NONE);
    expect(result).toEqual({ kind: 'ok', value: { n: 1 } });
    expect(result.kind === 'ok' && result.value).toBe(value);
  });

  it('[B-Effect-coreconc01-11] a failed Result is converted to a typed failure inside a body', async () => {
    const r = ((): Result<number, NotFound> => err(new NotFound({ id: '1' })))();
    const main = op<{ errors: NotFound }>('main')(async ({ fail }) => {
      if (r.kind === 'failure') return Promise.resolve(fail(r.error));
      if (r.kind !== 'ok') throw new Error(`unexpected ${r.kind}`);
      return r.value;
    });
    const result = await main(NONE);
    expect(result.kind === 'ok').toBe(false);
    expect(result.kind === 'failure' && result.error).toBe(r.kind === 'failure' && r.error);
    expect(Object.keys(result).sort()).toEqual(['error', 'kind']);
  });

  it('[B-Effect-coreconc01-11] a successful Result is read as a value', async () => {
    const r = ((): Result<number, NotFound> => ok(7))();
    const main = op<{ errors: NotFound }>('main')(async ({ fail }) => {
      if (r.kind === 'failure') return Promise.resolve(fail(r.error));
      if (r.kind !== 'ok') throw new Error(`unexpected ${r.kind}`);
      return r.value;
    });
    expect(await main(NONE)).toEqual({ kind: 'ok', value: 7 });
  });

  it('[B-Effect-coreconc02-02] fail after an earlier success reports the failure and stops the body', async () => {
    const log: string[] = [];
    const first = op('first')(async () => Promise.resolve(1));
    const error = new NotFound({ id: 'x' });
    const main = op<{ errors: NotFound }>('main')(async ({ use, fail }) => {
      const value = await use(first);
      if (value === 1) return fail(error);
      log.push('after fail');
      return value;
    });
    const outcome = await settle(main, NONE);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error).toBe(error);
    expect(log).toEqual([]);
  });

  it('[B-Effect-coreconc02-02] a plain Error thrown before the first await is a defect', async () => {
    const boom = new Error('sync');
    const main = op('main')((): Promise<number> => throwValue(boom));
    let pending: Promise<unknown> | undefined;
    expect(() => {
      pending = main(NONE);
    }).not.toThrow();
    await expect(pending).rejects.toBe(boom);
    expect(await settle(main, NONE)).toEqual({ kind: 'defect', defect: boom });
    const outcome = await settle(main, NONE);
    expect(outcome.kind === 'defect' && outcome.defect).toBe(boom);
  });

  it('[B-Effect-coreconc01-01] a non-Error value thrown synchronously is passed through untouched', async () => {
    const reports: unknown[] = [];
    const onReport = (reason: unknown): void => {
      reports.push(reason);
    };
    process.on('unhandledRejection', onReport);
    process.on('uncaughtException', onReport);
    try {
      const thrown = { message: 'boom' };
      const main = op('main')((): Promise<number> => throwValue(thrown));
      const outcome = await settle(main, NONE);
      expect(outcome.kind).toBe('defect');
      expect(outcome.kind === 'defect' && Object.is(outcome.defect, thrown)).toBe(true);
      await flush();
      await flush();
      expect(reports).toEqual([]);
    } finally {
      process.off('unhandledRejection', onReport);
      process.off('uncaughtException', onReport);
    }
  });

  it('[B-Effect-coreconc01-01] a throw after an await is a defect as well', async () => {
    const sub = op('sub')(async () => Promise.resolve(1));
    const main = op('main')(async ({ use }) => {
      await use(sub);
      return throwValue('late');
    });
    expect(await settle(main, NONE)).toEqual({
      kind: 'defect',
      defect: 'late',
    });
  });

  const thrownValues: readonly (readonly [string, () => unknown])[] = [
    ['undefined', () => undefined],
    ['null', () => null],
    ['0', () => 0],
    ['a NamedError failure instance', () => new NotFound({ id: 't' })],
    ['a frozen plain object', () => Object.freeze({ frozen: true })],
  ];
  for (const [label, make] of thrownValues) {
    it(`[B-Effect-coreconc01-01] any thrown value is kept as it is (${label})`, async () => {
      const value = make();
      const main = op('main')((): Promise<number> => throwValue(value));
      await expect(main(NONE)).rejects.toBe(value);
    });
  }

  it('[B-Effect-coreconc01-75] finally runs when the body fails', async () => {
    const log: string[] = [];
    const error = new NotFound({ id: '1' });
    const main = op<{ errors: NotFound }>('main')(async ({ fail }) => {
      try {
        await Promise.resolve();
        return fail(error);
      } finally {
        log.push('cleanup');
      }
    });
    const outcome = await settle(main, NONE);
    expect(log).toEqual(['cleanup']);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error).toBe(error);
  });

  it('[B-Effect-coreconc01-75] a typed failure of a sub-op stops the enclosing body at that await', async () => {
    const log: string[] = [];
    const error = new NotFound({ id: '2' });
    const sub: Op<number, NotFound, object> = async () => Promise.resolve(err(error));
    const main = op<{ errors: NotFound }>('main')(async ({ use }) => {
      try {
        await use(sub);
        log.push('after');
        return 0;
      } finally {
        log.push('cleanup');
      }
    });
    const result = await main(NONE);
    expect(result).toEqual({ kind: 'failure', error });
    expect(result.kind === 'failure' && result.error).toBe(error);
    expect(log).toEqual(['cleanup']);
  });

  const anyFailures: readonly (readonly [string, unknown])[] = [
    ['text', 'text'],
    ['undefined', undefined],
    ['zero', 0],
    ['an object', { reason: 'obj' }],
  ];
  for (const [label, value] of anyFailures) {
    it(`[B-Effect-coreconc02-02] any value can be the failure (${label})`, async () => {
      const main = op<{ errors: unknown }>('main')(async ({ fail }) =>
        Promise.resolve(fail(value)),
      );
      const result = await main(NONE);
      expect(result.kind === 'ok').toBe(false);
      expect(result.kind === 'failure' && Object.is(result.error, value)).toBe(true);
    });
  }

  // ---------------------------------------------------------------- sequencing recipes (no config module)

  it('[B-Config-coreother01-10] the second stage is chosen from the first value and fails with its own error', async () => {
    const stageOne = op('stageOne')(async () => Promise.resolve('db'));
    const stageTwo = (name: string) =>
      op<{ errors: ConfigError }>('stageTwo')(async ({ fail }) =>
        Promise.resolve(fail(new ConfigError({ path: `${name}.url`, message: 'missing' }))),
      );
    const main = op<{ errors: ConfigError }>('main')(async ({ use }) =>
      use(stageTwo(await use(stageOne))),
    );
    const outcome = await settle(main, NONE);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.path).toBe('db.url');
    expect(outcome.kind === 'failure' && outcome.error.message).toBe('missing');
  });

  it('[B-Config-coreother01-10] a failing first stage hides the second', async () => {
    let secondStarted = false;
    const first = op<{ errors: ConfigError }>('first')(async ({ fail }) =>
      Promise.resolve(fail(new ConfigError({ path: 'a', message: 'bad' }))),
    );
    const second = op('second')(async () => {
      secondStarted = true;
      return Promise.resolve(1);
    });
    const main = op<{ errors: ConfigError }>('main')(async ({ use }) => {
      await use(first);
      return use(second);
    });
    const outcome = await settle(main, NONE);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.path).toBe('a');
    expect(secondStarted).toBe(false);
  });

  it('[B-Config-coreother01-10] a first success never hides a later failure', async () => {
    const first = op('first')(async () => Promise.resolve('ok'));
    const second = op<{ errors: ConfigError }>('second')(async ({ fail }) =>
      Promise.resolve(fail(new ConfigError({ path: 'b', message: 'later' }))),
    );
    const main = op<{ errors: ConfigError }>('main')(async ({ use }) => {
      await use(first);
      return use(second);
    });
    const outcome = await settle(main, NONE);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.path).toBe('b');
    expect(outcome.kind).not.toBe('ok');
  });

  it('[B-Config-coreother01-11] a passing extra check returns the transformed value', async () => {
    const load = op('load')(async () => Promise.resolve(5));
    const check = (value: number) => op('check')(async () => Promise.resolve(value * 2));
    const main = op('main')(async ({ use }) => use(check(await use(load))));
    expect(await main(NONE)).toEqual(ok(10));
  });

  it('[B-Config-coreother01-11] a failing extra check carries its own message', async () => {
    const load = op('load')(async () => Promise.resolve(5));
    const checked: number[] = [];
    const check = (value: number) =>
      op<{ errors: ConfigError }>('check')(async ({ fail }) => {
        checked.push(value);
        return Promise.resolve(
          fail(new ConfigError({ path: 'port', message: 'port out of range' })),
        );
      });
    const main = op<{ errors: ConfigError }>('main')(async ({ use }) =>
      use(check(await use(load))),
    );
    const outcome = await settle(main, NONE);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.message).toBe('port out of range');
    expect(checked).toEqual([5]);
  });

  const sources: readonly (readonly [string, unknown])[] = [
    ['{}', {}],
    ['{ p: "fine" }', { p: 'fine' }],
    ['undefined', undefined],
  ];
  for (const [label, source] of sources) {
    it(`[B-Config-coreother01-12] a loader that always fails does so whatever its input (${label})`, async () => {
      const received: unknown[] = [];
      const loader = (given: unknown) =>
        op<{ errors: ConfigError }>('loader')(async ({ fail }) => {
          received.push(given);
          return Promise.resolve(fail(new ConfigError({ path: 'p', message: 'nope' })));
        });
      const outcome = await settle(loader(source), NONE);
      expect(outcome.kind).toBe('failure');
      expect(outcome.kind === 'failure' && outcome.error.message).toBe('nope');
    });
  }

  // ---------------------------------------------------------------- app-defined failures

  interface EditLine {
    readonly context: string;
    readonly replacement?: string;
  }
  const patch = (file: string, input: string, script: readonly EditLine[]) =>
    op<{ errors: PatchRejected }>('patch')(async ({ fail }) => {
      const lines = input.split('\n');
      if (lines.length !== script.length) return Promise.resolve(fail(new PatchRejected({ file })));
      const output: string[] = [];
      for (const [index, line] of lines.entries()) {
        const edit = script[index];
        if (edit === undefined || edit.context !== line) {
          return Promise.resolve(fail(new PatchRejected({ file })));
        }
        output.push(edit.replacement ?? line);
      }
      return output.join('\n');
    });

  it('[B-TextDiff-coreother04-01] a patch that does not match ends as a typed failure', async () => {
    const outcome = await settle(patch('a.txt', 'y', [{ context: 'x' }]), NONE);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.name).toBe('PatchRejected');
    expect(outcome.kind === 'failure' && outcome.error.file).toBe('a.txt');
    expect(outcome.kind).not.toBe('defect');
  });

  it('[B-TextDiff-coreother04-01] a patch that matches ends ok with the patched text', async () => {
    const script: readonly EditLine[] = [{ context: 'one' }, { context: 'two', replacement: '2' }];
    expect(await patch('a.txt', 'one\ntwo', script)(NONE)).toEqual(ok('one\n2'));
  });

  it('[B-TextDiff-coreother04-01] a wrong-length input is also rejected as a typed failure', async () => {
    const script: readonly EditLine[] = [{ context: 'a' }, { context: 'b' }, { context: 'c' }];
    const outcome = await settle(patch('a.txt', 'a\nb', script), NONE);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.name).toBe('PatchRejected');
  });

  const migrate = (files: readonly string[], importer: (url: string) => Promise<void>) =>
    op<{ errors: MigrationFailed }>('op-988')(async ({ fail }) => {
      const applied: string[] = [];
      for (const file of files) {
        try {
          if (file === '') throw new TypeError('empty path');
          await importer(`file:///migrations/${file}.js`);
          applied.push(file);
        } catch (cause) {
          return fail(
            file === '' ? new MigrationFailed({ cause }) : new MigrationFailed({ file, cause }),
          );
        }
      }
      return applied;
    });

  it('[B-Migrator-coreother03-01] a failing migration file import is a typed failure, not a defect', async () => {
    const importError = new Error('cannot import');
    const importer = (): Promise<void> => Promise.reject(importError);
    const outcome = await settle(migrate(['001-init'], importer), NONE);
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.name).toBe('MigrationFailed');
    expect(outcome.kind === 'failure' && outcome.error.file).toBe('001-init');
    expect(outcome.kind === 'failure' && outcome.error.cause).toBe(importError);
  });

  it('[B-Migrator-coreother03-01] a path that cannot become a module URL fails without a name', async () => {
    const outcome = await settle(
      migrate([''], () => Promise.resolve()),
      NONE,
    );
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && outcome.error.name).toBe('MigrationFailed');
    expect(outcome.kind === 'failure' && outcome.error.file).toBeUndefined();
  });

  it('[B-Migrator-coreother03-01] a clean migration ends ok with the applied names', async () => {
    const result = await migrate(['001-init', '002-users'], () => Promise.resolve())(NONE);
    expect(result).toEqual(ok(['001-init', '002-users']));
  });

  // ---------------------------------------------------------------- deps

  interface Logger {
    readonly name: string;
  }
  const fallbackLog: Logger = { name: 'fallback' };
  const readLog = () =>
    op<{ deps: { log?: Logger | undefined } }>('readLog')(async ({ deps }) =>
      Promise.resolve((deps.log ?? fallbackLog).name),
    );

  it('[B-Context-coreother02-03] an optional dep given as undefined is absent', async () => {
    expect(await readLog()({ log: undefined })).toEqual(ok('fallback'));
    expect(await readLog()({})).toEqual(ok('fallback'));
  });

  it('[B-Context-coreother02-03] an optional dep that is present is used', async () => {
    expect(await readLog()({ log: { name: 'custom' } })).toEqual(ok('custom'));
  });

  it('[B-Context-coreother02-03] a required dep that is undefined at run time is a defect where it is first used', async () => {
    interface Db {
      query(text: string): string;
    }
    const querying = op<{ deps: { db: Db } }>('querying')(async ({ deps }) =>
      Promise.resolve(deps.db.query('q')),
    );
    const idle = op<{ deps: { db: Db } }>('idle')(async () => Promise.resolve('idle'));
    const broken = { db: undefined } as unknown as { db: Db };
    const outcome = await settle(querying, broken);
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && outcome.defect).toBeInstanceOf(TypeError);
    expect(await idle(broken)).toEqual(ok('idle'));
  });

  it('[B-Effect-coreconc02-01] deps are passed by reference, never copied or frozen', async () => {
    const deps = { n: 1 };
    const main = op<{ deps: { n: number } }>('main')(async (ctx) => Promise.resolve(ctx.deps));
    const result = await main(deps);
    expect(result.kind === 'ok' && result.value).toBe(deps);
    expect(Object.isFrozen(deps)).toBe(false);
  });

  // ---------------------------------------------------------------- default and overridden context

  it('[B-Clock-coreconc01-01] the default now follows wall time', async () => {
    const main = op('main')(async (ctx) => Promise.resolve(ctx.now()));
    const before = Date.now();
    const result = await main(NONE);
    const after = Date.now();
    expect(result.kind === 'ok').toBe(true);
    const value = result.kind === 'ok' ? result.value : Number.NaN;
    expect(value).toBeGreaterThanOrEqual(before);
    expect(value).toBeLessThanOrEqual(after);
  });

  it('[B-Clock-coreconc01-01] now follows wall-clock jumps in both directions', async () => {
    const clock = manualClock(0);
    const gates = [deferred<undefined>(), deferred<undefined>(), deferred<undefined>()];
    const main = op('main')(async (ctx) => {
      const readings: number[] = [];
      for (const gate of gates) {
        await gate.promise;
        readings.push(ctx.now());
      }
      return readings;
    });
    const running = main(NONE, { clock });
    const jumps = [5000, 9000, 1000];
    for (const [index, wall] of jumps.entries()) {
      clock.setWall(wall);
      gates[index]?.resolve(undefined);
      await flush();
    }
    const result = await running;
    expect(result).toEqual(ok([5000, 9000, 1000]));
    const last = result.kind === 'ok' ? (result.value[2] ?? 0) : 0;
    expect(BigInt(last) * 1_000_000n).toBe(1_000_000_000n);
  });

  it('[B-Clock-coreconc01-02] the default clock has a monotonic reading that never decreases', async () => {
    const probe = async (
      _deps: object,
      ctx?: RunContext,
    ): Promise<Result<Clock | undefined, never>> => Promise.resolve(ok(ctx?.clock));
    const main = op('main')(async ({ use }) => use(probe));
    const result = await main(NONE);
    const clock = result.kind === 'ok' ? result.value : undefined;
    expect(typeof clock?.monotonic).toBe('function');
    let previous = clock?.monotonic?.() ?? Number.NaN;
    for (let i = 0; i < 1000; i += 1) {
      const reading = clock?.monotonic?.() ?? Number.NaN;
      expect(reading).toBeGreaterThanOrEqual(previous);
      previous = reading;
    }
  });

  it('[B-Clock-coreconc01-02] the manual clock moves wall time and monotonic time apart', async () => {
    const clock = manualClock(1000);
    const main = op<{ deps: { clock: ReturnType<typeof manualClock> } }>('main')(async ({
      deps,
    }) => {
      deps.clock.setWall(0);
      const afterSet = deps.clock.monotonic();
      await deps.clock.advance(100);
      return [afterSet, deps.clock.monotonic(), deps.clock.now()];
    });
    expect(await main({ clock })).toEqual(ok([0, 100, 100]));
  });

  it('[B-Effect-coreconc01-44] elapsed time is measured with the monotonic reading, not with now differences', async () => {
    const clock = manualClock(5000);
    let wallDifference = Number.NaN;
    const main = op<{ deps: { clock: ReturnType<typeof manualClock> } }>('main')(async ({
      deps,
    }) => {
      const m0 = deps.clock.monotonic();
      const n0 = deps.clock.now();
      await deps.clock.advance(100);
      deps.clock.setWall(0);
      const m1 = deps.clock.monotonic();
      wallDifference = deps.clock.now() - n0;
      return m1 - m0;
    });
    expect(await main({ clock })).toEqual(ok(100));
    expect(wallDifference).toBeLessThan(0);
  });

  it('[S-core-02] the default context has a never-aborting signal', async () => {
    const main = op('main')(async ({ signal }) =>
      Promise.resolve([signal.aborted, signal instanceof AbortSignal, signal] as const),
    );
    const first = await main(NONE);
    const second = await main(NONE);
    expect(first.kind === 'ok' && [first.value[0], first.value[1]]).toEqual([false, true]);
    expect(
      first.kind === 'ok' && second.kind === 'ok' && Object.is(first.value[2], second.value[2]),
    ).toBe(true);
  });

  it('[S-core-31] default random is Math.random in [0, 1)', async () => {
    const main = op('main')(async (ctx) => Promise.resolve(ctx.random()));
    const real = Math.random;
    Math.random = () => 0.25;
    try {
      expect(await main(NONE)).toEqual(ok(0.25));
    } finally {
      Math.random = real;
    }
    for (let i = 0; i < 200; i += 1) {
      const result = await main(NONE);
      const value = result.kind === 'ok' ? result.value : Number.NaN;
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('[S-core-31] an overriding random source drives every draw', async () => {
    const values = [0.1, 0.9, 0.5];
    let cursor = 0;
    const source = (): number => {
      const value = values[cursor % values.length] ?? Number.NaN;
      cursor += 1;
      return value;
    };
    const sub = async (
      _deps: object,
      ctx?: RunContext,
    ): Promise<Result<readonly [number, boolean], never>> =>
      Promise.resolve(ok([ctx?.random?.() ?? Number.NaN, ctx?.random === source] as const));
    const main = op('main')(async (ctx) => {
      const draws = [ctx.random(), ctx.random()];
      const [third, sameSource] = await ctx.use(sub);
      return [...draws, third, sameSource] as const;
    });
    expect(await main(NONE, { random: source })).toEqual(ok([0.1, 0.9, 0.5, true]));
  });

  it('[S-core-30] an overriding clock drives now and sleep', async () => {
    const clock = manualClock(1000);
    const main = op('main')(async (ctx) => {
      await ctx.sleep(50);
      return ctx.now();
    });
    const running = main(NONE, { clock });
    const state = track(running);
    await flush();
    expect(state.settled()).toBe(false);
    await clock.advance(50);
    expect(await running).toEqual(ok(1050));
  });

  it('[S-core-02] unknown context fields reach sub-ops unchanged', async () => {
    const span = { id: 'span-1' };
    const extra: object = { tracer: span };
    const ctx: RunContext = extra;
    let seen: unknown;
    const inner = async (_deps: object, received?: RunContext): Promise<Result<number, never>> => {
      seen = received === undefined ? undefined : Reflect.get(received, 'tracer');
      return Promise.resolve(ok(1));
    };
    const outer = op('outer')(async ({ use }) => use(inner));
    expect(await outer(NONE, ctx)).toEqual(ok(1));
    expect(Object.is(seen, span)).toBe(true);
  });

  // ---------------------------------------------------------------- invalid and exceptional paths

  it('[B-Effect-coreconc02-01] use checks the signal first', async () => {
    const reason = { why: 'R' };
    const controller = new AbortController();
    const gate = deferred<undefined>();
    let calls = 0;
    const sub = op('sub')(async () => {
      calls += 1;
      return Promise.resolve(1);
    });
    const main = op('main')(async ({ use }) => {
      await gate.promise;
      return use(sub);
    });
    const running = main(NONE, { signal: controller.signal });
    const outcome = settle(main, NONE, { signal: controller.signal });
    controller.abort(reason);
    gate.resolve(undefined);
    await expect(running).rejects.toBe(reason);
    expect((await outcome).kind).toBe('aborted');
    expect(calls).toBe(0);
  });

  it('[S-core-08] sleep after abort rejects at once with the reason', async () => {
    const reason = { why: 'R' };
    const controller = new AbortController();
    const clock = manualClock();
    const gate = deferred<undefined>();
    const main = op('main')(async (ctx) => {
      await gate.promise;
      await ctx.sleep(1000);
      return 1;
    });
    const running = main(NONE, { signal: controller.signal, clock });
    controller.abort(reason);
    gate.resolve(undefined);
    await expect(running).rejects.toBe(reason);
    expect(clock.pending()).toBe(0);
  });

  it('[B-TestClock-coreconc05-06] cleanup can still wait on the clock after an abort', async () => {
    const log: string[] = [];
    const reason = 'halt';
    const controller = new AbortController();
    const clock = manualClock();
    const main = op('main')(async (ctx) => {
      try {
        await ctx.sleep(1_000_000);
        return 1;
      } finally {
        log.push('cleanup started');
        await ctx.sleep(1000, { signal: null });
        log.push('cleanup finished');
      }
    });
    const ctx: RunContext = { signal: controller.signal, clock };
    const running = settle(main, NONE, ctx);
    const state = track(running);
    await flush();
    controller.abort(reason);
    await flush();
    expect(log).toEqual(['cleanup started']);
    expect(state.settled()).toBe(false);
    await clock.advance(1000);
    expect(log).toEqual(['cleanup started', 'cleanup finished']);
    expect(await running).toEqual({ kind: 'aborted', reason });
  });

  it('[B-TestClock-coreconc05-06] a plain sleep in cleanup rejects at once after the abort', async () => {
    const log: string[] = [];
    const reason = 'halt';
    const controller = new AbortController();
    const clock = manualClock();
    const main = op('main')(async (ctx) => {
      try {
        await ctx.sleep(1_000_000);
        return 1;
      } finally {
        log.push('cleanup started');
        await ctx.sleep(1000);
        log.push('cleanup finished');
      }
    });
    const running = settle(main, NONE, { signal: controller.signal, clock });
    await flush();
    controller.abort(reason);
    expect(await running).toEqual({ kind: 'aborted', reason });
    expect(log).toEqual(['cleanup started']);
    expect(clock.pending()).toBe(0);
  });

  it('[B-Effect-coreconc02-10] a body that aborts itself and returns without waiting keeps its value', async () => {
    const controller = new AbortController();
    const main = op('main')(async () => {
      controller.abort();
      return Promise.resolve(42);
    });
    expect(await settle(main, NONE, { signal: controller.signal })).toEqual({
      kind: 'ok',
      value: 42,
    });
  });

  it('[B-Effect-coreconc02-10] an abort-aware step after the abort ends the run as aborted', async () => {
    const log: string[] = [];
    const controller = new AbortController();
    const clock = manualClock();
    const main = op('main')(async (ctx) => {
      controller.abort('stop');
      await ctx.sleep(10);
      log.push('after sleep');
      return 1;
    });
    const outcome = await settle(main, NONE, {
      signal: controller.signal,
      clock,
    });
    expect(outcome).toEqual({ kind: 'aborted', reason: 'stop' });
    expect(log).toEqual([]);
  });

  // ---------------------------------------------------------------- phase 3: cooperative abort, the op never ends before its body

  /** Opens a gate in a finally block so a failing assertion never leaves a body hanging. */
  async function withGate(
    body: (gate: ReturnType<typeof deferred<undefined>>) => Promise<void>,
  ): Promise<void> {
    const gate = deferred<undefined>();
    try {
      await body(gate);
    } finally {
      gate.resolve(undefined);
    }
  }

  const TURNS = 10;
  async function turns(): Promise<void> {
    for (let i = 0; i < TURNS; i += 1) {
      await flush();
    }
  }

  it('[new] a body awaiting a promise that ignores the signal keeps the op pending after the abort', async () => {
    await withGate(async (gate) => {
      let finished = false;
      const main = op('main')(async () => {
        await gate.promise;
        finished = true;
        return 'released';
      });
      const controller = new AbortController();
      const running = main(NONE, { signal: controller.signal });
      const state = track(running);
      await flush();
      controller.abort('stop');
      await turns();
      expect(state.settled()).toBe(false);
      expect(finished).toBe(false);
      gate.resolve(undefined);
      expect(await running).toEqual(ok('released'));
    });
  }, 5000);

  it('[new] the same body released with a rejection ends as a defect with the abort reason kept', async () => {
    await withGate(async (gate) => {
      const d = new Error('late failure');
      const callController = new AbortController();
      const settleController = new AbortController();
      const rejecting = op('rejecting')(async () => {
        await gate.promise;
        throw d;
      });
      const calling = rejecting(NONE, { signal: callController.signal });
      calling.catch(() => undefined);
      const settling = settledPlain(rejecting, {
        signal: settleController.signal,
      });
      await flush();
      callController.abort('stop');
      settleController.abort('stop');
      gate.reject(d);
      await expect(calling).rejects.toBe(d);
      expect(await settling).toEqual({
        kind: 'defect',
        defect: d,
        errors: ['stop'],
      });
    });
  }, 5000);

  it('[new] settle of an ignoring body stays pending and then reports the body ending', async () => {
    await withGate(async (gate) => {
      const main = op('main')(async () => {
        await gate.promise;
        return 'released';
      });
      const controller = new AbortController();
      const settling = settledPlain(main, { signal: controller.signal });
      const state = track(settling);
      await flush();
      controller.abort('stop');
      await turns();
      expect(state.settled()).toBe(false);
      gate.resolve(undefined);
      const outcome = await settling;
      expect(outcome).toEqual({ kind: 'ok', value: 'released' });
      expect(outcome.kind).not.toBe('aborted');
    });
  }, 5000);

  it('[new] the op ends only after the cleanup of its body, even when that cleanup ignores the signal', async () => {
    await withGate(async (gate) => {
      const log: string[] = [];
      const main = op('main')(async (ctx) => {
        try {
          await untilAborted(ctx.signal);
        } finally {
          log.push('cleanup started');
          await gate.promise;
          log.push('cleanup done');
        }
      });
      const controller = new AbortController();
      const settling = settledPlain(main, { signal: controller.signal });
      const state = track(settling);
      await flush();
      controller.abort('halt');
      await turns();
      expect(log).toEqual(['cleanup started']);
      expect(state.settled()).toBe(false);
      gate.resolve(undefined);
      const outcome = await settling;
      expect(log).toEqual(['cleanup started', 'cleanup done']);
      expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
    });
  }, 5000);

  it('[new] after an ignored abort, the next abort-aware step still rejects with the reason', async () => {
    await withGate(async (gate) => {
      let subCalls = 0;
      let seen: unknown;
      const sub = op('sub')(async () => {
        subCalls += 1;
        return Promise.resolve(1);
      });
      const main = op('main')(async (ctx) => {
        await gate.promise;
        try {
          return await ctx.use(sub);
        } catch (thrown) {
          seen = thrown;
          throw thrown;
        }
      });
      const controller = new AbortController();
      const settling = settledPlain(main, { signal: controller.signal });
      await flush();
      controller.abort('stop');
      gate.resolve(undefined);
      expect(await settling).toEqual({ kind: 'aborted', reason: 'stop' });
      expect(seen).toBe('stop');
      expect(subCalls).toBe(0);
    });
  }, 5000);

  it('[new] a body that fails with a typed failure after the abort ends as that failure with the reason in errors', async () => {
    await withGate(async (gate) => {
      const e = new NotFound({ id: '1' });
      const main = op<{ errors: NotFound }>('main')(async (ctx) => {
        await gate.promise;
        return ctx.fail(e);
      });
      const controller = new AbortController();
      const settling = settledPlain(main, { signal: controller.signal });
      await flush();
      controller.abort('halt');
      await flush();
      gate.resolve(undefined);
      const outcome = await settling;
      expect(outcome).toEqual({ kind: 'failure', error: e, errors: ['halt'] });
      expect(outcome.kind === 'failure' && outcome.error === e).toBe(true);
    });
  }, 5000);

  it("[new] sleep hands the clock an options object with the run's signal", async () => {
    const calls: { ms: number; options: unknown }[] = [];
    const clock: Clock = {
      now: () => 0,
      sleep(ms, options) {
        calls.push({ ms, options });
        return Promise.resolve();
      },
    };
    const controller = new AbortController();
    const main = op('main')(async (ctx) => {
      await ctx.sleep(75);
      return 1;
    });
    expect(await main(NONE, { clock, signal: controller.signal })).toEqual(ok(1));
    expect(calls).toHaveLength(1);
    expect(calls[0]?.ms).toBe(75);
    const options = calls[0]?.options;
    expect(typeof options).toBe('object');
    expect(options !== null && typeof options === 'object' && 'signal' in options).toBe(true);
    expect((options as { signal: unknown }).signal).toBe(controller.signal);
  });

  it('[new] the op schedules no timer of its own on abort and leaves no listener behind', async () => {
    const timeouts = (): number =>
      process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
    const realSetTimeout = globalThis.setTimeout;
    let aborted = false;
    let timersAfterAbort = 0;
    globalThis.setTimeout = ((...args: Parameters<typeof setTimeout>) => {
      if (aborted) timersAfterAbort += 1;
      return realSetTimeout(...args);
    }) as typeof setTimeout;
    try {
      const before = timeouts();
      const controller = new AbortController();
      const main = op('main')(async (ctx) => untilAborted(ctx.signal));
      const settling = settledPlain(main, { signal: controller.signal });
      await flush();
      aborted = true;
      controller.abort('halt');
      expect(await settling).toEqual({ kind: 'aborted', reason: 'halt' });
      expect(timersAfterAbort).toBe(0);
      expect(timeouts()).toBe(before);
      expect(abortListenerCount(controller.signal)).toBe(0);
    } finally {
      globalThis.setTimeout = realSetTimeout;
    }
  }, 5000);

  it('[new] an op whose body never touches its signal pays no abort bookkeeping', async () => {
    const controller = new AbortController();
    const main = op('main')(async () => Promise.resolve(5));
    expect(await main(NONE, { signal: controller.signal })).toEqual(ok(5));
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  it('[S-core-09] ten thousand sequential waits leave no abort listeners', async () => {
    const warnings: unknown[] = [];
    const onWarning = (warning: unknown): void => {
      warnings.push(warning);
    };
    process.on('warning', onWarning);
    try {
      const controller = new AbortController();
      const clock = manualClock();
      const trivial = op('trivial')(async () => Promise.resolve(0));
      const main = op('main')(async (ctx) => {
        for (let i = 0; i < 10_000; i += 1) {
          await ctx.sleep(0);
          await ctx.use(trivial);
        }
        return 'done';
      });
      const running = main(NONE, { signal: controller.signal, clock });
      const state = track(running);
      while (!state.settled()) {
        await clock.advance(0);
      }
      expect(await running).toEqual(ok('done'));
      expect(abortListenerCount(controller.signal)).toBe(0);
      await flush();
      expect(warnings).toEqual([]);
    } finally {
      process.off('warning', onWarning);
    }
  }, 60_000);

  const defineCounting = (): {
    readonly count: () => number;
    readonly restore: () => void;
  } => {
    const RealError = globalThis.Error;
    let constructed = 0;
    class CountingError extends RealError {
      constructor(message?: string, options?: ErrorOptions) {
        super(message, options);
        constructed += 1;
      }
    }
    Object.defineProperty(globalThis, 'Error', {
      value: CountingError,
      configurable: true,
      writable: true,
    });
    return {
      count: () => constructed,
      restore: () => {
        Object.defineProperty(globalThis, 'Error', {
          value: RealError,
          configurable: true,
          writable: true,
        });
      },
    };
  };

  it('[B-StackCapture-coreother04-01] a successful run constructs no Error', async () => {
    const realLimit = Error.stackTraceLimit;
    const counting = defineCounting();
    try {
      for (const limit of [0, 100]) {
        Error.stackTraceLimit = limit;
        const clock = manualClock();
        const sub = op('sub')(async () => Promise.resolve(1));
        const main = op('main')(async (ctx) => {
          await ctx.sleep(5);
          return (await ctx.use(sub)) + 1;
        });
        const running = main(NONE, { clock });
        await clock.advance(5);
        expect(await running).toEqual(ok(2));
      }
      expect(counting.count()).toBe(0);
    } finally {
      counting.restore();
      Error.stackTraceLimit = realLimit;
    }
  });

  it('[B-StackCapture-coreother04-01] a stack is captured only when a failure is created', async () => {
    const counting = defineCounting();
    try {
      class Missing extends NamedError('Missing')<{ id: string }> {}
      const failing = op<{ errors: Missing }>('failing')(async ({ fail }) =>
        Promise.resolve(fail(new Missing({ id: '1' }))),
      );
      const failure = await failing(NONE);
      expect(failure.kind === 'ok').toBe(false);
      expect(counting.count()).toBe(1);
      const throwing = op('throwing')((): Promise<number> => throwValue(new Error('x')));
      const outcome = await settle(throwing, NONE);
      expect(outcome.kind).toBe('defect');
      expect(counting.count()).toBe(2);
    } finally {
      counting.restore();
    }
  });

  it("[B-Effect-coreconc02-01] user functions of the context are called with the platform's this", async () => {
    const clock = manualClock(7);
    const main = op('main')(async (ctx) => {
      const { now, sleep, random } = ctx;
      const draw = random();
      const started = now();
      await sleep(1);
      return [draw, started] as const;
    });
    const running = main(NONE, { clock, random: () => 0.75 });
    await flush();
    await clock.advance(1);
    expect(await running).toEqual(ok([0.75, 7]));
  });
});
