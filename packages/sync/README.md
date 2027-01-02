# @better-effect/sync

Gates, channels, topics and semaphores that wait with an AbortSignal.

Status: in progress. `gate`, `channel`, `topic`, `semaphore`, `taskMap` and `taskSlot` are available.

## Entry points

| Import path           | Contents                                                          |
| --------------------- | ----------------------------------------------------------------- |
| `@better-effect/sync` | `gate`, `GATE_DEFAULTS`, `Gate`, `GateOptions`, `GateWaitOptions` |
| `@better-effect/sync` | `channel`, `CHANNEL_DEFAULTS`, `Channel`, `Sender`, `Receiver`    |
| `@better-effect/sync` | `Item`, `Overflow`, `HandOff`, `ChannelOptions`, `CloseOptions`   |
| `@better-effect/sync` | `SendOptions`, `ReceiveOptions`, `TryReceiveAllOptions`           |
| `@better-effect/sync` | `topic`, `TOPIC_DEFAULTS`, `Topic`, `Subscription`                |
| `@better-effect/sync` | `TopicOptions`, `PublishOptions`                                  |
| `@better-effect/sync` | `taskMap`, `taskSlot`, `DEFAULT_IF_BUSY`, `TaskMap`, `TaskSlot`   |
| `@better-effect/sync` | `TaskRunOptions`, `WhenEmptyOptions`                              |
| `@better-effect/sync` | `semaphore`, `DEFAULT_PERMITS`, `Semaphore`                       |
| `@better-effect/sync` | `Permit`, `AcquireOptions`                                        |

## Channel

`channel(capacity)` is a bounded work queue. A producer sends jobs, and each job goes to one consumer.

```ts
import { channel } from '@better-effect/sync';

const jobs = channel<string>(2);

async function produce(): Promise<void> {
  try {
    for (const job of ['first', 'second', 'third']) await jobs.send(job);
  } finally {
    jobs.close({ reason: 'batch finished' });
  }
}

async function work(): Promise<void> {
  for await (const job of jobs) console.log(job);
}

await Promise.all([produce(), work(), work()]);
```

- The capacity is required. With capacity 0, a send and a receive must meet.
- `overflow` says what a full queue does: `wait` (the default) holds the send, `drop` refuses the new item, and `slide` removes the oldest item.
- `close` keeps the queued items and the sends that already wait. A new send resolves `false`.
- `close({ discard: true })` removes the queued items and ends each waiting send with `false`, also after an earlier close.
- The first close sets `closeReason`. A later close does not change it.
- At the end, `receive` resolves `undefined` and `done` resolves. `null` is an item. `undefined` is not, and a send of it is a `TypeError`.
- To cancel a read or a send, give its `signal`. To cancel a consumer loop, call `receive({ signal })` in the loop.
- A waiting receiver takes the first send at once. `handOff: 'newest'` is **for migrated Effect code only** and needs capacity 0 and `slide`: later sends replace the item until the receiver resumes.

## Topic

`topic(capacity)` is a bounded broadcast. Each message goes to every subscription. Here a dashboard that opens late shows the last price at once.

```ts
import { topic } from '@better-effect/sync';

const prices = topic<number>(64, { overflow: 'slide', replay: 1 });
await prices.publish(101);

using dashboard = prices.subscribe();
prices.close({ reason: 'deploy' });
for await (const price of dashboard) console.log(price);
```

- The capacity is required, counts for each subscription, and is at least 1.
- With `wait` (the default), one slow or forgotten subscription holds every publish, so subscribe with `using`.
- `drop` returns `false` only when no subscription had room. `slide` removes the oldest message of a full subscription.
- `replay` comes on top of the capacity.
- A subscriber that awaits `publish` on its own full `wait` topic waits for itself. Use `tryPublish` there.
- `close` works as on a channel. A subscription made after it has already ended.

## Semaphore

`semaphore(capacity)` shares a number of permits. Here a partner API allows two requests at once.

```ts
import { semaphore } from '@better-effect/sync';

const partner = semaphore(2);

async function send(job: string): Promise<void> {
  using permit = await partner.acquire();
  console.log(job, permit.permits);
}

await Promise.all([send('first'), send('second'), send('third')]);
```

- Waiters are served in arrival order, so a large request at the head holds back smaller ones.
- A permit returns on every end of the block.
- The capacity and `permits` are positive integers.
- A smaller `resize` stops no holder.
- A request that waits and is above the new capacity waits until a later `resize` or an abort, so give it a `signal`.

## Task map and task slot

`taskMap(scope)` runs one task per key in a scope, and `taskSlot(scope)` runs one task. Here each search aborts the one before it.

```ts
import { op, run, scope } from '@better-effect/kernel';
import { taskSlot } from '@better-effect/sync';

const search = (query: string) => op('search')(async () => `results for ${query}`);

await run(
  scope(async (s) => {
    using slot = taskSlot(s);
    slot.run(search('ca'));
    await slot.run(search('cat')).done;
  }),
);
```

- A typed failure of a task fails the scope. To keep a failure as a value, use `settle` in the task.
- `run` replaces a running task by default. `ifBusy: 'skip'` keeps it.
- The scope waits for a replaced task at its exit.
- A task that did not start has a handle that ends as `aborted`.
- A key stays busy until its task has ended, so `skip` starts nothing during a cleanup.
- `delete(key, reason?)` aborts the current task of the key and returns `true` at once. It returns `false` when the key has no task. It does not wait for the cleanup.
- To wait for a deleted task, save `get(key)` before you delete and await its `done`. `abort()` and `whenEmpty()` wait for running and replaced tasks.
- A task that awaits `abort()` of its own container waits for itself and does not end.
