import type { AirlockOptions } from '../../kernel/src/airlock.ts';
import type { AirlockBaseOptions } from '../src/index.ts';
import { expectAssignable, typeOnly } from '../../kernel/test/support/expect-type.ts';

const classify = (thrown: unknown): Error => new Error(String(thrown));

typeOnly(() => [
  { classify, retryOnError: false } satisfies AirlockOptions<Error>,
  { classify } satisfies AirlockOptions<Error>,
  // @ts-expect-error -- retry is not an option, not even false
  { classify, retry: false } satisfies AirlockOptions<Error>,
  // @ts-expect-error -- retry is not an option
  { classify, retry: true } satisfies AirlockOptions<Error>,
  // @ts-expect-error -- retry is not an option
  { classify, retry: {} } satisfies AirlockOptions<Error>,
  // @ts-expect-error -- retry is not an option
  { classify, retry: { times: 3 } } satisfies AirlockOptions<Error>,
  // @ts-expect-error -- retry is not an option
  { classify, retry: 'no' } satisfies AirlockOptions<Error>,
  // @ts-expect-error -- retry is not an option
  { classify, retry: 0 } satisfies AirlockOptions<Error>,
]);

typeOnly(() => {
  expectAssignable<AirlockBaseOptions<Error>, { readonly classify: (thrown: unknown) => Error }>();
  expectAssignable<AirlockBaseOptions<Error>, AirlockOptions<Error>>();
});
