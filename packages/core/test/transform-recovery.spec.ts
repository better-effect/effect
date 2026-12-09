/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
import { describe, expect, it } from '@rstest/core';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { map, orElse } from '../src/transform.ts';
import { compileScratch } from '../../kernel/test/support/scratch-compile.ts';
import type { ScratchProject } from '../../kernel/test/support/scratch-compile.ts';
import type { Op } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { flush, settledPlain, spy, throwNow } from '../../kernel/test/support/ops.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import { returns, failsWith, throws } from './support/transform.ts';

const CORE_DIR = fileURLToPath(new URL('..', import.meta.url));
const REPOSITORY_DIR = join(CORE_DIR, '..', '..');
const SCRATCH_PROJECT: ScratchProject = {
  scratchRoot: join(CORE_DIR, 'node_modules'),
  typetestConfigPath: join(CORE_DIR, 'test', 'tsconfig.typetest.json'),
  baseConfigPath: join(REPOSITORY_DIR, 'tsconfig.base.json'),
  tscPath: join(REPOSITORY_DIR, 'node_modules', 'typescript', 'lib', 'tsc.js'),
};

const VALUE_HANDLER_CONSUMER = [
  "import { op, orElse } from '../../src/index.ts';",
  '',
  "const source = op<{ errors: string }>('source')(({ fail }) => fail('e1'));",
  "export const pending = orElse(source, (error: string) => 'recovered: ' + error);",
].join('\n');

const PROMISE_OF_OP_CONSUMER = [
  "import { op, orElse } from '../../src/index.ts';",
  '',
  "const source = op<{ errors: string }>('source')(({ fail }) => fail('e1'));",
  "const second = op('second')(async () => Promise.resolve('second'));",
  'export const pending = orElse(source, async () => Promise.resolve(second));',
].join('\n');

