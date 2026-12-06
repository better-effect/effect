/* eslint-disable @typescript-eslint/no-invalid-void-type, @typescript-eslint/no-unnecessary-condition -- compile-time fixture: a switch over the one name of a single failure is the case under test, and void is the result type the check pins */
import { NamedError } from '../src/named-error.ts';
import { op } from '../src/op.ts';
import { runMain } from '../src/run-main.ts';
import { expectEqual, typeOnly } from './support/expect-type.ts';

class NotFound extends NamedError('NotFound')<{ id: string }> {}
class Gone extends NamedError('Gone')<{ id: string }> {}

const single = op<{ errors: NotFound }>('single')(async (context) =>
  context.fail(new NotFound({ id: 'a' })),
);
const pair = op<{ errors: Gone | NotFound }>('pair')(async (context) =>
  context.fail(new NotFound({ id: 'a' })),
);
const needsDeps = op<{ deps: { db: string } }>('needs-deps')(async (context) => context.deps.db);

typeOnly(() => {
  runMain(single, {
    exitCode: ({ name }) => {
      switch (name) {
        case 'NotFound':
          return 4;
      }
      return name satisfies never;
    },
  });
  runMain(pair, {
    exitCode: ({ name }) => {
      switch (name) {
        case 'Gone':
          return 5;
        case 'NotFound':
          return 4;
      }
      return name satisfies never;
    },
  });
});

typeOnly(() => {
  runMain(single, {
    // @ts-expect-error the switch misses the name NotFound
    exitCode: ({ name }) => {
      switch (name) {
      }
      // @ts-expect-error NotFound is not handled, so name is not never
      return name satisfies never;
    },
  });
  runMain(pair, {
    // @ts-expect-error the switch misses the name NotFound
    exitCode: ({ name }) => {
      switch (name) {
        case 'Gone':
          return 5;
      }
      // @ts-expect-error NotFound is not handled, so name is not never
      return name satisfies never;
    },
  });
});

typeOnly(() => {
  // @ts-expect-error the op needs deps, and options carry none
  runMain(needsDeps);
  // @ts-expect-error the op needs deps, and the options hold other keys only
  runMain(needsDeps, { exitTimeout: 5 });
  runMain(needsDeps, { deps: { db: 'ok' } });
});

typeOnly(() => {
  // @ts-expect-error the handler takes one failure of two, so the op is refused
  runMain(pair, {
    exitCode: (failure: NotFound) => failure.id.length,
  });
});

typeOnly(() => {
  const started = runMain(single);
  expectEqual<typeof started, void>();
});
