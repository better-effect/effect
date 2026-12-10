import { causeOf, ok } from '../src/result.ts';
import type { Result } from '../src/result.ts';
import { typeOnly } from './support/expect-type.ts';

typeOnly(() => {
  const fine: Result<number, never> = ok(1);
  // @ts-expect-error -- an ok result has no cause, so the type refuses it
  return causeOf(fine);
});
