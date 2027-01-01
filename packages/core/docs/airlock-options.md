# AirlockOptions

The options of `airlock`: how it classifies a thrown value, which failures it retries, how often and how far apart, and the `abandonOnAbort` option (default: `false`) for abandoning a pending call on abort.

```dts
export type AirlockOptions<E> = AirlockBaseOptions<E> & {
    readonly abandonOnAbort?: boolean;
    readonly retryOnError?: RetryOnError<NoInfer<E>> | false;
    readonly times?: number;
} & RetryDelay<NoInfer<E>>;
```

## Examples

With `abandonOnAbort: true`, an abort of the run ends the wait for a pending call at once, with the reason of the abort. The call itself goes on, and its side effects are not undone. In this sample the run ends before the answer arrives.

```ts
import { strict as assert } from 'node:assert';
import { airlock, run } from '@better-effect/core';

const answer = Promise.withResolvers<string>();
const started = Promise.withResolvers<undefined>();
const foreign = airlock({
  classify: (cause: unknown) => ({ name: 'ForeignError' as const, cause }),
  abandonOnAbort: true,
});
const load = foreign(async () => {
  started.resolve(undefined);
  return answer.promise;
});

const controller = new AbortController();
const running = run(load, {}, { signal: controller.signal });
await started.promise;
controller.abort('client left');

assert.deepEqual(await running, { kind: 'aborted', reason: 'client left' });
answer.resolve('late');
```

A standalone `decode` or `encode` of `@better-effect/schema` also returns on abort. Inside `race`, `any`, `all`, `allSettled` or a scope that spawned the child, the owner waits for the pending validator or encoder before it returns. `race`, `any`, `all` and `allSettled` have no limit for this wait: a call that never settles keeps them pending without end.

A scope can limit its own wait with `abandonAfter`. When the time is up, it reports the defect `AbandonedWork`. A standalone `timeout` is different: it returns the failure `TimeoutLimitError` at its deadline, and the call goes on.

```ts
import { strict as assert } from 'node:assert';
import { AbandonedWork, airlock, run, scope, timeout } from '@better-effect/core';

interface ForeignError {
  readonly name: 'ForeignError';
  readonly cause: unknown;
}

const foreign = airlock({
  classify: (cause: unknown): ForeignError => ({ name: 'ForeignError', cause }),
  abandonOnAbort: true,
});
const started = Promise.withResolvers<undefined>();
const stuck = foreign(async () => {
  started.resolve(undefined);
  return Promise.withResolvers<string>().promise;
});

const parent = scope<string, ForeignError>(
  async (group) => {
    group.spawn(stuck);
    await started.promise;
    return 'done';
  },
  { onExit: 'abort', abandonAfter: 10 },
);

assert.deepEqual(await run(parent), {
  kind: 'defect',
  defect: new AbandonedWork({ names: ['airlock'], ms: 10 }),
});

const late = await run(timeout(stuck, 10));
assert.ok(late.kind === 'failure');
assert.equal(late.error.name, 'TimeoutLimitError');
```
