import { DEFAULT_RELEASE_DEADLINE_MS, NamedError, op, resource } from '../../src/index.ts';
import type { Op, Resource, Result } from '../../src/index.ts';
import {
  expectAssignable,
  expectType,
  typeOnly,
} from '../../../kernel/test/support/expect-type.ts';
import type { Conn } from './fixtures.ts';

class ConnectFailed extends NamedError('ConnectFailed')<{ cause: unknown }> {}

declare const connect: Op<Conn, ConnectFailed>;

typeOnly(() => {
  const conn = resource(connect, async (c) => c.close(), {
    releaseDeadline: DEFAULT_RELEASE_DEADLINE_MS,
  });
  expectType<Op<Resource<Conn>, ConnectFailed>>()(conn);
  expectAssignable<AsyncDisposable, Resource<Conn>>();

  typeOnly(
    // @ts-expect-error -- release receives the value only
    resource(connect, async (c: Conn, outcome: Result<unknown, unknown>) => {
      expectType<Result<unknown, unknown>>()(outcome);
      return c.close();
    }),
  );
  typeOnly(
    op<{ errors: ConnectFailed }>('usesConnection')(async (ctx) => {
      await using db2 = await ctx.use(conn);
      expectType<Conn>()(db2.value);
      return await db2.value.query('select 1');
    }),
  );
  typeOnly(
    op<{ errors: ConnectFailed }>('usesWithoutAwait')(async (ctx) => {
      // @ts-expect-error -- an async disposable needs await using
      using db2 = await ctx.use(conn);
      return db2;
    }),
  );
});
