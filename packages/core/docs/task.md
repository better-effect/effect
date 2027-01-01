# Task

A child that a scope started: the promise of its result and a function that aborts it.

```dts
export interface Task<A, E> {
    readonly done: Promise<Result<A, E>>;
    readonly abort: (reason?: unknown) => void;
}
```

## Examples

No examples yet.
