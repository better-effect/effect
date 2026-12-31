# airlock

## `airlock`

Makes a function that turns a call that can throw or reject into an op, and retries the failures that the options select.

```dts
export declare function airlock<E>(options: AirlockOptions<E>): Airlock<E>;
```

## `Airlock`

The function that `airlock` returns: it turns a call that can throw or reject into an op with typed failures.

```dts
export type Airlock<E> = <A>(call: (signal: AbortSignal) => PromiseLike<A> | A) => Op<A, E>;
```

## Examples

To parse JSON or to wrap another synchronous call, use [`airlockSync`](./airlock-sync.md).
