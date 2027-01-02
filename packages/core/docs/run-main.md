# runMain

Runs one op as the whole program and sets the process exit code.

```dts
export declare function runMain<A, E, R>(main: Op<A, E, R>, ...args: MainArgs<A, E, R>): void;
```

## Examples

`runMain` runs one op as the whole program. It handles termination signals, shuts down in a fixed order and sets the process exit code. It returns `undefined` at once, so a program entry needs no `await` and no promise handler.

### Options

| Option        | Default                    | What it does                                                                                                       |
| ------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `deps`        | none                       | The deps of the op. Required when the op needs deps.                                                               |
| `context`     | none                       | Context fields for every op: `runHook`, `clock`, `random`, `attempt`. `runMain` keeps its own signal and shutdown. |
| `exitCode`    | `1` for every failure      | Maps a failure to an exit code from 0 to 255.                                                                      |
| `report`      | prints a failure or defect | Gets the final result once. `false` prints nothing.                                                                |
| `onShutdown`  | none                       | Runs after the op ends and before the deps are disposed.                                                           |
| `exitTimeout` | `DEFAULT_EXIT_TIMEOUT`     | The most time in ms that the shutdown may take. `Infinity` is allowed.                                             |
| `signals`     | `DEFAULT_SIGNALS`          | The signals that stop the program. An empty list adds no listener.                                                 |

`DEFAULT_SIGNALS` is `['SIGINT', 'SIGTERM']`. `DEFAULT_EXIT_TIMEOUT` is `10000`.

`signals` takes two forms, which differ in how long the listeners stay:

- An array keeps its listeners until the shutdown ends.
- `{ once: [...] }` removes all the listeners of this call when the first of its signals arrives, before the op is aborted. The host then handles a later signal by its normal rules: with no other listener, the process ends at once. Listeners that other code added stay.

### Exit codes

- An ok result exits with 0.
- A failure exits with the value of `exitCode`, or with 1 when there is no `exitCode`.
- A defect exits with 1. `exitCode` is not called.
- When the final result is `aborted` after a signal and reporting succeeds, `runMain` sets the exit code to 128 plus the number of the first signal received. SIGINT gives 130 and SIGTERM gives 143.
- If `report` throws, the exit code is 1.
- An `exitCode` that throws or returns a value outside 0 to 255 prints the problem once and exits with 1.

### Shutdown order

After the op ends, or after the first signal, `runMain` does these steps. The whole shutdown must end within `exitTimeout`.

1. It aborts the op on a signal.
2. It waits for the run to end.
3. It calls `onShutdown`.
4. It disposes the deps with `Symbol.asyncDispose`, or else `Symbol.dispose`.
5. It calls `report`.
6. It sets the exit code.

A throw in `onShutdown` or in a disposal makes the result a defect. The next steps still run. When the time is up, the result is a defect with a `TimeoutLimitError`, and the process exits at once.

### Switch on `name`

The example switches on `name`, not on the failure. TypeScript does not narrow an object type that is not a union, so `failure satisfies never` does not compile for an op with one failure. The `name` form compiles for one failure and for many. It fails to compile when a failure has no case.

```ts exit=78
import { NamedError, op, runMain } from '@better-effect/core';

class ConfigInvalid extends NamedError('ConfigInvalid')<{ readonly path: string }> {}

const cli = op<{ errors: ConfigInvalid }>('cli')(async (context) => {
  await Promise.resolve();
  return context.fail(new ConfigInvalid({ path: 'app.json' }));
});

runMain(cli, {
  exitCode: ({ name }) => {
    switch (name) {
      case 'ConfigInvalid':
        return 78;
    }
    return name satisfies never;
  },
  exitTimeout: 10_000,
  signals: { once: ['SIGINT', 'SIGTERM'] },
});
```
