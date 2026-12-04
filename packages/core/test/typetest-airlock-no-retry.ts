import { airlock } from '../../kernel/src/airlock.ts';
import type { AirlockOptions } from '../../kernel/src/airlock.ts';
import type { AirlockBaseOptions } from '../src/index.ts';
import { expectAssignable, typeOnly } from '../../kernel/test/support/expect-type.ts';

const classify = (thrown: unknown): Error => new Error(String(thrown));

typeOnly(() => {
  airlock({ classify, retryOnError: false });
  airlock({ classify });

  expectAssignable<AirlockBaseOptions<Error>, { readonly classify: (thrown: unknown) => Error }>();
  expectAssignable<AirlockBaseOptions<Error>, AirlockOptions<Error>>();

  // @ts-expect-error retry is not an option, not even false
  airlock({ classify, retry: false });
  // @ts-expect-error retry is not an option
  airlock({ classify, retry: true });
  // @ts-expect-error retry is not an option
  airlock({ classify, retry: {} });
  // @ts-expect-error retry is not an option
  airlock({ classify, retry: { times: 3 } });
  // @ts-expect-error retry is not an option
  airlock({ classify, retry: 'no' });
  // @ts-expect-error retry is not an option
  airlock({ classify, retry: 0 });
});
