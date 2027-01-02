import { op, recover } from '../src/index.ts';
import { typeOnly } from '../../kernel/test/support/expect-type.ts';

interface NotFound {
  readonly name: 'NotFound';
  readonly id: string;
}

typeOnly(() => {
  const load = op('load')(async () => await Promise.resolve(1));
  // @ts-expect-error -- catchUnfailableEffect: a handler for an op that cannot fail
  typeOnly(recover(load, { NotFound: () => 0 }));
});

typeOnly(() => {
  const inner = op('inner')(async () => await Promise.resolve(1));
  typeOnly(
    op<{ errors: NotFound }>('outer')(async (ctx) => {
      await Promise.resolve();
      // @ts-expect-error -- effectInFailure: an op passed to fail
      return ctx.fail(inner);
    }),
  );
});
