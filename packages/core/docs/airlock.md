# airlock

## `airlock`

No summary yet.

```dts
export declare function airlock<E>(options: AirlockOptions<E>): Airlock<E>;
```

## `Airlock`

No summary yet.

```dts
export type Airlock<E> = <A>(call: (signal: AbortSignal) => PromiseLike<A> | A) => Op<A, E>;
```

## Examples

No examples yet.
