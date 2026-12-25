/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-empty-object-type, @typescript-eslint/no-meaningless-void-operator, @typescript-eslint/no-unsafe-class-instance-assignment -- compile-time fixture: the type checker validates these sample operations without running them */
import { NamedError } from '../src/named-error.ts';
import { op } from '../src/op.ts';
import type { OpContext } from '../src/types.ts';
import { typeOnly } from './support/expect-type.ts';

class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Gone extends NamedError('Gone')<{ id: string }> {}
class Lost extends NamedError('Lost')<{ id: string }> {}
interface Db {
  get: (id: string) => string;
}
declare const id: string;
declare const local: { fail: (code: number) => never };

typeOnly(() => {
  op<{ errors: NotFound }>('find')(async ({ fail }) => {
    return fail(new NotFound({ id }));
  });
  op<{ errors: NotFound; deps: { db: Db } }>('find')(async ({ fail }) => {
    return fail(new NotFound({ id }));
  });
  op<{ errors: Gone | Lost | NotFound }>('find')(async ({ fail }) => {
    return fail(new NotFound({ id }));
  });
  op<{ ['errors']: Gone | NotFound }>('find')(async ({ fail }) => {
    return fail(new NotFound({ id }));
  });
  op<{ errors: Gone | NotFound }>('l')(async (ctx) => {
    return ctx.fail(new NotFound({ id }));
  });
});

typeOnly(() => {
  const fallback = (): string => 'missing';
  fallback();
  op<{ errors: NotFound }>('t')(async ({ fail }) => {
    return fail(new NotFound({ id }));
  });
});

typeOnly(() => {
  op('find')(async ({ fail }) => {
    // @ts-expect-error -- the op declares no errors
    return fail(new NotFound({ id }));
  });
});

typeOnly(() => {
  op<{ errors?: Gone | NotFound }>('c')(async ({ fail }) => {
    // @ts-expect-error -- an optional errors member declares nothing
    return fail(new NotFound({ id }));
  });
});

typeOnly(() => {
  op<{ errors: Gone | NotFound }>('k')(async (ctx: OpContext<Gone, {}>) => {
    // @ts-expect-error -- the annotated context still takes Gone only
    return ctx.fail(new NotFound({ id }));
  });
});

typeOnly(() => {
  op<{ errors: Gone | NotFound }>('n')(async (ctx) => {
    void ctx;
    {
      const localContext = local;
      // @ts-expect-error -- the local context takes a number
      return localContext.fail(new NotFound({ id }));
    }
  });
  op<{ errors: Gone | NotFound }>('o')(async ({ fail }) => {
    void fail;
    {
      const localFail = local.fail;
      // @ts-expect-error -- the local fail takes a number
      return localFail(new NotFound({ id }));
    }
  });
});

typeOnly(() => {
  op<{ errors: NotFound }>('x')(async ({ fail }) => {
    // @ts-expect-error -- fail is now the parameter, which needs a failure
    fail();
    return fail(new NotFound({ id }));
  });
});
