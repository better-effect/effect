import { op } from '../src/op.ts';
import type { Op } from '../src/types.ts';
import { expectType, typeOnly } from './support/expect-type.ts';

interface Spec {
  errors: string;
}

typeOnly(() => {
  const plain = op('loadUser')(async () => Promise.resolve(1));
  const other = op('other')(async () => Promise.resolve(2));
  expectType<Op<number>>()(plain);
  expectType<Op<number>>()(other);
  const typed = op<Spec>('loadUser')(async () => Promise.resolve(1));
  expectType<Op<number, string>>()(typed);

  // @ts-expect-error -- an op needs a name
  op();
  // @ts-expect-error -- an op needs a name
  op<Spec>();
  // @ts-expect-error -- the name is a string
  op(42);
  // @ts-expect-error -- the name cannot be undefined
  op(undefined);
});
