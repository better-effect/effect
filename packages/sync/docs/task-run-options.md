# TaskRunOptions

The options of `TaskMap.run` and `TaskSlot.run`.

```dts
export interface TaskRunOptions {
    readonly ifBusy?: 'replace' | 'skip';
    readonly signal?: AbortSignal;
}
```

## Examples

No examples yet.
