# semaphore

## `semaphore`

Makes a semaphore with the given number of permits.

```dts
export declare const semaphore: (capacity: number) => Semaphore;
```

## `Semaphore`

Shares a number of permits and serves waiting callers in arrival order.

```dts
export interface Semaphore {
    readonly acquire: (options?: AcquireOptions) => Promise<Permit>;
    readonly available: number;
    readonly resize: (capacity: number) => void;
}
```

## Examples

No examples yet.
