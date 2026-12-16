import { err, ok } from '../../src/index.ts';
import type { Result } from '../../src/index.ts';
import { expectType, typeOnly } from '../../../kernel/test/support/expect-type.ts';

declare const coin: boolean;

typeOnly(() => {
  const a = ok(42);
  const b = err('boom');
  expectType<{ readonly kind: 'ok'; readonly value: number }>()(a);
  expectType<{
    readonly kind: 'failure';
    readonly error: string;
    readonly errors?: readonly unknown[];
  }>()(b);
  const r: Result<number, string> = coin ? a : b;
  if (r.kind === 'ok') expectType<number>()(r.value);
  else expectType<string>()(r.error);
  // @ts-expect-error -- value does not exist before narrowing
  return r.value;
});
