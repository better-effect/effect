import type { Deps, ErrorOf, KeyValueStore, Op, ValueOf } from '@better-effect/core';
import { breaker } from '../src/index.ts';
import type { BreakerRecord, CircuitOpen } from '../src/index.ts';
import { expectEqual, typeOnly } from './support/expect-type.ts';

interface Failure {
  readonly name: 'Failure';
}

declare const work: Op<number, Failure, { readonly db: string }>;
declare const store: KeyValueStore<BreakerRecord>;
declare const texts: KeyValueStore<string>;

typeOnly(() => {
  breaker();
  breaker({});
  breaker({ store, key: 'payments' });
  breaker({ store: new Map<string, BreakerRecord>(), key: 'payments' });
  // @ts-expect-error -- a store needs a key
  breaker({ store });
  // @ts-expect-error -- a key needs a store
  breaker({ key: 'payments' });
  // @ts-expect-error -- the store must hold breaker records
  breaker({ store: texts, key: 'payments' });
});

export const guarded = breaker()(work);

expectEqual<ValueOf<typeof guarded>, number>();
expectEqual<ErrorOf<typeof guarded>, Failure | CircuitOpen>();
expectEqual<Deps<typeof guarded>, { readonly db: string }>();
