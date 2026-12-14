import { airlock } from '../src/airlock.ts';
import type {
  Airlock,
  AirlockBaseOptions,
  AirlockOptions,
  // @ts-expect-error -- the type was removed
  AirlockRetry,
  FailureClass,
  isTransient,
  // @ts-expect-error -- the type was removed
  NoRetryAirlockOptions,
  // @ts-expect-error -- the type was removed
  TransientAirlockOptions,
  // @ts-expect-error -- the type was removed
  TransientClass,
} from '../src/airlock.ts';
import { NamedError } from '../src/named-error.ts';
import { expectAssignable, expectEqual, expectType, typeOnly } from './support/expect-type.ts';

class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {
  readonly transient = true as const;
}
class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}

type Failure = ConnectionLost | QueryFailed;

interface ScheduleInfo<E> {
  readonly attempt: number;
  readonly elapsed: number;
  readonly startedAt: number;
  readonly error?: E;
  readonly value?: unknown;
  random: () => number;
}
type SchedulePolicy<E> = (info: ScheduleInfo<E>) => number | undefined;

export type Removed = readonly [
  AirlockRetry,
  NoRetryAirlockOptions,
  TransientAirlockOptions,
  TransientClass,
];

const classify = (thrown: unknown): Failure => new QueryFailed({ cause: thrown });
const scheduled: SchedulePolicy<Failure> = (info) =>
  info.error === undefined
    ? undefined
    : info.attempt + info.elapsed + info.startedAt + info.random();
const thenable: PromiseLike<boolean> = Promise.resolve(true);

typeOnly(() => {
  expectType<Airlock<Failure>>()(airlock({ classify }));
  expectType<Airlock<Failure>>()(airlock({ classify, retryOnError: false }));
  expectType<Airlock<Failure>>()(
    airlock({
      classify,
      retryOnError: (failure) => {
        expectEqual<typeof failure, Failure>();
        return failure.name === 'QueryFailed';
      },
    }),
  );
  expectType<Airlock<Failure>>()(airlock({ classify, retryOnError: 'QueryFailed' }));
  expectType<Airlock<Failure>>()(airlock({ classify, retryOnError: () => thenable }));
  expectType<Airlock<Failure>>()(airlock({ classify, times: 2, delay: 5 }));
  expectType<Airlock<Failure>>()(
    airlock({
      classify,
      times: 2,
      policy: (info) => {
        expectEqual<NonNullable<typeof info.error>, Failure>();
        expectEqual<typeof info.attempt, number>();
        return info.attempt;
      },
    }),
  );
  expectType<Airlock<Failure>>()(airlock({ classify, policy: scheduled }));

  // @ts-expect-error -- transient classes are no option any more
  airlock({ classify, transient: [ConnectionLost] });
  // @ts-expect-error -- retry is not an option
  airlock({ classify, retry: false });
  // @ts-expect-error -- retry is not an option
  airlock({ classify, retry: { times: 1 } });
  // @ts-expect-error -- retryOnError only takes false as a boolean
  airlock({ classify, retryOnError: true });
  // @ts-expect-error -- the tag names no failure of classify
  airlock({ classify, retryOnError: 'Nope' });
  // @ts-expect-error -- the predicate takes another type
  airlock({ classify, retryOnError: (failure: number) => failure > 0 });
  // @ts-expect-error -- times is a number
  airlock({ classify, times: '3' });
  // @ts-expect-error -- a policy returns milliseconds or undefined
  airlock({ classify, policy: () => 'soon' });
  // @ts-expect-error -- delay and policy exclude each other
  airlock({ classify, delay: 5, policy: () => 1 });
  // @ts-expect-error -- delay and policy exclude each other
  airlock({ classify, delay: 5, policy: scheduled });

  expectAssignable<AirlockBaseOptions<Failure>, AirlockOptions<Failure>>();
  expectAssignable<FailureClass, typeof QueryFailed>();
  expectEqual<typeof isTransient, (failure: unknown) => boolean>();
});
