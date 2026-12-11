import { airlock } from '../src/airlock.ts';
import type { Airlock } from '../src/airlock.ts';
import { NamedError } from '../src/named-error.ts';
import type { Op } from '../src/types.ts';
import { expectType, typeOnly } from './support/expect-type.ts';

interface Conn {
  query: (sql: string) => Promise<unknown>;
  close: () => Promise<void>;
}

class ConnectFailed extends NamedError('ConnectFailed')<{ cause: unknown }> {}
class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {}
class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}
class Unrelated extends NamedError('Unrelated') {}
type PgError = ConnectionLost | QueryFailed;

declare const dial: (url: string, o: { signal: AbortSignal }) => Promise<Conn>;

typeOnly(() => {
  const connect = airlock({
    classify: (cause) => new ConnectFailed({ cause }),
  })(async (signal) => Promise.resolve(dial('db://', { signal })));
  expectType<Op<Conn, ConnectFailed>>()(connect);

  // @ts-expect-error -- the classifier is required
  airlock(async (signal: AbortSignal) => Promise.resolve(dial('db://', { signal })));
});

typeOnly(() => {
  const pg: Airlock<PgError> = airlock({
    classify: (thrown) => new QueryFailed({ cause: thrown }),
  });
  const both: Airlock<PgError> = airlock({
    classify: (thrown): ConnectionLost | QueryFailed =>
      thrown instanceof Error
        ? new ConnectionLost({ cause: thrown })
        : new QueryFailed({ cause: thrown }),
  });
  expectType<Airlock<PgError>>()(both);
  // @ts-expect-error -- Unrelated is outside the declared union
  const bad: Airlock<PgError> = airlock({
    classify: (thrown) =>
      thrown === undefined ? new Unrelated() : new QueryFailed({ cause: thrown }),
  });
  expectType<Airlock<PgError>>()(bad);
  expectType<Op<number, PgError>>()(pg(() => 1));
  expectType<Op<number, PgError>>()(pg(async () => Promise.resolve(1)));
  const inferred = airlock({
    classify: (thrown) =>
      thrown instanceof Error
        ? new ConnectionLost({ cause: thrown })
        : new QueryFailed({ cause: thrown }),
  });
  expectType<Airlock<ConnectionLost | QueryFailed>>()(inferred);
});
