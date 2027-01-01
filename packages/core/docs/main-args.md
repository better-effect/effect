# MainArgs

The arguments of `runMain` after the op, with required options when the op needs deps.

```dts
export type MainArgs<A, E, R> = {} extends R ? [
    options?: MainOptions<A, E, R>
] : [
    options: MainOptions<A, E, R> & {
        readonly deps: R;
    }
];
```

## Examples

`MainArgs<Value, Failure, Dependencies>` is the type of the arguments that follow the op in a `runMain` call. If the op needs dependencies, pass an options object with `deps`. Otherwise, you can omit the options. The `start` function forwards these arguments to `runMain`.

```ts
import { op, runMain } from '@better-effect/core';
import type { MainArgs, Op } from '@better-effect/core';

function start<Value, Failure, Dependencies>(
  main: Op<Value, Failure, Dependencies>,
  ...mainArguments: MainArgs<Value, Failure, Dependencies>
): void {
  runMain(main, ...mainArguments);
}

const hello = op('hello')(async () => 'hello');

const serve = op<{ deps: { port: number } }>('serve')(async (context) => context.deps.port);

const missingDeps = (): void => {
  // @ts-expect-error -- serve needs deps, so the options with deps are required
  start(serve);
};

start(hello);
start(serve, { deps: { port: 8080 }, report: false });

export { missingDeps };
```
