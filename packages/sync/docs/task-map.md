# taskMap

## `taskMap`

Makes a task map that starts its tasks in the given scope.

```dts
export declare function taskMap<E, R>(scope: Scope<E, R>): TaskMap<E, R>;
```

## `TaskMap`

Runs one task per key in a scope and aborts the running tasks when its block ends.

```dts
export interface TaskMap<E, R> extends Disposable {
    readonly run: <A>(key: PropertyKey, target: Op<A, E, R>, options?: TaskRunOptions) => Task<A, E>;
    readonly get: (key: PropertyKey) => Task<unknown, E> | undefined;
    readonly has: (key: PropertyKey) => boolean;
    readonly delete: (key: PropertyKey, reason?: unknown) => boolean;
    readonly size: number;
    readonly abort: (reason?: unknown) => Promise<void>;
    readonly whenEmpty: (options?: WhenEmptyOptions) => Promise<void>;
}
```

## Examples

Two uploads run by file name. A typed failure of one fails the scope, and the scope aborts the other.

```ts
import { strict as assert } from 'node:assert';
import { op, run, scope } from '@better-effect/kernel';
import { taskMap } from '@better-effect/sync';

const aborted: string[] = [];

const report = op<{ errors: 'too large' }>('upload-report')(async (ctx) => {
  ctx.signal.addEventListener('abort', () => aborted.push('report.pdf'), { once: true });
  await ctx.sleep(1000);
  return 'report.pdf';
});

const video = op<{ errors: 'too large' }>('upload-video')(async (ctx) => {
  await ctx.sleep(5);
  return ctx.fail('too large');
});

const outcome = await run(
  scope<string, 'too large'>(async (s) => {
    using uploads = taskMap(s);
    uploads.run('report.pdf', report);
    uploads.run('video.mp4', video);
    await uploads.whenEmpty();
    return 'done';
  }),
);

assert.ok(outcome.kind === 'failure');
assert.equal(outcome.error, 'too large');
assert.deepEqual(aborted, ['report.pdf']);
```

A user cancels one upload by its file name. `delete` tells at once whether the upload was there, and the saved handle waits for its end.

```ts
import { strict as assert } from 'node:assert';
import { op, run, scope } from '@better-effect/kernel';
import { taskMap } from '@better-effect/sync';

const upload = op('upload-file')(async (ctx) => {
  await ctx.sleep(1000);
  return 'sent';
});

const outcome = await run(
  scope(async (s) => {
    using uploads = taskMap(s);
    const report = uploads.run('report.pdf', upload);
    assert.equal(uploads.delete('report.pdf', 'canceled by the user'), true);
    assert.equal(uploads.delete('photo.png'), false);
    return await report.done;
  }),
);

assert.ok(outcome.kind === 'ok');
assert.deepEqual(outcome.value, { kind: 'aborted', reason: 'canceled by the user' });
```
