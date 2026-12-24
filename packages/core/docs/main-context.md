# MainContext

The context fields that `runMain` gives to every op of the program.

```dts
export type MainContext = Omit<RunContext, 'signal' | 'shutdown' | 'waitUntil' | 'detachGraceMs'>;
```

## Examples

No examples yet.
