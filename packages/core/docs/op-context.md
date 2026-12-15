# OpContext

No summary yet.

```dts
export interface OpContext<E, R> {
    readonly deps: R;
    readonly signal: AbortSignal;
    use<A>(sub: Op<A, E, R>): Promise<A>;
    fail(error: E): never;
    now(): number;
    sleep(ms: number, options?: SleepOptions): Promise<void>;
    yield(): Promise<void>;
    random(): number;
    readonly attempt: number;
    waitUntil(sub: Op<unknown, unknown, R>): void;
}
```

## Examples

No examples yet.
