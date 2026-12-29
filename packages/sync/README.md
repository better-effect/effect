# @better-effect/sync

Gates, channels, topics and semaphores that wait with an AbortSignal.

Status: in progress. `gate` and `channel` are available.

## Entry points

| Import path           | Contents                                                          |
| --------------------- | ----------------------------------------------------------------- |
| `@better-effect/sync` | `gate`, `GATE_DEFAULTS`, `Gate`, `GateOptions`, `GateWaitOptions` |
| `@better-effect/sync` | `channel`, `CHANNEL_DEFAULTS`, `Channel`, `Sender`, `Receiver`    |
| `@better-effect/sync` | `Item`, `Overflow`, `HandOff`, `ChannelOptions`, `CloseOptions`   |
| `@better-effect/sync` | `SendOptions`, `ReceiveOptions`, `TryReceiveAllOptions`           |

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
