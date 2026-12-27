# WireInputError

The type that `wire` returns in place of a wiring when the factories `K` do not fit together.

```dts
export interface WireInputError<K> {
    readonly "wire: these factories read a missing dep, a dep of the wrong type, or the reserved key 'background'": K;
}
```

## Examples

No examples yet.
