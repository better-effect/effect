/* eslint-disable @typescript-eslint/no-unused-vars -- compile-time fixture: values exist only to be checked by the type checker */
import { op } from '../src/op.ts';
import type { Op } from '../src/types.ts';
import { expectAssignable, expectEqual, typeOnly } from './support/expect-type.ts';

interface Spec {
  errors: string;
}

typeOnly(() => {
  const plain = op('loadUser')(async () => Promise.resolve(1));
  const other = op('other')(async () => Promise.resolve(2));
  expectEqual<typeof plain, typeof other>();
  const typed = op<Spec>('loadUser')(async () => Promise.resolve(1));
  expectAssignable<Op<number, string, never>, typeof typed>();

  // @ts-expect-error an op needs a name
  op();
  // @ts-expect-error an op needs a name
  op<Spec>();
  // @ts-expect-error the name is a string
  op(42);
  // @ts-expect-error the name cannot be undefined
  op(undefined);
});
