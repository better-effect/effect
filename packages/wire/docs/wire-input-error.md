# WireInputError

The type that `wire` returns when the factories do not fit together: its value names the keys of the wrong factories.

```dts
export interface WireInputError<K> {
    readonly "wire: these factories read a missing dep, a dep of the wrong type, or the reserved key 'background'": K;
}
```

## Examples

No examples yet.
