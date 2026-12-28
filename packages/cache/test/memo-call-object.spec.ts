import { ok, op } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { callWith } from '../../kernel/test/support/call.ts';
import { throwNow } from '../../kernel/test/support/ops.ts';
import { memo } from '../src/index.ts';
import { deferred, untilAborted } from './support/ops.ts';
import { start as startScope } from './support/scoped-call.ts';
import { ADA, GRACE, persistIn, recordingStore } from './support/stores.ts';
import type { User } from './support/stores.ts';

type Loaded = Op<string, never, { readonly tag: string }>;

const PATHS: readonly (readonly [string, (load: () => Loaded) => Loaded])[] = [
  ['shared load', (load) => memo(load)()],
  ['separate load', (load) => memo(load, { inFlight: 'separate' })()],
  ['refresh', (load) => memo(load).refresh()],
];

function counted() {
  let loads = 0;
  const load = op('count')(async () => {
    loads += 1;
    return Promise.resolve(loads);
  });
  return { cached: memo(() => load), count: () => loads };
}

describe('cache/memo-call-object', () => {
  it.each(PATHS)('[MCO-01] a %s reads the deps of the call object once', async (_name, start) => {
    const deps = { tag: 'original' };
    let reads = 0;
    const options = {
      get deps() {
        reads += 1;
        return reads > 1 ? throwNow(new Error('second read')) : deps;
      },
    };
    const seen: unknown[] = [];
    const load = op<{ deps: { readonly tag: string } }>('load')(async (ctx) => {
      seen.push(ctx.deps);
      return Promise.resolve(ctx.deps.tag);
    });
    const outcome = await callWith(
      start(() => load),
      options,
    );
    expect(outcome).toStrictEqual(ok('original'));
    expect(reads).toBe(1);
    expect(seen[0]).toBe(deps);
  });

  it.each(['enumerable', 'hidden', 'proxy'])(
    '[MCO-02] a %s deps read can start the shared load',
    async (form) => {
      const { cached, count } = counted();
      const others: Promise<Result<number, never>>[] = [];
      const enter = () => {
        others.push(callWith(cached(), { deps: {} }));
        return {};
      };
      const options =
        form === 'proxy'
          ? new Proxy(
              { deps: {} },
              {
                get: (target, key): unknown =>
                  key === 'deps' ? enter() : Reflect.get(target, key),
              },
            )
          : Object.defineProperty({ deps: {} }, 'deps', {
              get: enter,
              enumerable: form === 'enumerable',
            });
      const first = await callWith(cached(), options);
      expect(await Promise.all(others)).toStrictEqual([ok(1)]);
      expect(first).toStrictEqual(ok(1));
      expect(count()).toBe(1);
    },
  );

  it('[MCO-03] [regression] ordinary callers share and hits ignore deps', async () => {
    const { cached, count } = counted();
    const first = callWith(cached(), { deps: {} });
    const options = {
      get deps(): never {
        return throwNow(new Error('hit read deps'));
      },
    };
    const next = callWith(cached(), options);
    expect(await Promise.all([first, next])).toStrictEqual([ok(1), ok(1)]);
    expect(await callWith(cached(), options)).toStrictEqual(ok(1));
    expect(count()).toBe(1);
  });

  it.each(['plain', 'hidden', 'inherited', 'changing'])(
    '[MCO-04] a %s signal cancels the last waiter before launch',
    async (form) => {
      const { cached, count } = counted();
      const ready = deferred<AbortSignal>();
      const caller = startScope(
        op('caller')(async (ctx) => {
          ready.resolve(ctx.signal);
          return untilAborted(ctx.signal);
        }),
      );
      const signal = await ready.promise;
      let reads = 0;
      const options = { deps: {}, signal };
      if (form === 'hidden') Object.defineProperty(options, 'signal', { enumerable: false });
      if (form === 'inherited') {
        Reflect.deleteProperty(options, 'signal');
        Object.setPrototypeOf(options, { signal });
      }
      if (form === 'changing') {
        Object.defineProperty(options, 'signal', {
          get: () => {
            reads += 1;
            return reads === 1 ? signal : undefined;
          },
        });
      }
      const pending = callWith(cached(), options);
      caller.abort('left');
      await expect(pending).rejects.toBe('left');
      await caller.done;
      expect(reads).toBe(form === 'changing' ? 1 : 0);
      expect(count()).toBe(0);
      expect(await callWith(cached())).toStrictEqual(ok(1));
    },
  );

  it.each([
    ['share', true],
    ['share', false],
    ['separate', true],
    ['separate', false],
  ] as const)(
    '[MCO-05] %s takes the original deps with persistence %s',
    async (inFlight, stored) => {
      const recorded = recordingStore();
      const seen: unknown[] = [];
      const load = op<{ deps: { readonly user: User } }>('user')(async (ctx) => {
        seen.push(ctx.deps);
        return Promise.resolve(ctx.deps.user);
      });
      const cached = memo(() => load, {
        inFlight,
        ...(stored ? { persist: persistIn(recorded) } : {}),
      });
      const deps = { user: ADA };
      const options = { deps };
      const pending = callWith(cached(), options);
      options.deps = { user: GRACE };
      expect(await pending).toStrictEqual(ok(ADA));
      expect(seen).toHaveLength(1);
      expect(seen[0]).toBe(deps);
      expect(recorded.gets).toHaveLength(stored ? 1 : 0);
    },
  );

  it('[MCO-06] a deps getter that fills the key wins before launch', async () => {
    const { cached, count } = counted();
    const result = await callWith(cached(), {
      get deps() {
        cached.set(undefined, 7);
        return {};
      },
    });
    expect(result).toStrictEqual(ok(7));
    expect(count()).toBe(0);
  });

  it('[MCO-07] a failed deps read leaves the next call free to load', async () => {
    const { cached, count } = counted();
    const error = new Error('deps');
    const pending = callWith(cached(), {
      get deps(): never {
        return throwNow(error);
      },
    });
    await expect(pending).rejects.toBe(error);
    expect(count()).toBe(0);
    expect(await callWith(cached())).toStrictEqual(ok(1));
  });
});
