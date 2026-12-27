# NamedError

No summary yet.

```dts
export interface NamedError<Name extends string> extends Error {
    readonly name: Name;
    toJSON(): {
        readonly name: Name;
        readonly [field: string]: unknown;
    };
}

export declare function NamedError<Name extends string>(name: Name): NamedErrorConstructor<Name>;
```

## Examples

No examples yet.