describe('core/transform', () => {
  it('[B-Effect-coreconc02-05] orElse passes a success through without calling the handler', async () => {
    const h = spy<[never], Op<number>>(() => returns(0));
    const result = await run(orElse(returns(42), h.fn), {});
    expect(result).toStrictEqual({ kind: 'ok', value: 42 });
    expect(h.calls).toHaveLength(0);
  });

  it('[new] [regression] orElse with an op handler recovers', async () => {
    const result = await run(
      orElse(failsWith('original error'), (e) => returns('recovered: ' + e)),
      {},
    );
    expect(result).toStrictEqual({ kind: 'ok', value: 'recovered: original error' });
  });

  it('[new] a plain value from an orElse handler is a compile error', () => {
    const compiled = compileScratch(SCRATCH_PROJECT, VALUE_HANDLER_CONSUMER);
    expect(compiled.status).not.toBe(0);
  });

  it('[B-Effect-coreconc02-05] orElse after a delay on the manual clock', async () => {
    const clock = manualClock();
    const h = spy<[string], Op<string>>((e) => returns('recovered: ' + e));
    const source = op<{ errors: string }>('source')(async ({ sleep, fail }) => {
      await sleep(20);
      return fail('slow');
    });
    const pending = run(orElse(source, h.fn), {}, { clock });
    await flush();
    expect(h.calls).toHaveLength(0);
    await clock.advance(20);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'recovered: slow' });
    expect(h.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc01-83] orElse handler returning an op that fails replaces the failure', async () => {
    const result = await run(
      orElse(failsWith('e1'), () => failsWith('e2')),
      {},
    );
    expect(result).toStrictEqual({ kind: 'failure', error: 'e2' });
  });

  it('[B-Effect-coreconc01-83] orElse handler returning an op that succeeds ends ok with its value', async () => {
    const result = await run(
      orElse(failsWith('e1'), () => returns('second')),
      {},
    );
    expect(result).toStrictEqual({ kind: 'ok', value: 'second' });
  });

  it('[B-Effect-coreconc01-83] the op returned by a handler runs with the same deps and context', async () => {
    const source = op<{ errors: string; deps: { greeting: string } }>('source')(({ fail }) =>
      fail('e1'),
    );
    const seen: { greeting?: string; signal?: AbortSignal; at?: number } = {};
    const second = op<{ deps: { greeting: string } }>('second')(async ({ deps, signal, now }) => {
      seen.greeting = deps.greeting;
      seen.signal = signal;
      seen.at = now();
      return Promise.resolve('second');
    });
    const controller = abortController();
    const result = await run(
      orElse(source, () => second),
      { greeting: 'hi' },
      { signal: controller.signal, clock: manualClock(1000) },
    );
    expect(result.kind).toBe('ok');
    expect(seen.greeting).toBe('hi');
    expect(Object.is(seen.signal, controller.signal)).toBe(true);
    expect(seen.at).toBe(1000);
  });

  const conditionalRows = [
    { failure: { name: 'ErrorA' }, label: 'ErrorA', fixed: true },
    { failure: { name: 'ErrorB' }, label: 'ErrorB', fixed: false },
    { failure: 'e1', label: 'e1', fixed: false },
  ] as const;
  const isErrorA = (e: unknown): boolean =>
    typeof e === 'object' && e !== null && 'name' in e && e.name === 'ErrorA';
  for (const row of conditionalRows) {
    it(`[B-Effect-coreconc01-83] a conditional handler leaves a non-matching failure unchanged (${row.label})`, async () => {
      const result = await run(
        orElse(failsWith<unknown>(row.failure), (e) =>
          isErrorA(e) ? returns('fixed') : failsWith(e),
        ),
        {},
      );
      if (row.fixed) {
        expect(result).toStrictEqual({ kind: 'ok', value: 'fixed' });
      } else {
        expect(result.kind).toBe('failure');
        expect(result.kind === 'failure' ? result.error : undefined).toBe(row.failure);
      }
    });
  }

  it('[B-Effect-coreconc01-83] a non-matching failure can be sent on to a chained fallback', async () => {
    const failure = { name: 'ErrorB' };
    const inner = spy<[unknown], Op<unknown, unknown, never>>((e) =>
      isErrorA(e) ? returns('fixed') : failsWith(e),
    );
    const outer = spy<[unknown], Op<string>>(() => returns('fallback'));
    const result = await run(orElse(orElse(failsWith<unknown>(failure), inner.fn), outer.fn), {});
    expect(result).toStrictEqual({ kind: 'ok', value: 'fallback' });
    expect(inner.calls).toHaveLength(1);
    expect(outer.calls).toHaveLength(1);
    expect(outer.calls[0]?.[0]).toBe(failure);
  });

  it('[B-Effect-coreconc01-83] orElse on success passes the value and a handler that re-fails with the same error leaves it unchanged', async () => {
    const h = spy((e: string) => failsWith(e));
    const first = await run(orElse(returns(1), h.fn), {});
    expect(first).toStrictEqual({ kind: 'ok', value: 1 });
    expect(h.calls).toHaveLength(0);
    const second = await run(orElse(failsWith('same'), h.fn), {});
    expect(second).toStrictEqual({ kind: 'failure', error: 'same' });
    expect(h.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc01-83] an asynchronous handler is awaited before it decides', async () => {
    const gate = deferred<string>();
    const pending = run(
      orElse(failsWith('e1'), () => op('late')(async () => gate.promise)),
      {},
    );
    const probe = settledProbe(pending);
    await flush();
    expect(probe.isDone()).toBe(false);
    gate.resolve('late value');
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'late value' });
  });

  it('[new] a promise of an op from an orElse handler is a compile error', () => {
    const compiled = compileScratch(SCRATCH_PROJECT, PROMISE_OF_OP_CONSUMER);
    expect(compiled.status).not.toBe(0);
  });

  it('[B-Effect-coreconc01-79] dropping a failure with an undefined-returning handler', async () => {
    const methods = ['log', 'warn', 'error', 'info', 'debug'] as const;
    const originals: unknown[] = methods.map((name) => Reflect.get(console, name));
    const called: string[] = [];
    for (const name of methods) {
      Reflect.set(console, name, () => {
        called.push(name);
      });
    }
    try {
      const dropped = await run(
        orElse(failsWith('boom'), () => returns(undefined)),
        {},
      );
      expect(dropped.kind).toBe('ok');
      expect(dropped.kind === 'ok' ? dropped.value : 'not ok').toBeUndefined();
      const kept = await run(
        orElse(returns(1), () => returns(undefined)),
        {},
      );
      expect(kept).toStrictEqual({ kind: 'ok', value: 1 });
    } finally {
      methods.forEach((name, index) => {
        Reflect.set(console, name, originals[index]);
      });
    }
    expect(called).toStrictEqual([]);
  });

  const foldRows = [
    {
      sub: "returns 'a'",
      build: (): Op<string, unknown> => returns('a'),
      value: 'got a',
    },
    {
      sub: "fails with 'bad'",
      build: (): Op<string, unknown> => failsWith<unknown>('bad'),
      value: 'got failed with bad',
    },
    {
      sub: "fails with new Error('oops')",
      build: (): Op<string, unknown> => failsWith<unknown>(new Error('oops')),
      value: 'got failed with oops',
    },
  ];
  const describeFailure = (e: unknown): string => (e instanceof Error ? e.message : String(e));
  for (const row of foldRows) {
    it(`[B-Effect-coreconc01-84] folding both outcomes into one value (${row.sub})`, async () => {
      const onFailure = spy<[unknown], Op<string>>((e) =>
        returns('failed with ' + describeFailure(e)),
      );
      const onSuccess = spy((v: string) => 'got ' + v);
      const recipe = map(
        orElse(row.build(), (e) => onFailure.fn(e)),
        (v) => onSuccess.fn(v),
      );
      const result = await run(recipe, {});
      expect(result).toStrictEqual({ kind: 'ok', value: row.value });
      const failed = row.sub !== "returns 'a'";
      expect(onFailure.calls).toHaveLength(failed ? 1 : 0);
      expect(onSuccess.calls).toHaveLength(1);
      expect(onSuccess.calls[0]?.length).toBe(1);
      if (failed) {
        expect(onFailure.calls[0]?.length).toBe(1);
      }
    });
  }

  it('[B-Effect-coreconc02-06] folding outcomes after a delay on the manual clock', async () => {
    const clock = manualClock();
    const onFailure = spy<[string], Op<string>>((e) => returns('failed with ' + e));
    const onSuccess = spy((v: string) => 'got ' + v);
    const sub = op<{ errors: string }>('sub')(async ({ sleep, fail }) => {
      await sleep(5);
      return fail('bad');
    });
    const pending = run(
      map(
        orElse(sub, (e) => onFailure.fn(e)),
        (v) => onSuccess.fn(v),
      ),
      {},
      { clock },
    );
    await flush();
    expect(onFailure.calls).toHaveLength(0);
    expect(onSuccess.calls).toHaveLength(0);
    await clock.advance(5);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'got failed with bad' });
    expect(onFailure.calls).toHaveLength(1);
    expect(onSuccess.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc02-06] the folding recipe can be run twice and picks one branch each time', async () => {
    let calls = 0;
    const sub = op<{ errors: string }>('sub')(async ({ fail }) => {
      calls += 1;
      return calls === 1 ? Promise.resolve('a') : fail('b');
    });
    const onFailure = spy<[string], Op<string>>((e) => returns('failed with ' + e));
    const onSuccess = spy((v: string) => 'got ' + v);
    const recipe = map(
      orElse(sub, (e) => onFailure.fn(e)),
      (v) => onSuccess.fn(v),
    );
    const first = await run(recipe, {});
    const second = await run(recipe, {});
    expect(first).toStrictEqual({ kind: 'ok', value: 'got a' });
    expect(second).toStrictEqual({ kind: 'ok', value: 'got failed with b' });
    expect(onFailure.calls).toHaveLength(1);
    expect(onSuccess.calls).toHaveLength(2);
  });

  it('[B-Effect-coreconc01-84] a throwing handler in the match recipe is a defect', async () => {
    const e1 = new Error('E1');
    const onFailure = spy<[never], Op<string>>(() => returns('unused'));
    const recipe = map(orElse(returns(1), onFailure.fn), (): string => throwNow(e1));
    const outcome = await settledPlain(recipe);
    expect(outcome).toStrictEqual({ kind: 'defect', defect: e1 });
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, e1)).toBe(true);
  });

  it('[B-Effect-coreconc01-84] a defect of the source never reaches the failure handler', async () => {
    const e2 = new Error('E2');
    const onFailure = spy<[never], Op<string>>(() => returns('unused'));
    const onSuccess = spy((v: unknown) => v);
    const outcome = await settledPlain(map(orElse(throws(e2), onFailure.fn), onSuccess.fn));
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && Object.is(outcome.defect, e2)).toBe(true);
    expect(onFailure.calls).toHaveLength(0);
    expect(onSuccess.calls).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-89] first-success chain stops at the first success', async () => {
    const ran: string[] = [];
    const candidate = (name: string, outcome: Op<string, string>): Op<string, string> =>
      op<{ errors: string }>('candidate')(async ({ use }) => {
        ran.push(name);
        return use(outcome);
      });
    const first = candidate('first', failsWith('e1'));
    const second = candidate('second', returns('success'));
    const third = candidate('third', returns('never'));
    const chain = orElse(first, () => orElse(second, () => third));
    const result = await run(chain, {});
    expect(result).toStrictEqual({ kind: 'ok', value: 'success' });
    expect(ran.join(',')).toBe('first,second');
  });

  it('[B-Effect-coreconc01-89] the loop recipe and the chain end with the last failure when all fail', async () => {
    const firstSuccess = (candidates: readonly Op<string, string>[]): Op<string, string> =>
      op<{ errors: string }>('firstSuccess')(async ({ use }) => {
        const [head, ...rest] = candidates;
        if (head === undefined) {
          return throwNow(new RangeError('no candidate'));
        }
        let chain: Op<string, string> = head;
        for (const next of rest) {
          const previous = chain;
          chain = orElse(previous, () => next);
        }
        return use(chain);
      });
    const candidates = [failsWith('e1'), failsWith('e2'), failsWith('e3')];
    const looped = await run(firstSuccess(candidates), {});
    expect(looped).toStrictEqual({ kind: 'failure', error: 'e3' });
    const [a, b, c] = candidates;
    const nested = await run(
      orElse(a ?? failsWith('x'), () => orElse(b ?? failsWith('x'), () => c ?? failsWith('x'))),
      {},
    );
    expect(nested).toStrictEqual({ kind: 'failure', error: 'e3' });
  });

  it('[B-Effect-coreconc01-89] an empty candidate list is a defect', async () => {
    const firstSuccess = (candidates: readonly Op<string, string>[]): Op<string, string> =>
      op<{ errors: string }>('firstSuccess')(async ({ use }) => {
        const [head, ...rest] = candidates;
        if (head === undefined) {
          return throwNow(new RangeError('no candidate'));
        }
        let chain: Op<string, string> = head;
        for (const next of rest) {
          const previous = chain;
          chain = orElse(previous, () => next);
        }
        return use(chain);
      });
    const outcome = await settledPlain(firstSuccess([]));
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && outcome.defect instanceof RangeError).toBe(true);
    expect(
      await run(
        orElse(returns(1), () => returns(2)),
        {},
      ),
    ).toStrictEqual({ kind: 'ok', value: 1 });
  });
});
