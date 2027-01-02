import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { scope } from '../../kernel/src/scope.ts';
import type { Op } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { afterTask } from '../../kernel/test/support/host-timers.ts';
import {
  defectOf,
  failing,
  flush,
  onAbort,
  settledPlain,
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { reasonRecorder } from '../../kernel/test/support/scope.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { all, allSettled } from '../src/all.ts';
import { isStopReason, spawnAll, trappedProxy } from './support/structured-concurrency.ts';

interface ParentFailure {
  readonly code: string;
}

interface FailingGroup {
  readonly name: string;
  readonly id: string;
  readonly offset: number;
  readonly start: (children: readonly Op<never, ParentFailure>[]) => Op<unknown, ParentFailure>;
}

interface Getter {
  readonly name: string;
  readonly firstId: number;
  readonly read: () => unknown;
}

async function rethrowWithGetter(raise: () => never, get: () => unknown): Promise<never> {
  const marker = defectOf(await settledPlain(scope<never>(raise, { onExit: 'join' })));
  if (typeof marker === 'object' && marker !== null) {
    Reflect.defineProperty(marker, 'error', { configurable: true, get });
  }
  return throwNow(marker);
}

const GROUPS: readonly FailingGroup[] = [
  { name: 'scope', id: 'SCF-06', offset: 0, start: (children) => spawnAll(children) },
  { name: 'all', id: 'SCF-08', offset: 1, start: (children) => all(children) },
  { name: 'allSettled', id: 'SCF-25', offset: 2, start: (children) => allSettled(children) },
];

const GETTERS: readonly Getter[] = [
  { name: 'throws', firstId: 26, read: () => throwNow(new Error('getter')) },
  { name: 'gives a new value on each read', firstId: 29, read: () => ({ code: 'other' }) },
];

describe('core structured concurrency conformance', () => {
  it('[SCF-03] a child sees the failure that the scope body raised with fail as its signal.reason @D-38', async () => {
    const failure: ParentFailure = { code: 'F' };
    const reasons: unknown[] = [];
    const parent = op<{ errors: ParentFailure }>('parent')<never>(async (ctx) =>
      ctx.use(
        scope<never, ParentFailure>(
          async (group) => {
            group.spawn(reasonRecorder('child', reasons));
            await Promise.resolve();
            return ctx.fail(failure);
          },
          { onExit: 'join' },
        ),
      ),
    );
    expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toBe(failure);
  });

  it('[SCF-04] a child sees the failure of an op that the scope body used as its signal.reason @D-38', async () => {
    const failure: ParentFailure = { code: 'F' };
    const reasons: unknown[] = [];
    const parent = op<{ errors: ParentFailure }>('parent')<never>(async (ctx) =>
      ctx.use(
        scope<never, ParentFailure>(
          async (group) => {
            group.spawn(reasonRecorder('child', reasons));
            return ctx.use(failing(failure));
          },
          { onExit: 'join' },
        ),
      ),
    );
    expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toBe(failure);
  });

  it('[SCF-05] [regression] a child sees a thrown object with an error field as that object, not as its field @D-38', async () => {
    const thrown = { error: 'inner', opName: 'parent' };
    const reasons: unknown[] = [];
    const target = scope(
      async (group) => {
        group.spawn(reasonRecorder('child', reasons));
        await Promise.resolve();
        return throwNow(thrown);
      },
      { onExit: 'join' },
    );
    expect(await run(target)).toStrictEqual({ kind: 'defect', defect: thrown });
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toBe(thrown);
  });

  for (const group of GROUPS) {
    it(`[${group.id}] a child of ${group.name} sees the failure that another child raised with fail of the enclosing op as its signal.reason @D-38`, async () => {
      const failure: ParentFailure = { code: 'F' };
      const reasons: unknown[] = [];
      const parent = op<{ errors: ParentFailure }>('parent')(async (ctx) =>
        ctx.use(
          group.start([
            reasonRecorder('child', reasons),
            scope<never, ParentFailure>(() => ctx.fail(failure), { onExit: 'join' }),
          ]),
        ),
      );
      expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
      expect(reasons).toHaveLength(1);
      expect(reasons[0]).toBe(failure);
    });
  }

  it('[SCF-07] a child sees the failure of an op that a spawned scope used through the enclosing op as its signal.reason @D-38', async () => {
    const failure: ParentFailure = { code: 'F' };
    const broken = failing(failure);
    const reasons: unknown[] = [];
    const parent = op<{ errors: ParentFailure }>('parent')(async (ctx) =>
      ctx.use(
        spawnAll<never, ParentFailure>([
          reasonRecorder('child', reasons),
          scope<never, ParentFailure>(async () => ctx.use(broken), { onExit: 'join' }),
        ]),
      ),
    );
    expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toBe(failure);
  });

  it('[SCF-09] [regression] a body that throws a proxy with a getPrototypeOf trap still aborts and awaits its children @D-38', async () => {
    const hostile = trappedProxy();
    const log: string[] = [];
    const reasons: unknown[] = [];
    const child = op('child')(async (ctx) => {
      const aborted = deferred<undefined>();
      onAbort(ctx.signal, () => {
        reasons.push(ctx.signal.reason);
        aborted.resolve(undefined);
      });
      await aborted.promise;
      const cleanup = deferred<undefined>();
      afterTask(() => {
        cleanup.resolve(undefined);
      });
      await cleanup.promise;
      log.push('aborted');
      return 'ended';
    });
    const target = scope(
      async (group) => {
        group.spawn(child);
        await Promise.resolve();
        return throwNow(hostile);
      },
      { onExit: 'join' },
    );
    expect((await run(target)).kind).toBe('defect');
    expect(log).toStrictEqual(['aborted']);
    expect(reasons.map((reason) => Object.is(reason, hostile))).toStrictEqual([true]);
  });

  it('[SCF-10] [regression] a body that throws the defect of its child again ends with the failure, not with two defects @D-38', async () => {
    const failure: ParentFailure = { code: 'F' };
    const parent = op<{ errors: ParentFailure }>('parent')<never>(async (ctx) =>
      ctx.use(
        scope<never, ParentFailure>(
          async (group) => {
            const inner = scope<never, ParentFailure>(() => ctx.fail(failure), { onExit: 'join' });
            return throwNow(defectOf(await group.spawn(inner).done));
          },
          { onExit: 'join' },
        ),
      ),
    );
    expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
  });

  it('[SCF-11] [regression] two children of all that reject with one failure of the enclosing op end with that failure @D-38', async () => {
    const failure: ParentFailure = { code: 'F' };
    const parent = op<{ errors: ParentFailure }>('parent')(async (ctx) => {
      const shared = ctx.use(failing(failure));
      const waiting = scope<never, ParentFailure>(async () => shared, { onExit: 'join' });
      return ctx.use(all([waiting, waiting]));
    });
    expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
  });

  it('[SCF-12] [regression] a child that throws the defect of its sibling again ends with the failure, not with two defects @D-38', async () => {
    const failure: ParentFailure = { code: 'F' };
    const parent = op<{ errors: ParentFailure }>('parent')(async (ctx) =>
      ctx.use(
        scope<string, ParentFailure>(
          async (group) => {
            const first = group.spawn(
              scope<never, ParentFailure>(() => ctx.fail(failure), { onExit: 'join' }),
            );
            group.spawn(
              scope<never, ParentFailure>(async () => throwNow(defectOf(await first.done)), {
                onExit: 'join',
              }),
            );
            return Promise.resolve('body');
          },
          { onExit: 'join' },
        ),
      ),
    );
    expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
  });

  it('[SCF-13] [regression] a body that throws undefined after a child failed with undefined ends with that defect @D-38', async () => {
    const target = scope<never, undefined>(
      async (group) => {
        await group.spawn(failing(undefined)).done;
        return throwNow(undefined);
      },
      { onExit: 'join' },
    );
    const outcome = await run(target);
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBeUndefined();
  });

  it('[SCF-14] a child of all that throws its abort reason again after a failure of undefined adds no defect @D-38', async () => {
    const reasons: unknown[] = [];
    const target = all([failing(undefined), reasonRecorder('child', reasons)]);
    expect(await run(target)).toStrictEqual({ kind: 'failure', error: undefined });
    expect(reasons.map((reason) => isStopReason(reason, undefined))).toStrictEqual([true]);
  });

  it('[SCF-15] a child of all that throws undefined after a failure of undefined ends all with that defect @D-38', async () => {
    const late = op('late')<never>(async (ctx) => {
      await rejectionOf(untilAborted(ctx.signal));
      return throwNow(undefined);
    });
    const outcome = await run(all([failing(undefined), late]));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBeUndefined();
  });

  for (const getter of GETTERS) {
    for (const group of GROUPS) {
      it(`[SCF-${String(getter.firstId + group.offset)}] a child of ${group.name} sees the first failure when a body replaces it with a getter that ${getter.name} @D-38`, async () => {
        const failure: ParentFailure = { code: 'F' };
        const reasons: unknown[] = [];
        const log: string[] = [];
        const child = op('child')<never>(async (ctx) => {
          const reason = await rejectionOf(untilAborted(ctx.signal));
          reasons.push(reason);
          await flush();
          log.push('cleaned');
          return throwNow(reason);
        });
        const read = (): unknown => {
          log.push('read');
          return getter.read();
        };
        const parent = op<{ errors: ParentFailure }>('parent')(async (ctx) =>
          ctx.use(
            group.start([
              child,
              scope<never, ParentFailure>(
                async () => rethrowWithGetter(() => ctx.fail(failure), read),
                { onExit: 'join' },
              ),
            ]),
          ),
        );
        expect(await run(parent)).toStrictEqual({ kind: 'failure', error: failure });
        expect(log).toStrictEqual(['cleaned']);
        expect(reasons).toHaveLength(1);
        expect(reasons[0]).toBe(failure);
      });
    }
  }
});
