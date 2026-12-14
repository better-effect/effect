# Task

No summary yet.

```dts
export interface Task<A, E> {
    readonly done: Promise<Result<A, E>>;
    abort(reason?: unknown): void;
}
```

## Examples

No examples yet.
