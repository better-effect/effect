# InputOf

The type of the dependencies that a factory reads.

```dts
export type InputOf<Fn> = Fn extends (deps: infer In, ...rest: never[]) => unknown ? In : never;
```

## Examples

No examples yet.
