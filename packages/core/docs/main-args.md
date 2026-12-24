# MainArgs

The rest arguments of runMain: the options are optional when the program needs no deps.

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

`MainArgs<A, E, R>` is the type of the arguments of `runMain` after the op. When the op needs no deps, the options are optional. When the op needs deps `R`, the options are required and must hold `deps`. Use it to forward the arguments of `runMain` from a function of your own.

```ts
import { op, runMain } from '@better-effect/core';
import type { MainArgs, Op } from '@better-effect/core';

function start<Value, Failure, Dependencies>(main: Op<Value, Failure, Dependencies>, ...args: MainArgs<Value, Failure, Dependencies>): void {
  runMain(main, ...args);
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
