import type { Clock, SleepOptions } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';

declare const oldSleep: (ms: number, signal?: AbortSignal) => Promise<void>;

typeOnly(() => {
  const good: Clock = {
    now: () => 0,
    sleep: async (_ms, options) => {
      expectType<SleepOptions | undefined>()(options);
      return Promise.resolve();
    },
  };
  expectType<Clock>()(good);
  const old: Clock = {
    now: () => 0,
    // @ts-expect-error -- the second parameter is an options object, not an AbortSignal
    sleep: oldSleep,
  };
  expectType<Clock>()(old);
  const none: SleepOptions = {};
  expectType<AbortSignal | null | undefined>()(none.signal);
});
