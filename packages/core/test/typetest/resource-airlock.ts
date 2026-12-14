import { DEFAULT_RELEASE_DEADLINE_MS, NamedError, op, resource } from '../../src/index.ts';
import type { Op, Result } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';
import type { Conn } from './fixtures.ts';

class ConnectFailed extends NamedError('ConnectFailed')<{ cause: unknown }> {}

declare const connect: Op<Conn, ConnectFailed>;
declare const thenable: Op<{ readonly then: () => void }>;
declare const promised: Op<Promise<number>>;
declare const plain: Op<{ query: number }>;
declare const unknownValue: Op<unknown>;
declare const anyValue: Op<ReturnType<typeof JSON.parse>>;

typeOnly(() => {
  const conn = resource(connect, async (c) => c.close(), {
    releaseDeadline: DEFAULT_RELEASE_DEADLINE_MS,
  });
  expectType<Op<Conn, ConnectFailed>>()(conn);

  typeOnly(
    // @ts-expect-error -- release receives the value only
    resource(connect, async (c: Conn, outcome: Result<unknown, unknown>) => {
      expectType<Result<unknown, unknown>>()(outcome);
      return c.close();
    }),
  );
  typeOnly(
    op<{ errors: ConnectFailed }>('usesConnection')(async (ctx) => {
      const db2 = await ctx.use(conn);
      expectType<Conn>()(db2);
      return await db2.query('select 1');
    }),
  );
  // @ts-expect-error -- resource: the value has a then member
  typeOnly(resource(thenable, () => undefined));
  // @ts-expect-error -- resource: the value has a then member
  typeOnly(resource(promised, () => undefined));
  expectType<Op<{ query: number }>>()(resource(plain, () => undefined));
  expectType<Op<unknown>>()(resource(unknownValue, () => undefined));
  expectType<Op<ReturnType<typeof JSON.parse>>>()(resource(anyValue, () => undefined));
});
