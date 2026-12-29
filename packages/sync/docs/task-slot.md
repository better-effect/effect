# taskSlot

## `taskSlot`

Makes a task slot that starts its task in the given scope.

```dts
export declare const taskSlot: <E, R>(scope: Scope<E, R>) => TaskSlot<E, R>;
```

## `TaskSlot`

Runs one task at a time in a scope and aborts it when its block ends.

```dts
export interface TaskSlot<E, R> extends Disposable {
    readonly run: <A>(target: Op<A, E, R>, options?: TaskRunOptions) => Task<A, E>;
    readonly current: Task<unknown, E> | undefined;
    readonly abort: (reason?: unknown) => Promise<void>;
    readonly whenEmpty: (options?: WhenEmptyOptions) => Promise<void>;
}
```

## Examples

No examples yet.
