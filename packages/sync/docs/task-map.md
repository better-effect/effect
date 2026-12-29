# taskMap

## `taskMap`

Makes a task map that starts its tasks in the given scope.

```dts
export declare const taskMap: <E, R>(scope: Scope<E, R>) => TaskMap<E, R>;
```

## `TaskMap`

Runs one task per key in a scope and aborts the running tasks when its block ends.

```dts
export interface TaskMap<E, R> extends Disposable {
    readonly run: <A>(key: PropertyKey, target: Op<A, E, R>, options?: TaskRunOptions) => Task<A, E>;
    readonly get: (key: PropertyKey) => Task<unknown, E> | undefined;
    readonly has: (key: PropertyKey) => boolean;
    readonly delete: (key: PropertyKey, reason?: unknown) => Promise<void>;
    readonly size: number;
    readonly abort: (reason?: unknown) => Promise<void>;
    readonly whenEmpty: (options?: WhenEmptyOptions) => Promise<void>;
}
```

## Examples

No examples yet.
