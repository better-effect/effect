# NamedError

No summary yet.

```dts
export interface NamedError<Tag extends string> extends Error {
    readonly name: Tag;
    toJSON(): {
        readonly name: Tag;
        readonly [field: string]: unknown;
    };
}

export declare function NamedError<Tag extends string>(tag: Tag): NamedErrorConstructor<Tag>;
```

## Examples

No examples yet.
