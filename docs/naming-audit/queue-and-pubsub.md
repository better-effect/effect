# Naming audit: Queue, TxQueue, PubSub, TxPubSub

Part of the [naming audit](README.md). Rows: the Effect exports of these modules that become a better-effect API (disposition core, package or new-in-be). The column "Effect export" links to the migration page of the export.

99 rows: keep 93, keep (decided by the owner) 6, revert-candidate 0, revert (decided by the owner) 0, other owner decision 0, unclear 0. Kinds: same-name 9, rename 23, shape-change 40, merged 21, split 6.

Columns: ID (quote it in review comments); Effect export; better-effect name or shape; Kind; Rule (1 platform, 2 Effect, 3 Rust, 4 new name with a reason); Reason; Decision ids; Tag; Proposal or question.

## effect/PubSub

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| QPS-001 | [`PubSub.PubSub`](../migration/exports/effect/PubSub.md#PubSub) | `Topic<T>` from `topic<T>({ capacity, overflow, replay })` | rename | 4 | owner Q55: owner's choice, a short word from message-broker vocabulary | N-C10-02, DL-109, D-15, Q55 | **keep (decided Q55)** |  |
| QPS-002 | [`PubSub.Subscription`](../migration/exports/effect/PubSub.md#Subscription) | `Subscription<T>` (spec; Disposable, AsyncIterable) | same-name | 2 | same name and meaning; leaving is disposal (`using`) | N-C10-02, CC-05 | keep |  |
| QPS-003 | [`PubSub.bounded`](../migration/exports/effect/PubSub.md#bounded) | option `overflow: 'wait'` (default) on `topic({ capacity })` | shape-change | 4 | constructor variant became an option of the one constructor (one way per task) | N-C10-02, DL-109, D-15, DL-21 | keep |  |
| QPS-004 | [`PubSub.dropping`](../migration/exports/effect/PubSub.md#dropping) | option `overflow: 'drop'` on `topic()` | shape-change | 2 | variant became an option value; keeps Effect's word ('drop') | N-C10-02, DL-109, D-15 | keep |  |
| QPS-005 | [`PubSub.sliding`](../migration/exports/effect/PubSub.md#sliding) | option `overflow: 'slide'` on `topic()` | shape-change | 2 | variant became an option value; keeps Effect's word ('slide') | N-C10-02, DL-109, D-15 | keep |  |
| QPS-006 | [`PubSub.capacity`](../migration/exports/effect/PubSub.md#capacity) | `t.capacity` getter | same-name | 2 | same name and meaning | N-C10-02 | keep |  |
| QPS-007 | [`PubSub.size`](../migration/exports/effect/PubSub.md#size) | `sub.size` per subscription; `t.subscribers` count | split | 2 | no single shared buffer: per-subscriber `size` keeps Effect's word, subscriber count is a separate getter | N-C10-02 | keep |  |
| QPS-008 | [`PubSub.sizeUnsafe`](../migration/exports/effect/PubSub.md#sizeUnsafe) | `sub.size` (merged) | merged | 2 | no safe/unsafe pair: reading state is not an effect; survivor keeps Effect's `size` | DL-21, PC-031 | keep |  |
| QPS-009 | [`PubSub.isFull`](../migration/exports/effect/PubSub.md#isFull) | `sub.size >= t.capacity` | shape-change | 2 | predicate dropped; fullness is per subscriber, an expression over Effect-named getters | DL-21 | keep |  |
| QPS-010 | [`PubSub.isEmpty`](../migration/exports/effect/PubSub.md#isEmpty) | `sub.size === 0` | shape-change | 2 | predicate dropped; an expression over the `size` / `capacity` getters keeps Effect words | DL-21 | keep |  |
| QPS-011 | [`PubSub.shutdown`](../migration/exports/effect/PubSub.md#shutdown) | `close({ discard: true })` (merged) | merged | 1 | shutdown/end/interrupt merge into one `close`, the platform verb (WritableStream, WebSocket, MessagePort); immediate vs graceful is an option | N-C10-02, D-48 | keep |  |
| QPS-012 | [`PubSub.end`](../migration/exports/effect/PubSub.md#end) | `await t.publish(last)` then `t.close()` | shape-change | 1 | final-message-then-end is two calls; `close` is the platform verb | N-C10-02, D-48 | keep |  |
| QPS-013 | [`PubSub.endUnsafe`](../migration/exports/effect/PubSub.md#endUnsafe) | `t.tryPublish(last)` then `t.close()` | shape-change | 1 | non-waiting publish plus platform `close`; no safe/unsafe pair | N-C10-02, PC-031 | keep |  |
| QPS-014 | [`PubSub.isShutdown`](../migration/exports/effect/PubSub.md#isShutdown) | `closed` getter | rename | 1 | follows the `close` method; platform-style boolean (Node stream `closed`); no effect needed to read state | N-C10-02, D-48 | keep |  |
| QPS-015 | [`PubSub.isShutdownUnsafe`](../migration/exports/effect/PubSub.md#isShutdownUnsafe) | `t.closed` (merged) | merged | 1 | no safe/unsafe pair; follows the `close` method | N-C10-02, PC-031 | keep |  |
| QPS-016 | [`PubSub.awaitShutdown`](../migration/exports/effect/PubSub.md#awaitShutdown) | `done` promise property | rename | 4 | method became a promise property; `await` is a JS keyword and `done` is the same name core `Task` uses for "settles when finished" | N-C10-02 | keep |  |
| QPS-017 | [`PubSub.publish`](../migration/exports/effect/PubSub.md#publish) | `t.publish(value, signal)` | same-name | 2 | same name and meaning | N-C10-02 | keep |  |
| QPS-018 | [`PubSub.publishUnsafe`](../migration/exports/effect/PubSub.md#publishUnsafe) | `t.tryPublish(value)` | rename | 3 | non-waiting twin: `try` prefix (Rust try_send, PC-031); Effect's `Unsafe` means 'outside the runtime', a different idea | PC-031 | keep |  |
| QPS-019 | [`PubSub.publishAll`](../migration/exports/effect/PubSub.md#publishAll) | loop of `await t.publish(e, signal)` | shape-change | 2 | no batch variant; a `for` loop over `publish` (one way per task) | DL-21 | keep |  |
| QPS-020 | [`PubSub.subscribe`](../migration/exports/effect/PubSub.md#subscribe) | `t.subscribe()` returning a Disposable subscription | same-name | 2 | same name; scoped subscription becomes `using` | N-C10-02, CC-05 | keep |  |
| QPS-021 | [`PubSub.take`](../migration/exports/effect/PubSub.md#take) | `sub.receive(signal)` | rename | 3 | Rust channel vocabulary (send/receive); `take` already means "first n items" on streams (PC-022 `take(source, count)`), so reusing it would give one word two meanings | PC-022 | keep |  |
| QPS-022 | [`PubSub.takeAll`](../migration/exports/effect/PubSub.md#takeAll) | `sub.receive()` then `sub.drain()` | split | 3 | wait-for-one and take-the-rest are two primitives (receive + drain), no combined call | DL-21 | keep |  |
| QPS-023 | [`PubSub.takeUpTo`](../migration/exports/effect/PubSub.md#takeUpTo) | `sub.drain(n)` | rename | 3 | returns the buffered items without waiting; Rust `drain` idiom; JS `clear()` (Map/Set) returns nothing, so `clear` would misread |  | keep |  |
| QPS-024 | [`PubSub.takeBetween`](../migration/exports/effect/PubSub.md#takeBetween) | loop over `sub.receive` / `drain`, or stream `batch` | shape-change | 3 | combinator became a short loop over the two primitives, or the stream batching operator | DL-21 | keep |  |
| QPS-025 | [`PubSub.remaining`](../migration/exports/effect/PubSub.md#remaining) | `sub.size` (merged) | merged | 2 | no safe/unsafe pair: reading state is not an effect; survivor keeps Effect's `size` | DL-21, PC-031 | keep |  |
| QPS-026 | [`PubSub.remainingUnsafe`](../migration/exports/effect/PubSub.md#remainingUnsafe) | `sub.size` (merged) | merged | 2 | no safe/unsafe pair: reading state is not an effect; survivor keeps Effect's `size` | DL-21, PC-031 | keep |  |

## effect/Queue

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| QPS-027 | [`Queue.Enqueue`](../migration/exports/effect/Queue.md#Enqueue) | `Sender<T>` | rename | 3 | Rust mpsc `Sender`; pairs with the `channel` noun; Enqueue reads as a verb | DL-109, D-15, DL-34 | keep |  |
| QPS-028 | [`Queue.Dequeue`](../migration/exports/effect/Queue.md#Dequeue) | `Receiver<T>` (also AsyncIterable) | rename | 3 | Rust mpsc `Receiver`; pairs with the `channel` noun; Dequeue reads as a verb | DL-109, D-15, DL-34 | keep |  |
| QPS-029 | [`Queue.Queue`](../migration/exports/effect/Queue.md#Queue) | `Channel<T>` | rename | 3 | owner Q56: waiting, closing and backpressure are channel semantics (Rust mpsc, Go), and a JS queue reads as a plain FIFO array | DL-109, D-15, DL-34, Q56 | **keep (decided Q56)** |  |
| QPS-030 | [`Queue.make`](../migration/exports/effect/Queue.md#make) | `channel<T>({ capacity, overflow })` | shape-change | 3 | owner Q56: waiting, closing and backpressure are channel semantics (Rust mpsc, Go), and a JS queue reads as a plain FIFO array | DL-58, PC-118, D-15, Q56 | **keep (decided Q56)** |  |
| QPS-031 | [`Queue.bounded`](../migration/exports/effect/Queue.md#bounded) | option `overflow: 'wait'` (default) on `channel({ capacity })` | shape-change | 4 | constructor variant became an option of the one constructor (one way per task) | D-15, DL-109, DL-21 | keep |  |
| QPS-032 | [`Queue.sliding`](../migration/exports/effect/Queue.md#sliding) | option `overflow: 'slide'` on `channel()` | shape-change | 2 | variant became an option value; keeps Effect's word ('slide') | D-15 | keep |  |
| QPS-033 | [`Queue.dropping`](../migration/exports/effect/Queue.md#dropping) | option `overflow: 'drop'` on `channel()` | shape-change | 2 | variant became an option value; keeps Effect's word ('drop') | D-15 | keep |  |
| QPS-034 | [`Queue.offer`](../migration/exports/effect/Queue.md#offer) | `ch.send(value, signal)` | rename | 3 | owner Q56: waiting, closing and backpressure are channel semantics (Rust mpsc, Go), and a JS queue reads as a plain FIFO array | DL-109, D-15, DL-34, Q56 | **keep (decided Q56)** |  |
| QPS-035 | [`Queue.offerUnsafe`](../migration/exports/effect/Queue.md#offerUnsafe) | `ch.trySend(value)` | rename | 3 | non-waiting twin: `try` prefix (Rust try_send, PC-031); Effect's `Unsafe` means 'outside the runtime', a different idea | PC-031 | keep |  |
| QPS-036 | [`Queue.offerAll`](../migration/exports/effect/Queue.md#offerAll) | loop of `await ch.send(x, signal)` | shape-change | 3 | no batch variant; a `for` loop over `send` (one way per task) | DL-21 | keep |  |
| QPS-037 | [`Queue.offerAllUnsafe`](../migration/exports/effect/Queue.md#offerAllUnsafe) | loop/filter over `ch.trySend(x)` | shape-change | 3 | no batch variant; the leftover list is one `filter` over `trySend` | DL-21, PC-031 | keep |  |
| QPS-038 | [`Queue.end`](../migration/exports/effect/Queue.md#end) | `close()` (merged) | merged | 1 | graceful end merges into `close`, the platform verb; `discard` option for immediate | D-48 | keep |  |
| QPS-039 | [`Queue.endUnsafe`](../migration/exports/effect/Queue.md#endUnsafe) | `ch.close()` (merged) | merged | 1 | no safe/unsafe pair; `close` is already synchronous | PC-031, D-48 | keep |  |
| QPS-040 | [`Queue.interrupt`](../migration/exports/effect/Queue.md#interrupt) | `ch.close()` (merged) | merged | 1 | interrupt is fiber vocabulary (no fibers; abort is the BE word); here it is a graceful close | D-48 | keep |  |
| QPS-041 | [`Queue.shutdown`](../migration/exports/effect/Queue.md#shutdown) | `close({ discard: true })` (merged) | merged | 1 | shutdown/end/interrupt merge into one `close`, the platform verb (WritableStream, WebSocket, MessagePort); immediate vs graceful is an option | D-48 | keep |  |
| QPS-042 | [`Queue.shutdownUnsafe`](../migration/exports/effect/Queue.md#shutdownUnsafe) | `ch.close({ discard: true })` (merged) | merged | 1 | no safe/unsafe pair; platform `close` with `discard` | PC-031, D-48 | keep |  |
| QPS-043 | [`Queue.clear`](../migration/exports/effect/Queue.md#clear) | `ch.drain()` | rename | 3 | returns the buffered items without waiting; Rust `drain` idiom; JS `clear()` (Map/Set) returns nothing, so `clear` would misread |  | keep |  |
| QPS-044 | [`Queue.takeAll`](../migration/exports/effect/Queue.md#takeAll) | `ch.receive()` then `ch.drain()` | split | 3 | wait-for-one and take-the-rest are two primitives (receive + drain), no combined call | DL-21 | keep |  |
| QPS-045 | [`Queue.takeN`](../migration/exports/effect/Queue.md#takeN) | `ch.receive()` then `ch.drain(n - 1)` | split | 3 | composed from receive + drain; no count variant (one way per task) | DL-21 | keep |  |
| QPS-046 | [`Queue.takeBetween`](../migration/exports/effect/Queue.md#takeBetween) | loop over `ch.receive` / `drain`, or stream `batch` | shape-change | 3 | combinator became a short loop over the two primitives, or the stream batching operator | DL-21 | keep |  |
| QPS-047 | [`Queue.take`](../migration/exports/effect/Queue.md#take) | `ch.receive(signal)` | rename | 3 | Rust channel vocabulary (send/receive); `take` already means "first n items" on streams (PC-022 `take(source, count)`), so reusing it would give one word two meanings | PC-022 | keep |  |
| QPS-048 | [`Queue.poll`](../migration/exports/effect/Queue.md#poll) | `ch.tryReceive()` | rename | 3 | non-waiting twin with `try` prefix (Rust try_recv, PC-031); `poll` reads as busy polling in JS and as Future::poll in Rust; `undefined` replaces Option | PC-031 | keep |  |
| QPS-049 | [`Queue.takeUnsafe`](../migration/exports/effect/Queue.md#takeUnsafe) | `ch.tryReceive()` | merged | 3 | non-waiting twin with `try` prefix (Rust try_recv, PC-031); `poll` reads as busy polling in JS and as Future::poll in Rust; `undefined` replaces Option | PC-031 | keep |  |
| QPS-050 | [`Queue.await`](../migration/exports/effect/Queue.md#await) | `done` promise property | rename | 4 | method became a promise property; `await` is a JS keyword and `done` is the same name core `Task` uses for "settles when finished" |  | keep |  |
| QPS-051 | [`Queue.size`](../migration/exports/effect/Queue.md#size) | `ch.size` getter | same-name | 2 | same name and meaning |  | keep |  |
| QPS-052 | [`Queue.isFull`](../migration/exports/effect/Queue.md#isFull) | `ch.size >= ch.capacity` | shape-change | 2 | predicate dropped; an expression over the `size` / `capacity` getters keeps Effect words | DL-21 | keep |  |
| QPS-053 | [`Queue.sizeUnsafe`](../migration/exports/effect/Queue.md#sizeUnsafe) | `ch.size` (merged) | merged | 2 | no safe/unsafe pair: reading state is not an effect; survivor keeps Effect's `size` | DL-21, PC-031 | keep |  |
| QPS-054 | [`Queue.isFullUnsafe`](../migration/exports/effect/Queue.md#isFullUnsafe) | `ch.size >= ch.capacity` | shape-change | 2 | predicate dropped; an expression over the `size` / `capacity` getters keeps Effect words | DL-21 | keep |  |
| QPS-055 | [`Queue.into`](../migration/exports/effect/Queue.md#into) | `group.spawn(...)` producer + `finally ch.close()` | shape-change | 3 | combinator became a scope child plus `close`; `spawn` is Rust's name | Q-C10-03, D-06 | keep |  |

## effect/TxPubSub

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| QPS-056 | [`TxPubSub.TxPubSub`](../migration/exports/effect/TxPubSub.md#TxPubSub) | `Topic<T>` from `topic<T>({ capacity, overflow, replay })` | merged | 4 | owner Q55: owner's choice, a short word from message-broker vocabulary | N-C10-02, DL-109, D-15, Q55 | **keep (decided Q55)** |  |
| QPS-057 | [`TxPubSub.bounded`](../migration/exports/effect/TxPubSub.md#bounded) | option `overflow: 'wait'` (default) on `topic({ capacity })` | shape-change | 4 | constructor variant became an option of the one constructor (one way per task) | N-C10-02, DL-109, D-15, DL-21 | keep |  |
| QPS-058 | [`TxPubSub.dropping`](../migration/exports/effect/TxPubSub.md#dropping) | option `overflow: 'drop'` on `topic()` | shape-change | 2 | variant became an option value; keeps Effect's word ('drop') | N-C10-02, DL-109, D-15 | keep |  |
| QPS-059 | [`TxPubSub.sliding`](../migration/exports/effect/TxPubSub.md#sliding) | option `overflow: 'slide'` on `topic()` | shape-change | 2 | variant became an option value; keeps Effect's word ('slide') | N-C10-02, DL-109, D-15 | keep |  |
| QPS-060 | [`TxPubSub.capacity`](../migration/exports/effect/TxPubSub.md#capacity) | `t.capacity` getter | same-name | 2 | same name and meaning | N-C10-02 | keep |  |
| QPS-061 | [`TxPubSub.size`](../migration/exports/effect/TxPubSub.md#size) | `sub.size` (per subscription) | shape-change | 2 | no shared buffer; per-subscriber count keeps Effect's word | N-C10-02 | keep |  |
| QPS-062 | [`TxPubSub.isEmpty`](../migration/exports/effect/TxPubSub.md#isEmpty) | `sub.size === 0` | shape-change | 2 | predicate dropped; an expression over the `size` / `capacity` getters keeps Effect words | DL-21 | keep |  |
| QPS-063 | [`TxPubSub.isNonEmpty`](../migration/exports/effect/TxPubSub.md#isNonEmpty) | `sub.size > 0` | shape-change | 2 | predicate dropped; an expression over the `size` / `capacity` getters keeps Effect words | DL-21 | keep |  |
| QPS-064 | [`TxPubSub.isFull`](../migration/exports/effect/TxPubSub.md#isFull) | `sub.size >= t.capacity` | shape-change | 2 | predicate dropped; an expression over the `size` / `capacity` getters keeps Effect words | DL-21 | keep |  |
| QPS-065 | [`TxPubSub.isShutdown`](../migration/exports/effect/TxPubSub.md#isShutdown) | `closed` getter | rename | 1 | follows the `close` method; platform-style boolean (Node stream `closed`); no effect needed to read state | N-C10-02, D-48 | keep |  |
| QPS-066 | [`TxPubSub.publish`](../migration/exports/effect/TxPubSub.md#publish) | `t.publish(value, signal)` | same-name | 2 | same name and meaning | N-C10-02 | keep |  |
| QPS-067 | [`TxPubSub.publishAll`](../migration/exports/effect/TxPubSub.md#publishAll) | loop of `await t.publish(e, signal)` | shape-change | 2 | no batch variant; a `for` loop over `publish` (one way per task) | DL-21 | keep |  |
| QPS-068 | [`TxPubSub.subscribe`](../migration/exports/effect/TxPubSub.md#subscribe) | `t.subscribe()` with `using` | same-name | 2 | same name; unsubscribes on disposal | N-C10-02, CC-05 | keep |  |
| QPS-069 | [`TxPubSub.acquireSubscriber`](../migration/exports/effect/TxPubSub.md#acquireSubscriber) | `t.subscribe()` (merged) | merged | 2 | acquire/release pair becomes one Disposable subscription; survivor keeps Effect's `subscribe` | N-C10-02, CC-05 | keep |  |
| QPS-070 | [`TxPubSub.releaseSubscriber`](../migration/exports/effect/TxPubSub.md#releaseSubscriber) | `sub[Symbol.dispose]()` (implicit with `using`) | shape-change | 1 | release is platform disposal | CC-05 | keep |  |
| QPS-071 | [`TxPubSub.shutdown`](../migration/exports/effect/TxPubSub.md#shutdown) | `close({ discard: true })` (merged) | merged | 1 | shutdown/end/interrupt merge into one `close`, the platform verb (WritableStream, WebSocket, MessagePort); immediate vs graceful is an option | N-C10-02, D-48 | keep |  |
| QPS-072 | [`TxPubSub.awaitShutdown`](../migration/exports/effect/TxPubSub.md#awaitShutdown) | `done` promise property | rename | 4 | method became a promise property; `await` is a JS keyword and `done` is the same name core `Task` uses for "settles when finished" | N-C10-02 | keep |  |

## effect/TxQueue

| ID | Effect export | better-effect | Kind | Rule | Reason | Decision | Tag | Proposal or question |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| QPS-073 | [`TxQueue.State`](../migration/exports/effect/TxQueue.md#State) | `ch.closed` + `ch.size` getters | shape-change | 1 | three-state union derived from two getters; `closed` follows platform `close` | D-48 | keep |  |
| QPS-074 | [`TxQueue.TxEnqueue`](../migration/exports/effect/TxQueue.md#TxEnqueue) | `Sender<T>` (merged with Queue.Enqueue) | merged | 3 | Rust mpsc `Sender`; no transactional twin (no STM) | DL-109, D-15, DL-34 | keep |  |
| QPS-075 | [`TxQueue.TxDequeue`](../migration/exports/effect/TxQueue.md#TxDequeue) | `Receiver<T>` (merged with Queue.Dequeue) | merged | 3 | Rust mpsc `Receiver`; no transactional twin (no STM) | DL-109, D-15, DL-34 | keep |  |
| QPS-076 | [`TxQueue.TxQueue`](../migration/exports/effect/TxQueue.md#TxQueue) | `Channel<T>` (merged with Queue) | merged | 3 | Rust `channel`; Tx prefix dropped because there is no STM; same type as Queue | DL-109, D-15, DL-34 | keep |  |
| QPS-077 | [`TxQueue.bounded`](../migration/exports/effect/TxQueue.md#bounded) | option `overflow: 'wait'` (default) on `channel({ capacity })` | shape-change | 4 | constructor variant became an option of the one constructor (one way per task) | D-15, DL-109, DL-21 | keep |  |
| QPS-078 | [`TxQueue.dropping`](../migration/exports/effect/TxQueue.md#dropping) | option `overflow: 'drop'` on `channel()` | shape-change | 2 | variant became an option value; keeps Effect's word ('drop') | D-15 | keep |  |
| QPS-079 | [`TxQueue.sliding`](../migration/exports/effect/TxQueue.md#sliding) | option `overflow: 'slide'` on `channel()` | shape-change | 2 | variant became an option value; keeps Effect's word ('slide') | D-15 | keep |  |
| QPS-080 | [`TxQueue.offer`](../migration/exports/effect/TxQueue.md#offer) | `ch.send(value, signal)` | rename | 3 | owner Q56: waiting, closing and backpressure are channel semantics (Rust mpsc, Go), and a JS queue reads as a plain FIFO array | DL-109, D-15, DL-34, Q56 | **keep (decided Q56)** |  |
| QPS-081 | [`TxQueue.offerAll`](../migration/exports/effect/TxQueue.md#offerAll) | loop of `await ch.send(x, signal)` | shape-change | 3 | no batch variant; a `for` loop over `send` (one way per task) | DL-21 | keep |  |
| QPS-082 | [`TxQueue.take`](../migration/exports/effect/TxQueue.md#take) | `ch.receive(signal)` | rename | 3 | Rust channel vocabulary (send/receive); `take` already means "first n items" on streams (PC-022 `take(source, count)`), so reusing it would give one word two meanings | PC-022 | keep |  |
| QPS-083 | [`TxQueue.poll`](../migration/exports/effect/TxQueue.md#poll) | `ch.tryReceive()` | rename | 3 | non-waiting twin with `try` prefix (Rust try_recv, PC-031); `poll` reads as busy polling in JS and as Future::poll in Rust; `undefined` replaces Option | PC-031 | keep |  |
| QPS-084 | [`TxQueue.takeAll`](../migration/exports/effect/TxQueue.md#takeAll) | `ch.receive()` then `ch.drain()` | split | 3 | wait-for-one and take-the-rest are two primitives (receive + drain), no combined call | DL-21 | keep |  |
| QPS-085 | [`TxQueue.takeN`](../migration/exports/effect/TxQueue.md#takeN) | `ch.receive()` then `ch.drain(n - 1)` | split | 3 | composed from receive + drain; no count variant (one way per task) | DL-21 | keep |  |
| QPS-086 | [`TxQueue.takeBetween`](../migration/exports/effect/TxQueue.md#takeBetween) | loop over `ch.receive` / `drain`, or stream `batch` | shape-change | 3 | combinator became a short loop over the two primitives, or the stream batching operator | DL-21 | keep |  |
| QPS-087 | [`TxQueue.size`](../migration/exports/effect/TxQueue.md#size) | `ch.size` getter | same-name | 2 | same name and meaning |  | keep |  |
| QPS-088 | [`TxQueue.isEmpty`](../migration/exports/effect/TxQueue.md#isEmpty) | `ch.size === 0` | shape-change | 2 | predicate dropped; an expression over the `size` / `capacity` getters keeps Effect words | DL-21 | keep |  |
| QPS-089 | [`TxQueue.isNonEmpty`](../migration/exports/effect/TxQueue.md#isNonEmpty) | `ch.size > 0` | shape-change | 2 | predicate dropped; an expression over the `size` / `capacity` getters keeps Effect words | DL-21 | keep |  |
| QPS-090 | [`TxQueue.isFull`](../migration/exports/effect/TxQueue.md#isFull) | `ch.size >= ch.capacity` | shape-change | 2 | predicate dropped; an expression over the `size` / `capacity` getters keeps Effect words | DL-21 | keep |  |
| QPS-091 | [`TxQueue.interrupt`](../migration/exports/effect/TxQueue.md#interrupt) | `ch.close()` (merged) | merged | 1 | interrupt is fiber vocabulary; here a graceful close with the platform verb | D-48 | keep |  |
| QPS-092 | [`TxQueue.end`](../migration/exports/effect/TxQueue.md#end) | `close()` (merged) | merged | 1 | graceful end merges into `close`, the platform verb; `discard` option for immediate | D-48 | keep |  |
| QPS-093 | [`TxQueue.clear`](../migration/exports/effect/TxQueue.md#clear) | `ch.drain()` | rename | 3 | returns the buffered items without waiting; Rust `drain` idiom; JS `clear()` (Map/Set) returns nothing, so `clear` would misread |  | keep |  |
| QPS-094 | [`TxQueue.shutdown`](../migration/exports/effect/TxQueue.md#shutdown) | `close({ discard: true })` (merged) | merged | 1 | shutdown/end/interrupt merge into one `close`, the platform verb (WritableStream, WebSocket, MessagePort); immediate vs graceful is an option | D-48 | keep |  |
| QPS-095 | [`TxQueue.isOpen`](../migration/exports/effect/TxQueue.md#isOpen) | `!ch.closed` | shape-change | 1 | predicate dropped; negation of the platform-style `closed` getter | D-48 | keep |  |
| QPS-096 | [`TxQueue.isClosing`](../migration/exports/effect/TxQueue.md#isClosing) | `ch.closed && ch.size > 0` | shape-change | 1 | state predicate becomes an expression over `closed` and `size` | D-48 | keep |  |
| QPS-097 | [`TxQueue.isDone`](../migration/exports/effect/TxQueue.md#isDone) | `ch.closed && ch.size === 0` | shape-change | 1 | state predicate becomes an expression; `await ch.done` to wait for it | D-48 | keep |  |
| QPS-098 | [`TxQueue.isShutdown`](../migration/exports/effect/TxQueue.md#isShutdown) | `closed` getter | rename | 1 | follows the `close` method; platform-style boolean (Node stream `closed`); no effect needed to read state | D-48 | keep |  |
| QPS-099 | [`TxQueue.awaitCompletion`](../migration/exports/effect/TxQueue.md#awaitCompletion) | `done` promise property | rename | 4 | method became a promise property; `await` is a JS keyword and `done` is the same name core `Task` uses for "settles when finished" |  | keep |  |

Inconsistencies found while auditing this group: 7, listed under "queue-and-pubsub" in the [inconsistency files](README.md#inconsistencies).
